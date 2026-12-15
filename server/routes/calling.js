const express = require('express');
const { logAudit } = require('../db');
const { ensureCallingSchema } = require('../callingMigration');
const { normalizePhotoUrl } = require('../utils/photo');
const { formatDobToIso } = require('../utils/birthday');
const { invalidateDevoteeCache } = require('../devoteeCache');

const OUTCOMES = [
  'Not Called',
  'Call Completed',
  'Not Reachable',
  'Switched Off',
  'Busy',
  'Call Back Required',
  'Wrong Number',
];

function toId(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function cleanText(raw) {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim();
  return s || null;
}

function badDate(raw) {
  if (raw === undefined || raw === null || raw === '') return false;
  return !/^\d{4}-\d{2}-\d{2}$/.test(String(raw).trim());
}

const ADDRESS_FIELDS = ['town_city', 'full_address', 'area', 'sub_area', 'pin_code'];

function parseAddressInput(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const parsed = {};
  for (const field of ADDRESS_FIELDS) {
    if (raw[field] === undefined) continue;
    const value = raw[field] === null ? null : String(raw[field]).trim() || null;
    parsed[field] = value;
  }
  return Object.keys(parsed).length ? parsed : null;
}

function createCallingRoutes(db, { requireAuth, requirePermission } = {}) {
  const router = express.Router();
  router.use(requireAuth);

  let schemaReadyPromise = null;
  router.use(async (_req, _res, next) => {
    try {
      if (!schemaReadyPromise) {
        schemaReadyPromise = ensureCallingSchema(db).catch((err) => {
          schemaReadyPromise = null;
          console.error('Calling schema lazy check warning:', err?.message);
        });
      }
      await schemaReadyPromise;
      next();
    } catch (err) {
      next(err);
    }
  });

  const adminOnly = requirePermission
    ? requirePermission('calling_management')
    : (_req, _res, next) => next();

  // Applies a verified/corrected address to the devotee profile and keeps the
  // active parcel records aligned. Only address fields (plus optional address
  // verification status) are touched here; name, phone, DOB and every other
  // profile field stay untouched.
  async function applyAddressCorrection({ devoteeId, parcelId, address, user, markVerified = false }) {
    if (!address && !markVerified) return { updated: false };
    const devRes = await db.query(
      'SELECT * FROM devotee_data WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
      [devoteeId]
    );
    const devotee = devRes.rows[0];
    if (!devotee) return { updated: false };

    const fields = address
      ? ADDRESS_FIELDS.filter((field) => address[field] !== undefined)
      : [];

    const changed = fields.filter(
      (field) => (devotee[field] ?? null) !== (address[field] ?? null)
    );
    const verifyNeedsUpdate = Boolean(markVerified) && !devotee.is_verified;

    if (!changed.length && !verifyNeedsUpdate) {
      return { updated: false, devotee, changes: [] };
    }

    const sets = fields.map((field, idx) => `${field} = $${idx + 2}`);
    const values = [devoteeId, ...fields.map((field) => address[field])];

    if (markVerified) {
      sets.push(`is_verified = TRUE`);
      sets.push(`verified_at = NOW()`);
      values.push(user?.id || null);
      sets.push(`verified_by = $${values.length}`);
      values.push(user?.name || user?.username || 'Caller');
      sets.push(`verified_by_name = $${values.length}`);
    }

    const upd = await db.query(
      `UPDATE devotee_data
          SET ${sets.join(', ')}
        WHERE id = $1
        RETURNING *`,
      values
    );
    const updated = upd.rows[0];
    invalidateDevoteeCache();

    // Keep live parcels aligned; terminal parcels keep their delivery snapshot.
    if (fields.length > 0) {
      const parcelSets = [];
      const parcelValues = [devoteeId];
      for (const field of fields) {
        parcelValues.push(address[field]);
        parcelSets.push(`${field} = $${parcelValues.length}`);
      }
      await db
        .query(
          `UPDATE parcels
              SET ${parcelSets.join(', ')}, updated_at = NOW()
            WHERE devotee_id = $1
              AND COALESCE(is_archived, FALSE) = FALSE
              AND COALESCE(workflow_status, '') NOT IN ('Delivered', 'Failed', 'Returned')`,
          parcelValues
        )
        .catch((err) => console.error('Parcel address sync warning:', err?.message));

      if (parcelId) {
        const specificSets = fields.map((field, idx) => `${field} = $${idx + 2}`);
        await db
          .query(
            `UPDATE parcels
                SET ${specificSets.join(', ')}, updated_at = NOW()
              WHERE id = $1
                AND COALESCE(is_archived, FALSE) = FALSE
                AND COALESCE(workflow_status, '') NOT IN ('Delivered', 'Failed', 'Returned')`,
            [parcelId, ...fields.map((field) => address[field])]
          )
          .catch((err) => console.error('Called parcel address sync warning:', err?.message));
      }
    }

    const summary = changed
      .map(
        (field) =>
          `${field}: ${String(devotee[field] ?? '—').slice(0, 40)} → ${String(
            address[field] ?? '—'
          ).slice(0, 40)}`
      )
      .join(' · ');
    await logAudit(
      db,
      user,
      'ADDRESS_CORRECTION',
      'devotee_data',
      devoteeId,
      `Address ${changed.length ? 'corrected' : 'verified'}${
        parcelId ? ` from parcel #${parcelId}` : ' from Address Correction Seva'
      }${summary ? `: ${summary}` : ''}`
    );

    return { updated: true, devotee: updated, changes: changed };
  }

  // ---------- Devotee Calling (Strictly Selection-Based) ----------
  router.get('/devotee/list', async (req, res, next) => {
    try {
      const isAdmin = req.user?.role === 'admin';
      const params = [];
      const conditions = ['d.deleted_at IS NULL'];
      if (!isAdmin) {
        params.push(req.user.id);
        conditions.push(`(a.assigned_to = $${params.length} OR a.assigned_to IS NULL)`);
      }

      const result = await db.query(
        `SELECT a.id AS assignment_id,
                a.devotee_id AS devotee_pk,
                a.source_module,
                a.source_record_id,
                a.calling_type,
                a.assigned_to,
                u.name AS assigned_to_name,
                ab.name AS assigned_by_name,
                a.status,
                a.is_completed,
                a.completed_at,
                cb.name AS completed_by_name,
                a.follow_up_date,
                a.notes,
                a.birthday_month,
                a.created_at AS sent_at,
                d.id,
                d.devotee_id,
                d.full_name,
                d.fathers_name,
                d.spouses_name,
                d.gender,
                d.marital_status,
                d.spouse_photo,
                d.blood_group,
                d.initiated_name,
                d.teacher_name,
                d.spiritual_master,
                d.first_initiation_date,
                d.second_initiation_date,
                d.dob,
                d.anniversary_date,
                d.contact_no,
                d.whatsapp_no,
                d.town_city,
                d.area,
                d.sub_area,
                d.full_address,
                d.pin_code,
                d.status,
                d.upload_your_passport_size_photo,
                COALESCE(d.is_verified, FALSE) AS is_verified,
                d.verified_at,
                d.verified_by_name,
                (SELECT l.outcome FROM devotee_call_logs l
                  WHERE l.devotee_id = d.id ORDER BY l.called_at DESC, l.id DESC LIMIT 1) AS last_outcome,
                (SELECT l.called_at FROM devotee_call_logs l
                  WHERE l.devotee_id = d.id ORDER BY l.called_at DESC, l.id DESC LIMIT 1) AS last_called_at,
                (SELECT COUNT(*)::int FROM devotee_call_logs l WHERE l.devotee_id = d.id) AS call_count,
                (SELECT p2.parcel_category FROM parcels p2
                  WHERE p2.devotee_id = d.id AND COALESCE(p2.is_archived, FALSE) = FALSE
                  ORDER BY COALESCE(p2.delivery_date, p2.updated_at::date) DESC, p2.id DESC LIMIT 1) AS last_seva_category,
                (SELECT p2.occasion FROM parcels p2
                  WHERE p2.devotee_id = d.id AND COALESCE(p2.is_archived, FALSE) = FALSE
                  ORDER BY COALESCE(p2.delivery_date, p2.updated_at::date) DESC, p2.id DESC LIMIT 1) AS last_seva_occasion,
                (SELECT COALESCE(p2.delivery_date, p2.updated_at::date) FROM parcels p2
                  WHERE p2.devotee_id = d.id AND COALESCE(p2.is_archived, FALSE) = FALSE
                  ORDER BY COALESCE(p2.delivery_date, p2.updated_at::date) DESC, p2.id DESC LIMIT 1) AS last_seva_date
           FROM devotee_calling_assignments a
           JOIN devotee_data d ON d.id = a.devotee_id
           LEFT JOIN users u ON u.id = a.assigned_to
           LEFT JOIN users ab ON ab.id = a.assigned_by
           LEFT JOIN users cb ON cb.id = a.completed_by
          WHERE ${conditions.join(' AND ')}
          ORDER BY a.is_completed ASC, a.created_at DESC, a.id DESC`,
        params
      );
      res.json({
        devotees: result.rows.map((r) => ({
          ...r,
          photo_url: normalizePhotoUrl(r.upload_your_passport_size_photo),
          spouse_photo: normalizePhotoUrl(r.spouse_photo),
          dob_iso: formatDobToIso(r.dob),
          anniversary_iso: formatDobToIso(r.anniversary_date),
          first_initiation_iso: formatDobToIso(r.first_initiation_date),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/devotee/assignments', async (req, res, next) => {
    try {
      const isAdmin = req.user?.role === 'admin';
      const params = [];
      let where = '';
      if (!isAdmin) {
        params.push(req.user.id);
        where = 'WHERE a.assigned_to = $1 OR a.assigned_to IS NULL';
      }
      const result = await db.query(
        `SELECT a.*, d.full_name, d.devotee_id, d.contact_no, d.town_city, d.full_address,
                u.name AS assigned_to_name, ab.name AS assigned_by_name
           FROM devotee_calling_assignments a
           JOIN devotee_data d ON d.id = a.devotee_id
           LEFT JOIN users u ON u.id = a.assigned_to
           LEFT JOIN users ab ON ab.id = a.assigned_by
           ${where}
           ORDER BY a.created_at DESC, a.id DESC`,
        params
      );
      res.json({ assignments: result.rows });
    } catch (err) {
      next(err);
    }
  });

  // Bulk assign caller to existing selection-based devotee calling entries
  router.post('/devotee/assignments', adminOnly, async (req, res, next) => {
    try {
      const body = req.body || {};
      const devoteeIds = Array.isArray(body.devotee_ids) ? body.devotee_ids : [body.devotee_id];
      const assignmentIds = Array.isArray(body.assignment_ids) ? body.assignment_ids : [];
      const callerId = toId(
        Array.isArray(body.caller_ids) ? body.caller_ids[0] : body.assigned_to
      );
      if (!callerId) return res.status(400).json({ error: 'A valid caller is required' });
      if (badDate(body.follow_up_date)) {
        return res.status(400).json({ error: 'follow_up_date must be YYYY-MM-DD' });
      }

      const aIds = [...new Set(assignmentIds.map(toId).filter(Boolean))];
      const dIds = [...new Set(devoteeIds.map(toId).filter(Boolean))];
      if (!aIds.length && !dIds.length) {
        return res.status(400).json({ error: 'At least one calling record is required' });
      }

      let updated = 0;
      if (aIds.length) {
        const resUpd = await db.query(
          `UPDATE devotee_calling_assignments
              SET assigned_to = $1,
                  assigned_by = $2,
                  follow_up_date = COALESCE($3, follow_up_date),
                  notes = COALESCE($4, notes),
                  updated_at = NOW()
            WHERE id = ANY($5::int[])`,
          [callerId, req.user.id, cleanText(body.follow_up_date), cleanText(body.notes), aIds]
        );
        updated = resUpd.rowCount || 0;
      } else {
        const resUpd = await db.query(
          `UPDATE devotee_calling_assignments
              SET assigned_to = $1,
                  assigned_by = $2,
                  follow_up_date = COALESCE($3, follow_up_date),
                  notes = COALESCE($4, notes),
                  updated_at = NOW()
            WHERE devotee_id = ANY($5::int[]) AND is_completed = FALSE`,
          [callerId, req.user.id, cleanText(body.follow_up_date), cleanText(body.notes), dIds]
        );
        updated = resUpd.rowCount || 0;
      }

      await logAudit(
        db,
        req.user,
        'ASSIGN_DEVOTEE_CALLING',
        'devotee_calling_assignments',
        null,
        `Assigned ${updated} devotee calling entry(ies) to caller #${callerId}`
      );
      res.json({ updated });
    } catch (err) {
      next(err);
    }
  });

  // Strict selection-based SEND TO CALL handler (Birthday, Anniversary, Devotee Master, etc.)
  async function handleSendToDevoteeCalling(req, res, next) {
    try {
      const body = req.body || {};
      const ids = Array.isArray(body.devotee_ids) ? body.devotee_ids : [body.devotee_id];
      const devoteeIds = [...new Set(ids.map(toId).filter(Boolean))];
      if (!devoteeIds.length) {
        return res.status(400).json({ error: 'At least one devotee_id is required' });
      }

      const sourceModule =
        cleanText(body.source_module) ||
        (req.path.includes('from-birthday') ? 'Birthday Management' : 'Devotee Master');
      const callingType = cleanText(body.calling_type) || 'devotee_calling';
      const month =
        body.month === undefined || body.month === null || body.month === ''
          ? null
          : Number(body.month);
      if (month !== null && (!Number.isInteger(month) || month < 1 || month > 12)) {
        return res.status(400).json({ error: 'month must be 1-12 or null' });
      }
      const assignedTo = toId(body.assigned_to);
      const notes = cleanText(body.notes);

      let created = 0;
      let skipped = 0;
      const createdRows = [];

      for (const devoteeId of devoteeIds) {
        const existsDevotee = await db.query(
          'SELECT id FROM devotee_data WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
          [devoteeId]
        );
        if (!existsDevotee.rows.length) {
          skipped += 1;
          continue;
        }

        const alreadyPending = await db.query(
          `SELECT id FROM devotee_calling_assignments
            WHERE devotee_id = $1 AND is_completed = FALSE
            LIMIT 1`,
          [devoteeId]
        );
        if (alreadyPending.rows.length) {
          skipped += 1;
          continue;
        }

        const inserted = await db.query(
          `INSERT INTO devotee_calling_assignments
             (devotee_id, assigned_to, assigned_by, status, source_module, source_ref, source_record_id, calling_type, birthday_month, created_by, notes, is_completed)
           VALUES ($1, $2, $3, 'Not Called', $4, $4, $1, $5, $6, $3, $7, FALSE)
           ON CONFLICT (source_module, source_record_id, calling_type) WHERE is_completed = FALSE
           DO NOTHING
           RETURNING *`,
          [devoteeId, assignedTo, req.user.id, sourceModule, callingType, month, notes]
        );
        if (inserted.rows.length) {
          created += 1;
          createdRows.push(inserted.rows[0]);
          await logAudit(
            db,
            req.user,
            'SEND_TO_DEVOTEE_CALLING',
            'devotee_data',
            devoteeId,
            `Sent devotee #${devoteeId} from ${sourceModule} to Devotee Calling`
          );
        } else {
          skipped += 1;
        }
      }

      res.status(201).json({
        created,
        skipped,
        total: devoteeIds.length,
        assignments: createdRows,
      });
    } catch (err) {
      next(err);
    }
  }

  router.post('/devotee/send', handleSendToDevoteeCalling);
  router.post('/devotee/from-birthday', handleSendToDevoteeCalling);

  // Address-only update & verify endpoint for Calling Section callers (e.g. Address Correction Seva)
  router.put(
    '/devotee/:id/address',
    requirePermission
      ? requirePermission('devotee_calling', 'parcel_calling_pre', 'parcel_calling_post', 'devotees_edit')
      : (_req, _res, next) => next(),
    async (req, res, next) => {
      try {
        const devoteeId = toId(req.params.id);
        if (!devoteeId) return res.status(400).json({ error: 'Invalid devotee id' });

        const address = parseAddressInput(req.body);
        if (!address) {
          return res.status(400).json({ error: 'Address fields (Full Address / PIN Code) are required' });
        }

        const markVerified = req.body?.is_verified !== false;
        const result = await applyAddressCorrection({
          devoteeId,
          address,
          user: req.user,
          markVerified,
        });

        if (!result.devotee) {
          return res.status(404).json({ error: 'Devotee not found' });
        }

        res.json({
          ok: true,
          updated: Boolean(result.updated),
          devotee: result.devotee,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post('/devotee/call-log', async (req, res, next) => {
    try {
      const body = req.body || {};
      const devoteeId = toId(body.devotee_id || body.devoteeId);
      if (!devoteeId) return res.status(400).json({ error: 'A valid devotee_id is required' });
      const outcome = String(body.outcome || '').trim();
      if (!OUTCOMES.includes(outcome)) {
        return res.status(400).json({ error: 'Invalid call outcome' });
      }
      if (badDate(body.follow_up_date)) {
        return res.status(400).json({ error: 'follow_up_date must be YYYY-MM-DD' });
      }

      const assignmentId = toId(body.assignment_id);
      const addressInput = parseAddressInput(body.address);
      const wantsVerify = Boolean(body.address_confirmed);
      const addressResult =
        addressInput || wantsVerify
          ? await applyAddressCorrection({
              devoteeId,
              address: addressInput,
              user: req.user,
              markVerified: wantsVerify,
            })
          : { updated: false };
      const addressConfirmed =
        body.address_confirmed === undefined
          ? addressResult.updated
            ? true
            : null
          : Boolean(body.address_confirmed);

      const result = await db.query(
        `INSERT INTO devotee_call_logs
           (assignment_id, devotee_id, caller_id, outcome, remarks, follow_up_date, address_confirmed)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          assignmentId,
          devoteeId,
          req.user.id,
          outcome,
          cleanText(body.remarks || body.notes),
          cleanText(body.follow_up_date),
          addressConfirmed,
        ]
      );
      const log = result.rows[0];

      if (assignmentId) {
        const nextStatus =
          outcome === 'Call Completed'
            ? 'Called'
            : outcome === 'Call Back Required'
            ? 'Follow-up Pending'
            : null;
        await db.query(
          `UPDATE devotee_calling_assignments
              SET status = COALESCE($2, status),
                  follow_up_date = COALESCE($3, follow_up_date),
                  updated_at = NOW()
            WHERE id = $1`,
          [assignmentId, nextStatus, cleanText(body.follow_up_date)]
        );
      }

      await logAudit(db, req.user, 'DEVOTEE_CALL_LOG', 'devotee_data', devoteeId, `Call outcome: ${outcome}`);
      res.status(201).json({
        log,
        address_updated: Boolean(addressResult.updated),
        address_confirmed: addressConfirmed,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/devotee/complete/:id', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid assignment id' });
      const upd = await db.query(
        `UPDATE devotee_calling_assignments
            SET is_completed = TRUE,
                status = 'Called',
                completed_at = NOW(),
                completed_by = $2,
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [id, req.user.id]
      );
      if (!upd.rows.length) return res.status(404).json({ error: 'Calling entry not found' });
      await logAudit(
        db,
        req.user,
        'COMPLETE_DEVOTEE_CALLING',
        'devotee_calling_assignments',
        id,
        `Marked devotee calling #${id} as completed`
      );
      res.json({ assignment: upd.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.post('/devotee/complete-bulk', async (req, res, next) => {
    try {
      const ids = Array.isArray(req.body?.assignment_ids)
        ? [...new Set(req.body.assignment_ids.map(toId).filter(Boolean))]
        : [];
      if (!ids.length) return res.status(400).json({ error: 'Select at least one calling entry' });
      const upd = await db.query(
        `UPDATE devotee_calling_assignments
            SET is_completed = TRUE,
                status = 'Called',
                completed_at = COALESCE(completed_at, NOW()),
                completed_by = COALESCE(completed_by, $2),
                updated_at = NOW()
          WHERE id = ANY($1::int[])
            AND is_completed = FALSE
          RETURNING id`,
        [ids, req.user.id]
      );
      await logAudit(
        db,
        req.user,
        'BULK_COMPLETE_DEVOTEE_CALLING',
        'devotee_calling_assignments',
        null,
        `Bulk marked ${upd.rowCount || 0} devotee calling entry(ies) as completed`
      );
      res.json({ completed: upd.rowCount || 0 });
    } catch (err) {
      next(err);
    }
  });

  router.post('/devotee/reopen/:id', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid assignment id' });
      const nextStatus = cleanText(req.body?.status);
      const validStatus = ['Not Called', 'Called', 'Follow-up Pending'].includes(nextStatus)
        ? nextStatus
        : 'Not Called';
      const upd = await db.query(
        `UPDATE devotee_calling_assignments
            SET is_completed = FALSE,
                status = $2,
                completed_at = NULL,
                completed_by = NULL,
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [id, validStatus]
      );
      if (!upd.rows.length) return res.status(404).json({ error: 'Calling entry not found' });
      await logAudit(
        db,
        req.user,
        'REOPEN_DEVOTEE_CALLING',
        'devotee_calling_assignments',
        id,
        `Reopened devotee calling #${id} as ${validStatus}`
      );
      res.json({ assignment: upd.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.get('/devotee/history/:devoteeId', async (req, res, next) => {
    try {
      const devoteeId = toId(req.params.devoteeId);
      if (!devoteeId) return res.status(400).json({ error: 'Invalid devotee id' });
      const result = await db.query(
        `SELECT l.*, u.name AS caller_name
           FROM devotee_call_logs l
           LEFT JOIN users u ON u.id = l.caller_id
          WHERE l.devotee_id = $1
          ORDER BY l.called_at DESC, l.id DESC`,
        [devoteeId]
      );
      res.json({ history: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.get('/devotee/summary', async (req, res, next) => {
    try {
      const isAdmin = req.user?.role === 'admin';
      const params = isAdmin ? [] : [req.user.id];
      const userScope = isAdmin ? '' : 'AND (a.assigned_to = $1 OR a.assigned_to IS NULL)';
      const result = await db.query(
        `SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE a.is_completed = TRUE)::int AS called,
          COUNT(*) FILTER (WHERE a.is_completed = FALSE)::int AS not_called,
          COUNT(*) FILTER (WHERE a.is_completed = FALSE AND a.follow_up_date IS NOT NULL AND a.follow_up_date >= CURRENT_DATE)::int AS followups_pending
         FROM devotee_calling_assignments a
         JOIN devotee_data d ON d.id = a.devotee_id
        WHERE d.deleted_at IS NULL ${userScope}`,
        params
      );
      res.json({ summary: result.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.post('/devotee/assignments/delete', async (req, res, next) => {
    try {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Only admin can remove calling entries' });
      }
      const assignmentIds = Array.isArray(req.body?.assignment_ids)
        ? req.body.assignment_ids.map(toId).filter(Boolean)
        : [];
      const devoteeIds = Array.isArray(req.body?.ids)
        ? req.body.ids.map(toId).filter(Boolean)
        : [];

      let deleted = 0;
      if (assignmentIds.length) {
        const r = await db.query(
          'DELETE FROM devotee_calling_assignments WHERE id = ANY($1::int[])',
          [assignmentIds]
        );
        deleted = r.rowCount || 0;
      } else if (devoteeIds.length) {
        const r = await db.query(
          'DELETE FROM devotee_calling_assignments WHERE devotee_id = ANY($1::int[])',
          [devoteeIds]
        );
        deleted = r.rowCount || 0;
      } else {
        return res.status(400).json({ error: 'At least one entry id is required' });
      }

      await logAudit(
        db,
        req.user,
        'REMOVE_DEVOTEE_CALLING_ENTRIES',
        'devotee_calling_assignments',
        null,
        `Removed ${deleted} devotee calling entry(ies) (call logs preserved)`
      );
      res.json({ removed: deleted });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/devotee/call-log/:id', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid log id' });
      const existing = await db.query('SELECT id, caller_id FROM devotee_call_logs WHERE id = $1', [id]);
      if (!existing.rows[0]) return res.status(404).json({ error: 'Call log not found' });
      if (req.user.role !== 'admin' && existing.rows[0].caller_id !== req.user.id) {
        return res.status(403).json({ error: 'You can only delete your own call logs' });
      }
      await db.query('DELETE FROM devotee_call_logs WHERE id = $1', [id]);
      await logAudit(db, req.user, 'DELETE_DEVOTEE_CALL_LOG', 'devotee_call_logs', id, 'Deleted devotee call log');
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Parcel Calling (Pre-Calling = Selection-Based, Post-Calling = Auto on Delivered) ----------
  router.get('/parcel/list', async (req, res, next) => {
    try {
      const isAdmin = req.user?.role === 'admin';
      const params = [];
      const conditions = [
        'COALESCE(p.is_archived, FALSE) = FALSE',
        // Courier-only workflow: Local Durgapur (self_delivery) parcels never
        // enter Prasadam Dispatch (Pre-Calling) or Prasadam Receipt (Post-Calling).
        `p.delivery_method = 'delhivery'`,
      ];
      // Pre-Calling (Prasadam Prasthana Seva) appears once a courier parcel is Dispatched (or manually sent / completed).
      // Post-Calling (Prasadam Prapti Seva) appears only once a courier parcel is Delivered.
      conditions.push(`(
        (e.calling_type = 'Pre-Calling' AND (
          COALESCE(p.workflow_status, '') IN ('Dispatched', 'Handed Over', 'In Transit', 'Out for Delivery', 'Delivered')
          OR e.source = 'Manual'
          OR e.is_completed = TRUE
        ))
        OR (e.calling_type = 'Post-Calling' AND (
          COALESCE(p.gift_status, '') = 'delivered'
          OR COALESCE(p.workflow_status, '') ILIKE '%Delivered%'
        ))
      )`);
      if (!isAdmin) {
        params.push(req.user.id);
        conditions.push(`(e.assigned_to = $${params.length} OR e.assigned_to IS NULL)`);
      }

      const result = await db.query(
        `SELECT e.id AS entry_id,
                e.parcel_id,
                e.calling_type,
                e.source_module,
                e.source_record_id,
                e.assigned_to,
                u.name AS assigned_to_name,
                e.status,
                e.is_completed,
                e.completed_at,
                cb.name AS completed_by_name,
                e.source,
                e.notes,
                e.created_at AS entry_created_at,
                (SELECT pre.created_at FROM parcel_calling_entries pre
                  WHERE pre.parcel_id = p.id AND pre.calling_type = 'Pre-Calling' LIMIT 1) AS pre_created_at,
                (SELECT pre.completed_at FROM parcel_calling_entries pre
                  WHERE pre.parcel_id = p.id AND pre.calling_type = 'Pre-Calling' LIMIT 1) AS pre_completed_at,
                p.id,
                p.parcel_code,
                p.full_name,
                d.initiated_name,
                p.contact_no,
                p.town_city,
                p.full_address,
                p.pin_code,
                p.parcel_category,
                p.occasion,
                p.parcel_year,
                p.delivery_date,
                p.workflow_status,
                p.gift_status,
                p.delivery_method,
                d.dob,
                COALESCE(
                  NULLIF(TRIM(d.anniversary_date), ''),
                  (
                    SELECT c.anniversary_date
                      FROM devotee_couples c
                     WHERE (c.primary_devotee_id = d.id OR c.spouse_devotee_id = d.id)
                       AND c.status = 'Active'
                     ORDER BY c.updated_at DESC
                     LIMIT 1
                  )
                ) AS anniversary_date,
                d.upload_your_passport_size_photo,
                COALESCE(d.is_verified, FALSE) AS is_verified,
                d.verified_at,
                (SELECT l.outcome FROM parcel_call_logs l
                  WHERE l.parcel_id = p.id AND l.call_type = e.calling_type
                  ORDER BY l.called_at DESC, l.id DESC LIMIT 1) AS last_outcome,
                (SELECT l.called_at FROM parcel_call_logs l
                  WHERE l.parcel_id = p.id AND l.call_type = e.calling_type
                  ORDER BY l.called_at DESC, l.id DESC LIMIT 1) AS last_called_at,
                (SELECT COUNT(*)::int FROM parcel_call_logs l
                  WHERE l.parcel_id = p.id AND l.call_type = e.calling_type) AS call_count
           FROM parcel_calling_entries e
           JOIN parcels p ON p.id = e.parcel_id
           LEFT JOIN devotee_data d ON d.id = p.devotee_id
           LEFT JOIN users u ON u.id = e.assigned_to
           LEFT JOIN users cb ON cb.id = e.completed_by
          WHERE ${conditions.join(' AND ')}
          ORDER BY e.is_completed ASC, e.updated_at DESC, e.id DESC`,
        params
      );
      res.json({
        parcels: result.rows.map((r) => ({
          ...r,
          photo_url: normalizePhotoUrl(r.upload_your_passport_size_photo),
          dob_iso: formatDobToIso(r.dob),
          anniversary_iso: formatDobToIso(r.anniversary_date),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // Strict selection-based SEND TO PRE-CALLING (single or bulk)
  router.post('/parcel/pre-call', async (req, res, next) => {
    try {
      const body = req.body || {};
      const rawIds = Array.isArray(body.parcel_ids) ? body.parcel_ids : [body.parcel_id || body.parcelId];
      const parcelIds = [...new Set(rawIds.map(toId).filter(Boolean))];
      if (!parcelIds.length) {
        return res.status(400).json({ error: 'At least one valid parcel_id is required' });
      }
      const notes = cleanText(body.remarks || body.notes);
      const assignedTo = toId(body.assigned_to);

      let created = 0;
      let skipped = 0;
      let skippedLocal = 0;
      const entries = [];

      for (const parcelId of parcelIds) {
        const existsParcel = await db.query(
          'SELECT id, delivery_method FROM parcels WHERE id = $1 AND COALESCE(is_archived, FALSE) = FALSE LIMIT 1',
          [parcelId]
        );
        if (!existsParcel.rows.length) {
          skipped += 1;
          continue;
        }
        // Local Seva (Durgapur self-delivery) parcels are delivered personally by admin and do not use Pre-Calling
        if (existsParcel.rows[0].delivery_method !== 'delhivery') {
          if (parcelIds.length === 1) {
            return res.status(400).json({
              error: 'Local Seva (Durgapur) deliveries are handled directly by admin and do not use Pre-Calling',
            });
          }
          skipped += 1;
          skippedLocal += 1;
          continue;
        }
        const inserted = await db.query(
          `INSERT INTO parcel_calling_entries
             (parcel_id, source_module, source_record_id, calling_type, assigned_to, created_by, status, is_completed, source, notes)
           VALUES ($1, 'Parcels', $1, 'Pre-Calling', $2, $3, 'Not Called', FALSE, 'Manual', $4)
           ON CONFLICT (parcel_id, calling_type) DO NOTHING
           RETURNING *`,
          [parcelId, assignedTo, req.user.id, notes]
        );
        if (inserted.rows.length) {
          created += 1;
          entries.push(inserted.rows[0]);
          await logAudit(db, req.user, 'PARCEL_PRE_CALL', 'parcels', parcelId, 'Sent parcel to Pre-Calling');
        } else {
          skipped += 1;
        }
      }

      res.status(created > 0 ? 201 : 200).json({
        created: parcelIds.length === 1 ? created > 0 : created,
        created_count: created,
        skipped,
        skipped_local: skippedLocal,
        total: parcelIds.length,
        entries,
      });
    } catch (err) {
      next(err);
    }
  });

  // Assign caller to parcel calling entry
  router.patch('/parcel/entry/:id', adminOnly, async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid entry id' });
      const body = req.body || {};
      const assignedTo = body.assigned_to === null || body.assigned_to === '' ? null : toId(body.assigned_to);
      const upd = await db.query(
        `UPDATE parcel_calling_entries
            SET assigned_to = $2,
                notes = COALESCE($3, notes),
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [id, assignedTo, cleanText(body.notes)]
      );
      if (!upd.rows.length) return res.status(404).json({ error: 'Parcel calling entry not found' });
      await logAudit(db, req.user, 'ASSIGN_PARCEL_CALLING', 'parcel_calling_entries', id, `Assigned parcel calling #${id} to caller #${assignedTo || 'unassigned'}`);
      res.json({ entry: upd.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  // Log call outcome (never auto-completes; staff must click Mark as Completed)
  router.post('/parcel/call-log', async (req, res, next) => {
    try {
      const body = req.body || {};
      const parcelId = toId(body.parcel_id || body.parcelId);
      if (!parcelId) return res.status(400).json({ error: 'A valid parcel_id is required' });
      const callType = String(body.call_type || body.callType || '').trim();
      if (!['Pre-Calling', 'Post-Calling'].includes(callType)) {
        return res.status(400).json({ error: 'call_type must be Pre-Calling or Post-Calling' });
      }
      const outcome = String(body.outcome || '').trim();
      if (!outcome) return res.status(400).json({ error: 'Call outcome is required' });

      const parcelRes = await db.query(
        'SELECT id, devotee_id, delivery_method FROM parcels WHERE id = $1 LIMIT 1',
        [parcelId]
      );
      const parcel = parcelRes.rows[0];
      if (!parcel) return res.status(404).json({ error: 'Parcel not found' });
      if (parcel.delivery_method !== 'delhivery') {
        return res.status(400).json({
          error:
            'Local Durgapur deliveries are handled in Local Home Delivery and do not use courier calling',
        });
      }

      const addressInput = parseAddressInput(body.address);
      const wantsVerify = Boolean(body.address_confirmed);
      const addressResult =
        (addressInput || wantsVerify) && parcel.devotee_id
          ? await applyAddressCorrection({
              devoteeId: parcel.devotee_id,
              parcelId,
              address: addressInput,
              user: req.user,
              markVerified: wantsVerify,
            })
          : { updated: false };

      const entryRes = await db.query(
        'SELECT id FROM parcel_calling_entries WHERE parcel_id = $1 AND calling_type = $2 LIMIT 1',
        [parcelId, callType]
      );
      const entryId = entryRes.rows[0]?.id || toId(body.entry_id) || null;
      if (!entryId) {
        return res.status(400).json({ error: `No active ${callType} entry exists for this parcel` });
      }

      const result = await db.query(
        `INSERT INTO parcel_call_logs
           (entry_id, parcel_id, call_type, caller_id, outcome, remarks,
            address_confirmed, recipient_available, delivery_convenient,
            parcel_received, mahaprasad_feedback, complaint, source, auto_created)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'Manual', FALSE)
         RETURNING *`,
        [
          entryId,
          parcelId,
          callType,
          req.user.id,
          outcome,
          cleanText(body.remarks || body.notes),
          body.address_confirmed === undefined
            ? addressResult.updated
              ? true
              : null
            : Boolean(body.address_confirmed),
          body.recipient_available === undefined ? null : Boolean(body.recipient_available),
          body.delivery_convenient === undefined ? null : Boolean(body.delivery_convenient),
          body.parcel_received === undefined ? null : Boolean(body.parcel_received),
          cleanText(body.mahaprasad_feedback),
          cleanText(body.complaint),
        ]
      );

      const autoCompletePre =
        callType === 'Pre-Calling' && ['Call Completed', 'Completed'].includes(outcome);

      const updEntry = await db.query(
        `UPDATE parcel_calling_entries
            SET status = CASE WHEN $3 THEN 'Completed' ELSE $2 END,
                is_completed = CASE WHEN $3 THEN TRUE ELSE is_completed END,
                completed_at = CASE WHEN $3 THEN COALESCE(completed_at, NOW()) ELSE completed_at END,
                completed_by = CASE WHEN $3 THEN COALESCE(completed_by, $4) ELSE completed_by END,
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [entryId, outcome, autoCompletePre, req.user.id]
      );

      let transferred = false;
      if (autoCompletePre && updEntry.rows[0]) {
        transferred = await transferPreToPostCalling(updEntry.rows[0], req.user.id);
      }

      const log = result.rows[0];
      await logAudit(
        db,
        req.user,
        'PARCEL_CALL_LOG',
        'parcels',
        parcelId,
        `${callType}: ${outcome}${transferred ? ' (auto-transferred to Post-Calling)' : ''}`
      );
      res.status(201).json({
        log,
        transferred_to_post: transferred,
        address_updated: Boolean(addressResult.updated),
      });
    } catch (err) {
      next(err);
    }
  });

  async function transferPreToPostCalling(entry, userId) {
    if (!entry || entry.calling_type !== 'Pre-Calling' || !entry.is_completed) return false;
    // Only delivered courier parcels enter Prasadam Prapti Seva (Post-Calling).
    const parcelRes = await db.query(
      'SELECT delivery_method, workflow_status, gift_status FROM parcels WHERE id = $1 LIMIT 1',
      [entry.parcel_id]
    );
    const parcel = parcelRes.rows[0];
    if (!parcel || parcel.delivery_method !== 'delhivery') return false;
    const isDelivered =
      String(parcel.workflow_status || '').trim() === 'Delivered' ||
      String(parcel.gift_status || '').trim().toLowerCase() === 'delivered';
    if (!isDelivered) return false;
    const ins = await db.query(
      `INSERT INTO parcel_calling_entries
         (parcel_id, source_module, source_record_id, calling_type, created_by, status, is_completed, source, notes)
       VALUES ($1, 'Pre-Calling', $1, 'Post-Calling', $2, 'Not Called', FALSE, 'Auto-PreCalling', $3)
       ON CONFLICT (parcel_id, calling_type) DO NOTHING
       RETURNING id`,
      [entry.parcel_id, userId, entry.notes || null]
    );
    return ins.rows.length > 0;
  }

  // Manual completion for parcel calling (Pre-Calling or Post-Calling)
  router.post('/parcel/complete/:id', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid entry id' });
      const upd = await db.query(
        `UPDATE parcel_calling_entries
            SET is_completed = TRUE,
                status = 'Completed',
                completed_at = NOW(),
                completed_by = $2,
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [id, req.user.id]
      );
      if (!upd.rows.length) return res.status(404).json({ error: 'Parcel calling entry not found' });
      const transferred = await transferPreToPostCalling(upd.rows[0], req.user.id);
      await logAudit(
        db,
        req.user,
        'COMPLETE_PARCEL_CALLING',
        'parcel_calling_entries',
        id,
        `Marked ${upd.rows[0].calling_type} #${id} as completed${transferred ? ' (auto-transferred to Post-Calling)' : ''}`
      );
      res.json({ entry: upd.rows[0], transferred_to_post: transferred });
    } catch (err) {
      next(err);
    }
  });

  // Bulk completion for parcel calling (Pre-Calling or Post-Calling)
  router.post('/parcel/complete-bulk', async (req, res, next) => {
    try {
      const ids = Array.isArray(req.body?.entry_ids)
        ? [...new Set(req.body.entry_ids.map(toId).filter(Boolean))]
        : [];
      if (!ids.length) return res.status(400).json({ error: 'Select at least one parcel calling entry' });
      const upd = await db.query(
        `UPDATE parcel_calling_entries
            SET is_completed = TRUE,
                status = 'Completed',
                completed_at = COALESCE(completed_at, NOW()),
                completed_by = COALESCE(completed_by, $2),
                updated_at = NOW()
          WHERE id = ANY($1::int[])
            AND is_completed = FALSE
          RETURNING *`,
        [ids, req.user.id]
      );
      let transferredCount = 0;
      for (const row of upd.rows) {
        const transferred = await transferPreToPostCalling(row, req.user.id);
        if (transferred) transferredCount += 1;
      }
      await logAudit(
        db,
        req.user,
        'BULK_COMPLETE_PARCEL_CALLING',
        'parcel_calling_entries',
        null,
        `Bulk marked ${upd.rowCount || 0} parcel calling entry(ies) as completed${transferredCount ? ` (${transferredCount} auto-transferred to Post-Calling)` : ''}`
      );
      res.json({ completed: upd.rowCount || 0, transferred_to_post: transferredCount });
    } catch (err) {
      next(err);
    }
  });

  // Reopen / edit completed status for parcel calling
  router.post('/parcel/reopen/:id', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid entry id' });
      const body = req.body || {};
      const isCompleted = body.is_completed === true;
      const nextStatus = cleanText(body.status) || (isCompleted ? 'Completed' : 'Not Called');
      const notes = body.notes !== undefined ? cleanText(body.notes) : undefined;
      const upd = await db.query(
        `UPDATE parcel_calling_entries
            SET is_completed = $2,
                status = $3,
                completed_at = CASE WHEN $2 THEN COALESCE(completed_at, NOW()) ELSE NULL END,
                completed_by = CASE WHEN $2 THEN COALESCE(completed_by, $4) ELSE NULL END,
                notes = CASE WHEN $5::text IS NOT NULL THEN $5 ELSE notes END,
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [id, isCompleted, nextStatus, req.user.id, notes === undefined ? null : notes]
      );
      if (!upd.rows.length) return res.status(404).json({ error: 'Parcel calling entry not found' });
      const transferred = await transferPreToPostCalling(upd.rows[0], req.user.id);
      await logAudit(
        db,
        req.user,
        isCompleted ? 'EDIT_PARCEL_CALLING' : 'REOPEN_PARCEL_CALLING',
        'parcel_calling_entries',
        id,
        `Updated ${upd.rows[0].calling_type} #${id}: completed=${isCompleted}, status=${nextStatus}${transferred ? ' (auto-transferred to Post-Calling)' : ''}`
      );
      res.json({ entry: upd.rows[0], transferred_to_post: transferred });
    } catch (err) {
      next(err);
    }
  });

  router.get('/parcel/history/:parcelId', async (req, res, next) => {
    try {
      const parcelId = toId(req.params.parcelId);
      if (!parcelId) return res.status(400).json({ error: 'Invalid parcel id' });
      const params = [parcelId];
      let typeFilter = '';
      if (req.query.call_type && ['Pre-Calling', 'Post-Calling'].includes(String(req.query.call_type))) {
        params.push(String(req.query.call_type));
        typeFilter = `AND l.call_type = $2`;
      }
      const result = await db.query(
        `SELECT l.*, u.name AS caller_name
           FROM parcel_call_logs l
           LEFT JOIN users u ON u.id = l.caller_id
          WHERE l.parcel_id = $1 ${typeFilter}
          ORDER BY l.called_at DESC, l.id DESC`,
        params
      );
      res.json({ history: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.get('/parcel/summary', async (req, res, next) => {
    try {
      const result = await db.query(`
        SELECT
          COUNT(*) FILTER (WHERE e.calling_type = 'Pre-Calling')::int AS pre_total,
          COUNT(*) FILTER (WHERE e.calling_type = 'Pre-Calling' AND e.is_completed = TRUE)::int AS pre_called,
          COUNT(*) FILTER (WHERE e.calling_type = 'Pre-Calling' AND e.is_completed = FALSE)::int AS pre_pending,
          COUNT(*) FILTER (WHERE e.calling_type = 'Post-Calling')::int AS post_total,
          COUNT(*) FILTER (WHERE e.calling_type = 'Post-Calling' AND e.is_completed = TRUE)::int AS post_called,
          COUNT(*) FILTER (WHERE e.calling_type = 'Post-Calling' AND e.is_completed = FALSE)::int AS post_pending
        FROM parcel_calling_entries e
        JOIN parcels p ON p.id = e.parcel_id
        WHERE COALESCE(p.is_archived, FALSE) = FALSE
          AND p.delivery_method = 'delhivery'
          AND (
            (e.calling_type = 'Pre-Calling' AND (
              COALESCE(p.workflow_status, '') IN ('Dispatched', 'Handed Over', 'In Transit', 'Out for Delivery', 'Delivered')
              OR e.source = 'Manual'
              OR e.is_completed = TRUE
            ))
            OR (e.calling_type = 'Post-Calling' AND (
              COALESCE(p.gift_status, '') = 'delivered'
              OR COALESCE(p.workflow_status, '') ILIKE '%Delivered%'
            ))
          )
      `);
      res.json({ summary: result.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.post('/parcel/entries/delete', async (req, res, next) => {
    try {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Only admin can remove parcel calling entries' });
      }
      const entryIds = Array.isArray(req.body?.entry_ids)
        ? req.body.entry_ids.map(toId).filter(Boolean)
        : [];
      if (!entryIds.length) {
        return res.status(400).json({ error: 'At least one entry_id is required' });
      }
      const r = await db.query('DELETE FROM parcel_calling_entries WHERE id = ANY($1::int[])', [entryIds]);
      await logAudit(
        db,
        req.user,
        'REMOVE_PARCEL_CALLING_ENTRIES',
        'parcel_calling_entries',
        null,
        `Removed ${r.rowCount || 0} parcel calling entry(ies) (call logs preserved)`
      );
      res.json({ removed: r.rowCount || 0 });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/parcel/call-log/:id', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid log id' });
      const existing = await db.query('SELECT id, caller_id FROM parcel_call_logs WHERE id = $1', [id]);
      if (!existing.rows[0]) return res.status(404).json({ error: 'Call log not found' });
      if (req.user.role !== 'admin' && existing.rows[0].caller_id !== req.user.id) {
        return res.status(403).json({ error: 'You can only delete your own call logs' });
      }
      await db.query('DELETE FROM parcel_call_logs WHERE id = $1', [id]);
      await logAudit(db, req.user, 'DELETE_PARCEL_CALL_LOG', 'parcel_call_logs', id, 'Deleted parcel call log');
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createCallingRoutes;
