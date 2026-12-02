const express = require('express');
const { logAudit } = require('../db');
const { ensureSevaSchema, computeSevaStatus } = require('../sevaMigration');

const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TERMINAL_STATUSES = ['Completed', 'Rejected', 'Cancelled'];

const ASSIGNMENT_SELECT = `
  SELECT s.*, u.name AS user_name, u.phone AS assigned_to_phone, a.name AS assigned_by_name
    FROM seva_assignments s
    LEFT JOIN users u ON u.id = s.assigned_to
    LEFT JOIN users a ON a.id = s.assigned_by
`;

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
  return !DATE_RE.test(String(raw).trim());
}

function withComputed(row) {
  return { ...row, computed_status: computeSevaStatus(row) };
}

async function withTransaction(db, fn) {
  if (typeof db.connect !== 'function') return fn(db);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    throw err;
  } finally {
    client.release();
  }
}

function fetchAssignment(queryable, id, ownerId = null) {
  const params = [id];
  let where = 'WHERE s.id = $1';
  if (ownerId !== null) {
    params.push(ownerId);
    where += ' AND s.assigned_to = $2';
  }
  return queryable
    .query(`${ASSIGNMENT_SELECT} ${where}`, params)
    .then((result) => result.rows[0] || null);
}

async function logSevaActivity(db, assignmentId, user, action, oldStatus, newStatus, remarks) {
  await db.query(
    `INSERT INTO seva_activity_logs
       (assignment_id, performed_by, action, old_status, new_status, remarks)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      assignmentId,
      user?.id || null,
      action,
      oldStatus || null,
      newStatus || null,
      remarks || null,
    ]
  );
}

async function notifyAdmins(db, assignment, user, note, title = 'Seva Completed!') {
  // Prefer the database server timestamp captured by UPDATE ... RETURNING.
  const stamp = assignment.completed_at || assignment.rejected_at
    ? new Date(assignment.completed_at || assignment.rejected_at)
    : new Date();
  const formattedDate = stamp.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
  const formattedTime = stamp.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
  const rejected = title === 'Seva Rejected';
  const message = [
    rejected ? 'Seva Rejected!' : 'Seva Completed!',
    `User: ${user?.name || user?.username || 'Unknown'}`,
    `Seva: ${assignment.seva_title}`,
    `${rejected ? 'Rejected' : 'Completed'} On: ${formattedDate}`,
    `Time: ${formattedTime}`,
    `Status: ${rejected ? 'Rejected' : 'Completed'}`,
    `Note: ${note || '—'}`,
    `Assignment ID: ${assignment.seva_code || assignment.id}`,
  ].join('\n');

  const admins = await db.query(
    "SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE"
  );
  if (!admins.rows.length) return;

  const values = [];
  const params = [];
  admins.rows.forEach((admin, index) => {
    const base = index * 4;
    values.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, NOW())`);
    params.push(admin.id, assignment.id, title, message);
  });
  await db.query(
    `INSERT INTO seva_notifications
       (recipient_user_id, assignment_id, notification_title, notification_message, created_at)
     VALUES ${values.join(', ')}`,
    params
  );
}

async function completeSevaAssignment(queryable, id, user, note, oldStatus) {
  const result = await queryable.query(
    `UPDATE seva_assignments
        SET status = 'Completed', completed_at = NOW(), completed_by = $3,
            completion_note = $4, updated_at = NOW()
      WHERE id = $1 AND assigned_to = $2
        AND status IN ('In Progress', 'Accepted')
      RETURNING *`,
    [id, user.id, user.id, note]
  );
  const assignment = result.rows[0];
  if (!assignment) return null;
  await logSevaActivity(queryable, id, user, 'COMPLETED', oldStatus, 'Completed', note);
  await notifyAdmins(queryable, assignment, user, note);
  return assignment;
}

