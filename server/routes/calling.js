const express = require('express');
const { logAudit } = require('../db');
const { ensureCallingSchema } = require('../callingMigration');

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

  const adminOnly = requirePermission ? requirePermission('calling_management') : (_req, _res, next) => next();

  // ---------- Devotee Calling ----------
  router.get('/devotee/list', async (req, res, next) => {
    try {
      const result = await db.query(`
        SELECT d.id, d.devotee_id, d.full_name, d.initiated_name, d.contact_no,
               d.whatsapp_no, d.town_city, d.full_address,
               (SELECT l.outcome FROM devotee_call_logs l
                 WHERE l.devotee_id = d.id ORDER BY l.called_at DESC, l.id DESC LIMIT 1) AS last_outcome,
               (SELECT l.called_at FROM devotee_call_logs l
                 WHERE l.devotee_id = d.id ORDER BY l.called_at DESC, l.id DESC LIMIT 1) AS last_called_at,
               (SELECT COUNT(*)::int FROM devotee_call_logs l WHERE l.devotee_id = d.id) AS call_count
          FROM devotee_data d
         WHERE d.deleted_at IS NULL
           AND COALESCE(TRIM(d.full_address), '') <> ''
         ORDER BY d.full_name ASC
      `);
      res.json({ devotees: result.rows });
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
        where = 'WHERE a.assigned_to = $1';
      }
      const result = await db.query(
        `SELECT a.*, d.full_name, d.devotee_id, d.contact_no, d.town_city,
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

  router.post('/devotee/assignments', adminOnly, async (req, res, next) => {
    try {
      const body = req.body || {};
      const devoteeIds = Array.isArray(body.devotee_ids)
        ? body.devotee_ids
        : [body.devotee_id];
      const callerIds = Array.isArray(body.caller_ids)
        ? body.caller_ids
        : [body.assigned_to];
      const ids = [...new Set(devoteeIds.map(toId).filter(Boolean))];
      const callers = [...new Set(callerIds.map(toId).filter(Boolean))];
      if (!ids.length) return res.status(400).json({ error: 'At least one devotee is required' });
      if (!callers.length) return res.status(400).json({ error: 'At least one caller is required' });

      const created = [];
      for (const devoteeId of ids) {
        for (const callerId of callers) {
          const exists = await db.query(
            'SELECT id FROM devotee_calling_assignments WHERE devotee_id = $1 AND assigned_to = $2',
            [devoteeId, callerId]
          );
          if (exists.rows.length) continue;
          const inserted = await db.query(
            `INSERT INTO devotee_calling_assignments
               (devotee_id, assigned_to, assigned_by, follow_up_date, notes)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [devoteeId, callerId, req.user.id, cleanText(body.follow_up_date), cleanText(body.notes)]
          );
          created.push(inserted.rows[0]);
          await logAudit(db, req.user, 'CREATE_DEVOTEE_CALL_ASSIGNMENT', 'devotee_calling_assignments', inserted.rows[0].id, `Assigned devotee #${devoteeId} to caller #${callerId}`);
        }
      }
      res.status(201).json({ created: created.length, assignments: created });
    } catch (err) {
      next(err);
    }
  });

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
      const result = await db.query(
        `INSERT INTO devotee_call_logs
           (assignment_id, devotee_id, caller_id, outcome, remarks, follow_up_date)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [assignmentId, devoteeId, req.user.id, outcome, cleanText(body.remarks || body.notes), cleanText(body.follow_up_date)]
      );
      const log = result.rows[0];

      if (assignmentId) {
        await db.query(
          `UPDATE devotee_calling_assignments
              SET status = CASE WHEN $2 = 'Call Completed' THEN 'Called' ELSE status END,
                  updated_at = NOW()
            WHERE id = $1`,
          [assignmentId, outcome]
        );
      }

      await logAudit(db, req.user, 'DEVOTEE_CALL_LOG', 'devotee_data', devoteeId, `Call outcome: ${outcome}`);
      res.status(201).json({ log });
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
      const result = await db.query(`
        SELECT
          (SELECT COUNT(*)::int FROM devotee_data WHERE deleted_at IS NULL AND COALESCE(TRIM(full_address), '') <> '') AS total,
          (SELECT COUNT(DISTINCT devotee_id)::int FROM devotee_call_logs WHERE outcome = 'Call Completed') AS called,
          (SELECT COUNT(*)::int FROM devotee_data d WHERE d.deleted_at IS NULL AND COALESCE(TRIM(d.full_address), '') <> ''
             AND NOT EXISTS (SELECT 1 FROM devotee_call_logs l WHERE l.devotee_id = d.id AND l.outcome = 'Call Completed')) AS not_called,
          (SELECT COUNT(*)::int FROM devotee_call_logs WHERE follow_up_date IS NOT NULL AND follow_up_date >= CURRENT_DATE) AS followups_pending
      `);
      res.json({ summary: result.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Parcel Calling ----------
  router.get('/parcel/list', async (req, res, next) => {
    try {
      const result = await db.query(`
        SELECT p.id, p.parcel_code, p.full_name, p.contact_no, p.town_city,
               p.parcel_category, p.workflow_status, p.delivery_method,
               (SELECT COUNT(*)::int FROM parcel_call_logs l WHERE l.parcel_id = p.id AND l.call_type = 'Pre-Calling') AS pre_calls,
               (SELECT COUNT(*)::int FROM parcel_call_logs l WHERE l.parcel_id = p.id AND l.call_type = 'Post-Calling') AS post_calls
          FROM parcels p
         WHERE COALESCE(p.is_archived, FALSE) = FALSE
         ORDER BY p.updated_at DESC, p.id DESC
      `);
      res.json({ parcels: result.rows });
    } catch (err) {
      next(err);
    }
  });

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

      const result = await db.query(
        `INSERT INTO parcel_call_logs
           (parcel_id, call_type, caller_id, outcome, remarks,
            address_confirmed, recipient_available, delivery_convenient,
            parcel_received, mahaprasad_feedback, complaint)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          parcelId,
          callType,
          req.user.id,
          outcome,
          cleanText(body.remarks || body.notes),
          body.address_confirmed === undefined ? null : Boolean(body.address_confirmed),
          body.recipient_available === undefined ? null : Boolean(body.recipient_available),
          body.delivery_convenient === undefined ? null : Boolean(body.delivery_convenient),
          body.parcel_received === undefined ? null : Boolean(body.parcel_received),
          cleanText(body.mahaprasad_feedback),
          cleanText(body.complaint),
        ]
      );
      const log = result.rows[0];
      await logAudit(db, req.user, 'PARCEL_CALL_LOG', 'parcels', parcelId, `${callType}: ${outcome}`);
      res.status(201).json({ log });
    } catch (err) {
      next(err);
    }
  });

  router.get('/parcel/history/:parcelId', async (req, res, next) => {
    try {
      const parcelId = toId(req.params.parcelId);
      if (!parcelId) return res.status(400).json({ error: 'Invalid parcel id' });
      const result = await db.query(
        `SELECT l.*, u.name AS caller_name
           FROM parcel_call_logs l
           LEFT JOIN users u ON u.id = l.caller_id
          WHERE l.parcel_id = $1
          ORDER BY l.called_at DESC, l.id DESC`,
        [parcelId]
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
          (SELECT COUNT(*)::int FROM parcels WHERE COALESCE(is_archived, FALSE) = FALSE) AS total_parcels,
          (SELECT COUNT(DISTINCT parcel_id)::int FROM parcel_call_logs WHERE call_type = 'Pre-Calling') AS pre_called,
          (SELECT COUNT(*)::int FROM parcels p WHERE COALESCE(p.is_archived, FALSE) = FALSE
             AND NOT EXISTS (SELECT 1 FROM parcel_call_logs l WHERE l.parcel_id = p.id AND l.call_type = 'Pre-Calling')) AS pre_pending,
          (SELECT COUNT(DISTINCT parcel_id)::int FROM parcel_call_logs WHERE call_type = 'Post-Calling') AS post_called,
          (SELECT COUNT(*)::int FROM parcels p WHERE COALESCE(p.is_archived, FALSE) = FALSE
             AND NOT EXISTS (SELECT 1 FROM parcel_call_logs l WHERE l.parcel_id = p.id AND l.call_type = 'Post-Calling')) AS post_pending
      `);
      res.json({ summary: result.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Automation: Birthday -> Devotee Calling ----------
  router.post('/devotee/from-birthday', async (req, res, next) => {
    try {
      const body = req.body || {};
      const ids = Array.isArray(body.devotee_ids)
        ? body.devotee_ids
        : [body.devotee_id];
      const devoteeIds = [...new Set(ids.map(toId).filter(Boolean))];
      if (!devoteeIds.length) {
        return res.status(400).json({ error: 'At least one devotee_id is required' });
      }
      const month = body.month === undefined || body.month === null || body.month === ''
        ? null
        : Number(body.month);
      if (month !== null && (!Number.isInteger(month) || month < 1 || month > 12)) {
        return res.status(400).json({ error: 'month must be 1-12 or null' });
      }

      let created = 0;
      for (const devoteeId of devoteeIds) {
        const existing = await db.query(
          `SELECT id FROM devotee_calling_assignments
            WHERE devotee_id = $1
              AND source_module = 'Birthday Management'
              AND birthday_month IS NOT DISTINCT FROM $2
            LIMIT 1`,
          [devoteeId, month]
        );
        if (existing.rows.length) continue;
        await db.query(
          `INSERT INTO devotee_calling_assignments
             (devotee_id, assigned_to, assigned_by, status, source_module, source_ref, birthday_month, created_by, notes)
           VALUES ($1, NULL, $2, 'Not Called', 'Birthday Management', 'Birthday Management', $3, $2, $4)`,
          [devoteeId, req.user.id, month, cleanText(body.notes)]
        );
        created += 1;
        await logAudit(db, req.user, 'BIRTHDAY_TO_CALLING', 'devotee_data', devoteeId, `Transferred birthday devotee #${devoteeId} to Devotee Calling`);
      }
      res.status(201).json({ created, total: devoteeIds.length });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Automation: Parcel -> Pre-Calling ----------
  router.post('/parcel/pre-call', async (req, res, next) => {
    try {
      const body = req.body || {};
      const parcelId = toId(body.parcel_id || body.parcelId);
      if (!parcelId) return res.status(400).json({ error: 'A valid parcel_id is required' });

      const existing = await db.query(
        `SELECT id FROM parcel_call_logs
          WHERE parcel_id = $1 AND call_type = 'Pre-Calling'
          LIMIT 1`,
        [parcelId]
      );
      if (existing.rows.length) {
        const log = await db.query('SELECT * FROM parcel_call_logs WHERE id = $1', [existing.rows[0].id]);
        return res.json({ created: false, log: log.rows[0] });
      }

      const result = await db.query(
        `INSERT INTO parcel_call_logs
           (parcel_id, call_type, caller_id, outcome, source, auto_created, remarks)
         VALUES ($1, 'Pre-Calling', $2, 'Not Called', 'Manual', FALSE, $3)
         RETURNING *`,
        [parcelId, req.user.id, cleanText(body.remarks || body.notes)]
      );
      await logAudit(db, req.user, 'PARCEL_PRE_CALL', 'parcels', parcelId, 'Created pre-calling entry');
      res.status(201).json({ created: true, log: result.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Delete call logs ----------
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

  router.post('/devotee/call-logs/delete', async (req, res, next) => {
    try {
      if (req.user.role !== 'admin') return res.status(403).json({ error: 'Only admin can bulk delete call logs' });
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(toId).filter(Boolean) : [];
      if (!ids.length) return res.status(400).json({ error: 'At least one devotee id is required' });
      const result = await db.query('DELETE FROM devotee_call_logs WHERE devotee_id = ANY($1::int[])', [ids]);
      await logAudit(db, req.user, 'BULK_DELETE_DEVOTEE_CALL_LOGS', 'devotee_call_logs', null, `Deleted ${result.rowCount} devotee call log(s)`);
      res.json({ deleted: result.rowCount || 0 });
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

  router.post('/parcel/call-logs/delete', async (req, res, next) => {
    try {
      if (req.user.role !== 'admin') return res.status(403).json({ error: 'Only admin can bulk delete call logs' });
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(toId).filter(Boolean) : [];
      if (!ids.length) return res.status(400).json({ error: 'At least one parcel id is required' });
      const result = await db.query('DELETE FROM parcel_call_logs WHERE parcel_id = ANY($1::int[])', [ids]);
      await logAudit(db, req.user, 'BULK_DELETE_PARCEL_CALL_LOGS', 'parcel_call_logs', null, `Deleted ${result.rowCount} parcel call log(s)`);
      res.json({ deleted: result.rowCount || 0 });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createCallingRoutes;