function createSevaRoutes(db, { requireAuth, requirePermission } = {}) {
  const router = express.Router();
  router.use(requireAuth);

  // Vercel does not run server/index.js migrations, so make sure the additive
  // Seva schema exists before any read or write. Single-flight to avoid a
  // DDL stampede on cold starts.
  let schemaReadyPromise = null;
  router.use(async (_req, _res, next) => {
    try {
      if (!schemaReadyPromise) {
        schemaReadyPromise = ensureSevaSchema(db).catch((err) => {
          schemaReadyPromise = null;
          console.error('Seva schema lazy check warning:', err?.message);
        });
      }
      await schemaReadyPromise;
      next();
    } catch (err) {
      next(err);
    }
  });

  const adminOnly = requirePermission('seva_manage');

  // ── Notifications (any authenticated user, own rows only) ─────────────────
  router.get('/notifications', async (req, res, next) => {
    try {
      const [list, unread] = await Promise.all([
        db.query(
          `SELECT id, recipient_user_id, assignment_id, notification_title,
                  notification_message, is_read, read_at, created_at
             FROM seva_notifications
            WHERE recipient_user_id = $1
            ORDER BY created_at DESC, id DESC
            LIMIT 50`,
          [req.user.id]
        ),
        db.query(
          `SELECT COUNT(*)::int AS unread
             FROM seva_notifications
            WHERE recipient_user_id = $1 AND is_read = FALSE`,
          [req.user.id]
        ),
      ]);
      res.json({
        notifications: list.rows,
        unread: unread.rows[0]?.unread || 0,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/notifications/read-all', async (req, res, next) => {
    try {
      await db.query(
        `UPDATE seva_notifications
            SET is_read = TRUE, read_at = NOW()
          WHERE recipient_user_id = $1 AND is_read = FALSE`,
        [req.user.id]
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/notifications/:id/read', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid notification id' });
      const result = await db.query(
        `UPDATE seva_notifications
            SET is_read = TRUE, read_at = COALESCE(read_at, NOW())
          WHERE id = $1 AND recipient_user_id = $2
          RETURNING id`,
        [id, req.user.id]
      );
      if (!result.rows[0]) {
        return res.status(404).json({ error: 'Notification not found' });
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ── My sevas (owner-scoped by req.user.id only) ───────────────────────────
  router.get('/my', async (req, res, next) => {
    try {
      const result = await db.query(
        `${ASSIGNMENT_SELECT} WHERE s.assigned_to = $1 ORDER BY s.created_at DESC, s.id DESC`,
        [req.user.id]
      );
      res.json({ assignments: result.rows.map(withComputed) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/my/:id/accept', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid assignment id' });
      const existing = await fetchAssignment(db, id, req.user.id);
      if (!existing) return res.status(404).json({ error: 'Seva assignment not found' });
      if (existing.status !== 'Assigned') {
        return res.status(409).json({
          error: `Only an Assigned seva can be accepted (current status: ${existing.status}).`,
        });
      }
      const result = await db.query(
        `UPDATE seva_assignments
            SET status = 'Accepted', accepted_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND assigned_to = $2 AND status = 'Assigned'
          RETURNING id`,
        [id, req.user.id]
      );
      if (!result.rows[0]) {
        return res.status(409).json({ error: 'This seva can no longer be accepted.' });
      }
      await logSevaActivity(db, id, req.user, 'ACCEPTED', existing.status, 'Accepted', null);
      await logAudit(db, req.user, 'SEVA_ACCEPT', 'seva_assignments', id, `Accepted "${existing.seva_title}"`);
      res.json({ assignment: withComputed(await fetchAssignment(db, id)) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/my/:id/start', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid assignment id' });
      const existing = await fetchAssignment(db, id, req.user.id);
      if (!existing) return res.status(404).json({ error: 'Seva assignment not found' });
      if (existing.status !== 'Accepted') {
        return res.status(409).json({
          error: `Only an Accepted seva can be started (current status: ${existing.status}).`,
        });
      }
      const result = await db.query(
        `UPDATE seva_assignments
            SET status = 'In Progress', started_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND assigned_to = $2 AND status = 'Accepted'
          RETURNING id`,
        [id, req.user.id]
      );
      if (!result.rows[0]) {
        return res.status(409).json({ error: 'This seva can no longer be started.' });
      }
      await logSevaActivity(db, id, req.user, 'STARTED', existing.status, 'In Progress', null);
      await logAudit(db, req.user, 'SEVA_START', 'seva_assignments', id, `Started "${existing.seva_title}"`);
      res.json({ assignment: withComputed(await fetchAssignment(db, id)) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/my/:id/complete', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid assignment id' });
      const note = cleanText(req.body?.completion_note);

      const existing = await fetchAssignment(db, id, req.user.id);
      if (!existing) return res.status(404).json({ error: 'Seva assignment not found' });
      if (existing.status === 'Completed') {
        return res.status(409).json({ error: 'This seva is already completed.' });
      }
      if (!['In Progress', 'Accepted'].includes(existing.status)) {
        return res.status(409).json({
          error: `Seva must be Accepted or In Progress before it can be completed (current status: ${existing.status}).`,
        });
      }

      // All writes (status, activity log, admin notifications) share one
      // transaction so a partial completion can never be persisted.
      await withTransaction(db, async (client) => {
        const assignment = await completeSevaAssignment(
          client,
          id,
          req.user,
          note,
          existing.status
        );
        if (!assignment) {
          const conflict = new Error('This seva is already completed.');
          conflict.statusCode = 409;
          throw conflict;
        }
        await logAudit(
          client,
          req.user,
          'SEVA_COMPLETE',
          'seva_assignments',
          id,
          `Completed "${existing.seva_title}"${note ? ` · ${note}` : ''}`
        );
      });

      res.json({ assignment: withComputed(await fetchAssignment(db, id)) });
    } catch (err) {
      if (err?.statusCode === 409) {
        return res.status(409).json({ error: err.message });
      }
      next(err);
    }
  });

  router.post('/my/:id/reject', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid assignment id' });
      const reason = cleanText(req.body?.reason);

      const existing = await fetchAssignment(db, id, req.user.id);
      if (!existing) return res.status(404).json({ error: 'Seva assignment not found' });
      if (!['Assigned', 'Accepted'].includes(existing.status)) {
        return res.status(409).json({
          error: `Only an Assigned or Accepted seva can be rejected (current status: ${existing.status}).`,
        });
      }

      const result = await db.query(
        `UPDATE seva_assignments
            SET status = 'Rejected', rejected_at = NOW(), rejection_reason = $3,
                updated_at = NOW()
          WHERE id = $1 AND assigned_to = $2
            AND status IN ('Assigned', 'Accepted')
          RETURNING *`,
        [id, req.user.id, reason]
      );
      const assignment = result.rows[0];
      if (!assignment) {
        return res.status(409).json({ error: 'This seva can no longer be rejected.' });
      }
      await logSevaActivity(db, id, req.user, 'REJECTED', existing.status, 'Rejected', reason);
      await notifyAdmins(db, assignment, req.user, reason, 'Seva Rejected');
      await logAudit(db, req.user, 'SEVA_REJECT', 'seva_assignments', id, `Rejected "${existing.seva_title}"`);
      res.json({ assignment: withComputed(await fetchAssignment(db, id)) });
    } catch (err) {
      next(err);
    }
  });

  // ── Admin endpoints ───────────────────────────────────────────────────────
  router.get('/admin/users', adminOnly, async (_req, res, next) => {
    try {
      const result = await db.query(
        `SELECT id, name, username, phone, role, is_active
           FROM users
          WHERE is_active = TRUE
          ORDER BY name ASC`
      );
      res.json({ users: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.get('/admin/summary', adminOnly, async (req, res, next) => {
    try {
      const [summary, unread] = await Promise.all([
        db.query(`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'Assigned')::int AS assigned,
            COUNT(*) FILTER (WHERE status = 'Accepted')::int AS accepted,
            COUNT(*) FILTER (WHERE status = 'In Progress')::int AS in_progress,
            COUNT(*) FILTER (WHERE status = 'Completed')::int AS completed,
            COUNT(*) FILTER (WHERE status = 'Rejected')::int AS rejected,
            COUNT(*) FILTER (WHERE status = 'Cancelled')::int AS cancelled,
            COUNT(*) FILTER (
              WHERE status NOT IN ('Completed', 'Rejected', 'Cancelled')
                AND due_date < CURRENT_DATE
            )::int AS overdue
          FROM seva_assignments
        `),
        db.query(
          `SELECT COUNT(*)::int AS unread
             FROM seva_notifications
            WHERE recipient_user_id = $1 AND is_read = FALSE`,
          [req.user.id]
        ),
      ]);
      res.json({
        summary: summary.rows[0],
        unread: unread.rows[0]?.unread || 0,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/admin/assignments', adminOnly, async (req, res, next) => {
    try {
      const {
        status = '',
        user_id = '',
        department = '',
        from = '',
        to = '',
        search = '',
      } = req.query;

      if (badDate(from) || badDate(to)) {
        return res.status(400).json({ error: 'from/to must be YYYY-MM-DD' });
      }

      const conditions = [];
      const params = [];
      const add = (sql, value) => {
        params.push(value);
        conditions.push(sql.replace('$P', `$${params.length}`));
      };

      const uid = toId(user_id);
      if (uid) add('s.assigned_to = $P', uid);
      if (cleanText(department)) add('s.department = $P', cleanText(department));
      if (cleanText(from)) add('s.assigned_at::date >= $P::date', cleanText(from));
      if (cleanText(to)) add('s.assigned_at::date <= $P::date', cleanText(to));

      const q = cleanText(search);
      if (q) {
        const like = `%${q}%`;
        params.push(like, like, like);
        const n = params.length;
        conditions.push(
          `(s.seva_title ILIKE $${n - 2} OR s.seva_code ILIKE $${n - 1} OR u.name ILIKE $${n})`
        );
      }

      const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
      const result = await db.query(
        `${ASSIGNMENT_SELECT}${where} ORDER BY s.created_at DESC, s.id DESC`,
        params
      );

      let rows = result.rows;
      const wantedStatus = String(status || '').trim();
      if (wantedStatus === 'Overdue') {
        rows = rows.filter((row) => computeSevaStatus(row) === 'Overdue');
      } else if (wantedStatus) {
        rows = rows.filter((row) => row.status === wantedStatus);
      }

      res.json({ assignments: rows.map(withComputed) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/assignments', adminOnly, async (req, res, next) => {
    try {
      const body = req.body || {};
      const title = cleanText(body.seva_title);
      if (!title) return res.status(400).json({ error: 'seva_title is required' });
      if (badDate(body.start_date) || badDate(body.due_date)) {
        return res.status(400).json({ error: 'start_date/due_date must be YYYY-MM-DD' });
      }

      const rawIds = Array.isArray(body.assigned_to) ? body.assigned_to : [body.assigned_to];
      const ids = [...new Set(rawIds.map(toId).filter((id) => id !== null))];
      if (!ids.length) {
        return res.status(400).json({ error: 'At least one valid assigned_to user id is required' });
      }
      const users = await db.query(
        'SELECT id FROM users WHERE is_active = TRUE AND id = ANY($1::int[])',
        [ids]
      );
      if (!users.rows.length) {
        return res.status(400).json({ error: 'None of the selected users exist or are active' });
      }

      const priority = PRIORITIES.includes(body.priority) ? body.priority : 'Medium';
      const values = {
        seva_title: title,
        description: cleanText(body.description),
        instructions: cleanText(body.instructions),
        department: cleanText(body.department),
        priority,
        start_date: cleanText(body.start_date),
        due_date: cleanText(body.due_date),
        attachment_url: cleanText(body.attachment_url),
      };

      const createdRows = await withTransaction(db, async (client) => {
        const out = [];
        for (const userId of users.rows.map((row) => row.id)) {
          const inserted = await client.query(
            `INSERT INTO seva_assignments (
               seva_title, description, instructions, assigned_to, assigned_by,
               department, priority, start_date, due_date, attachment_url, assigned_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
             RETURNING id`,
            [
              values.seva_title,
              values.description,
              values.instructions,
              userId,
              req.user.id,
              values.department,
              values.priority,
              values.start_date,
              values.due_date,
              values.attachment_url,
            ]
          );
          const id = inserted.rows[0].id;
          const coded = await client.query(
            `UPDATE seva_assignments
                SET seva_code = 'SV-' || EXTRACT(YEAR FROM assigned_at)::text || '-' || LPAD(id::text, 5, '0')
              WHERE id = $1
              RETURNING *`,
            [id]
          );
          const row = coded.rows[0];
          out.push(row);
          await logAudit(
            client,
            req.user,
            'CREATE_SEVA_ASSIGNMENT',
            'seva_assignments',
            id,
            `Assigned "${row.seva_title}" to user #${userId}`
          );
          await logSevaActivity(
            client,
            id,
            req.user,
            'ASSIGNED',
            null,
            'Assigned',
            `Assigned to user #${userId} by ${req.user.name || req.user.username || 'Staff'}`
          );
        }
        return out;
      });

      const idsCreated = createdRows.map((row) => row.id);
      const final = await db.query(
        `${ASSIGNMENT_SELECT} WHERE s.id = ANY($1::int[]) ORDER BY s.id ASC`,
        [idsCreated]
      );
      res.status(201).json({
        created: idsCreated.length,
        assignments: final.rows.map(withComputed),
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/admin/assignments/:id', adminOnly, async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid assignment id' });
      const body = req.body || {};
      const existing = await fetchAssignment(db, id);
      if (!existing) return res.status(404).json({ error: 'Seva assignment not found' });

      if (existing.status === 'Completed') {
        const restricted = [
          'status', 'assigned_to', 'assigned_by', 'seva_title', 'priority',
          'start_date', 'due_date', 'completed_at', 'completed_by',
          'completion_note', 'rejected_at', 'cancelled_at',
        ];
        const attempted = restricted.filter((key) =>
          Object.prototype.hasOwnProperty.call(body, key)
        );
        if (attempted.length) {
          return res.status(409).json({
            error: 'A completed seva may only have its notes, department and attachment edited.',
          });
        }
      }

      if (badDate(body.start_date) || badDate(body.due_date)) {
        return res.status(400).json({ error: 'start_date/due_date must be YYYY-MM-DD' });
      }

      const nextTitle = body.seva_title !== undefined ? cleanText(body.seva_title) : existing.seva_title;
      if (!nextTitle) return res.status(400).json({ error: 'seva_title cannot be empty' });
      const nextPriority = body.priority !== undefined ? body.priority : existing.priority;
      if (!PRIORITIES.includes(nextPriority)) {
        return res.status(400).json({ error: 'Invalid priority' });
      }

      const dateValue = (raw, current) => {
        if (raw === undefined) return current;
        return raw === null || raw === '' ? null : String(raw).trim();
      };

      const updated = await db.query(
        `UPDATE seva_assignments
            SET seva_title = $2, description = $3, instructions = $4,
                department = $5, priority = $6, start_date = $7,
                due_date = $8, attachment_url = $9, updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [
          id,
          nextTitle,
          body.description !== undefined ? cleanText(body.description) : existing.description,
          body.instructions !== undefined ? cleanText(body.instructions) : existing.instructions,
          body.department !== undefined ? cleanText(body.department) : existing.department,
          nextPriority,
          dateValue(body.start_date, existing.start_date),
          dateValue(body.due_date, existing.due_date),
          body.attachment_url !== undefined ? cleanText(body.attachment_url) : existing.attachment_url,
        ]
      );
      if (!updated.rows[0]) return res.status(404).json({ error: 'Seva assignment not found' });

      await logAudit(db, req.user, 'UPDATE_SEVA_ASSIGNMENT', 'seva_assignments', id, `Edited "${nextTitle}"`);
      await logSevaActivity(db, id, req.user, 'UPDATED', existing.status, existing.status, 'Assignment details edited');
      res.json({ assignment: withComputed(await fetchAssignment(db, id)) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/assignments/:id/reassign', adminOnly, async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid assignment id' });
      const rawTarget = Array.isArray(req.body?.assigned_to)
        ? req.body.assigned_to[0]
        : req.body?.assigned_to;
      const target = toId(rawTarget);
      if (!target) return res.status(400).json({ error: 'A valid assigned_to user id is required' });

      const existing = await fetchAssignment(db, id);
      if (!existing) return res.status(404).json({ error: 'Seva assignment not found' });
      if (TERMINAL_STATUSES.includes(existing.status)) {
        return res.status(409).json({
          error: `A ${existing.status.toLowerCase()} seva cannot be reassigned.`,
        });
      }
      const user = await db.query(
        'SELECT id, name FROM users WHERE id = $1 AND is_active = TRUE',
        [target]
      );
      if (!user.rows[0]) {
        return res.status(400).json({ error: 'Selected user not found or inactive' });
      }

      await db.query(
        'UPDATE seva_assignments SET assigned_to = $2, updated_at = NOW() WHERE id = $1',
        [id, target]
      );
      await logSevaActivity(
        db,
        id,
        req.user,
        'REASSIGNED',
        existing.status,
        existing.status,
        `Reassigned from user #${existing.assigned_to} to ${target} (${user.rows[0].name})`
      );
      await logAudit(
        db,
        req.user,
        'REASSIGN_SEVA',
        'seva_assignments',
        id,
        `Reassigned "${existing.seva_title}" to ${user.rows[0].name}`
      );
      res.json({ assignment: withComputed(await fetchAssignment(db, id)) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/assignments/:id/cancel', adminOnly, async (req, res, next) => {
    try {
      if (req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Only an admin can cancel a seva assignment' });
      }
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid assignment id' });
      const reason = cleanText(req.body?.reason);

      const existing = await fetchAssignment(db, id);
      if (!existing) return res.status(404).json({ error: 'Seva assignment not found' });
      if (existing.status === 'Cancelled') {
        return res.status(409).json({ error: 'This seva is already cancelled.' });
      }
      if (TERMINAL_STATUSES.includes(existing.status)) {
        return res.status(409).json({
          error: `A ${existing.status.toLowerCase()} seva cannot be cancelled.`,
        });
      }

      const updated = await db.query(
        `UPDATE seva_assignments
            SET status = 'Cancelled', cancelled_at = NOW(), cancellation_reason = $2,
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [id, reason]
      );
      if (!updated.rows[0]) return res.status(404).json({ error: 'Seva assignment not found' });

      await logSevaActivity(db, id, req.user, 'CANCELLED', existing.status, 'Cancelled', reason);
      await logAudit(db, req.user, 'CANCEL_SEVA', 'seva_assignments', id, `Cancelled "${existing.seva_title}"`);
      res.json({ assignment: withComputed(await fetchAssignment(db, id)) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/admin/assignments/:id/history', adminOnly, async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid assignment id' });
      const result = await db.query(
        `SELECT id, assignment_id, performed_by, action, old_status, new_status,
                remarks, created_at
           FROM seva_activity_logs
          WHERE assignment_id = $1
          ORDER BY created_at DESC, id DESC`,
        [id]
      );
      res.json({ history: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.get('/admin/report', adminOnly, async (req, res, next) => {
    try {
      const { from = '', to = '' } = req.query;
      if (badDate(from) || badDate(to)) {
        return res.status(400).json({ error: 'from/to must be YYYY-MM-DD' });
      }

      const conditions = [];
      const params = [];
      if (cleanText(from)) {
        params.push(cleanText(from));
        conditions.push(`s.assigned_at::date >= $${params.length}::date`);
      }
      if (cleanText(to)) {
        params.push(cleanText(to));
        conditions.push(`s.assigned_at::date <= $${params.length}::date`);
      }
      const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';

      const result = await db.query(
        `SELECT s.id, s.seva_code, s.seva_title, s.assigned_at, s.due_date,
                s.status, s.completed_at, s.completion_note, s.department,
                s.priority, u.name AS user_name, a.name AS assigned_by_name,
                c.name AS completed_by_name
           FROM seva_assignments s
           LEFT JOIN users u ON u.id = s.assigned_to
           LEFT JOIN users a ON a.id = s.assigned_by
           LEFT JOIN users c ON c.id = s.completed_by
           ${where}
          ORDER BY s.assigned_at DESC, s.id DESC`,
        params
      );
      res.json({ rows: result.rows.map(withComputed) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/admin/assignments/:id', adminOnly, async (req, res, next) => {
    try {
      if (req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Only an admin can delete a seva assignment' });
      }
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid assignment id' });
      const existing = await fetchAssignment(db, id);
      if (!existing) return res.status(404).json({ error: 'Seva assignment not found' });

      await db.query('DELETE FROM seva_activity_logs WHERE assignment_id = $1', [id]);
      await db.query('DELETE FROM seva_notifications WHERE assignment_id = $1', [id]);
      await db.query('DELETE FROM seva_assignments WHERE id = $1', [id]);
      await logAudit(db, req.user, 'DELETE_SEVA_ASSIGNMENT', 'seva_assignments', id, `Deleted "${existing.seva_title}"`);
      res.json({ ok: true, id });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createSevaRoutes;
