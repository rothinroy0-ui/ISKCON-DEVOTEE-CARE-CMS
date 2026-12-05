const express = require('express');
const { logAudit } = require('../db');

let schemaPromise = null;

async function ensureTempleDevoteesSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS temple_devotees (
      id SERIAL PRIMARY KEY,
      full_name TEXT NOT NULL,
      dob TEXT NOT NULL,
      phone TEXT NOT NULL,
      created_by INTEGER,
      created_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

function createTempleDevoteeRoutes(db, { requireAuth }) {
  const router = express.Router();
  router.use(requireAuth);

  router.use((req, res, next) => {
    if (req.user?.role !== 'admin') {
      return res
        .status(403)
        .json({ error: 'Only admin can access Temple Devotees' });
    }
    next();
  });

  router.use(async (_req, _res, next) => {
    try {
      if (!schemaPromise) {
        schemaPromise = ensureTempleDevoteesSchema(db).catch((err) => {
          schemaPromise = null;
          throw err;
        });
      }
      await schemaPromise;
      next();
    } catch (err) {
      next(err);
    }
  });

  router.get('/', async (_req, res, next) => {
    try {
      const result = await db.query(
        `SELECT id, full_name, dob, phone, created_by_name, created_at, updated_at
           FROM temple_devotees
          ORDER BY id DESC`
      );
      res.json({ devotees: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const { full_name, dob, phone } = req.body || {};
      const cleanName = String(full_name || '').trim();
      const cleanDob = String(dob || '').trim();
      const cleanPhone = String(phone || '').trim();

      if (!cleanName || !cleanDob || !cleanPhone) {
        return res
          .status(400)
          .json({ error: 'Name, Date of Birth, and Phone Number are required' });
      }

      const inserted = await db.query(
        `INSERT INTO temple_devotees (full_name, dob, phone, created_by, created_by_name)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, full_name, dob, phone, created_by_name, created_at, updated_at`,
        [
          cleanName,
          cleanDob,
          cleanPhone,
          req.user?.id || null,
          req.user?.name || req.user?.username || 'Staff',
        ]
      );

      const row = inserted.rows[0];
      await logAudit(
        db,
        req.user,
        'TEMPLE_DEVOTEE_CREATE',
        'temple_devotees',
        row.id,
        `Registered temple devotee ${row.full_name} (${row.phone})`
      );

      res.status(201).json({ devotee: row });
    } catch (err) {
      next(err);
    }
  });

  router.put('/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid record id' });
      }

      const { full_name, dob, phone } = req.body || {};
      const cleanName = String(full_name || '').trim();
      const cleanDob = String(dob || '').trim();
      const cleanPhone = String(phone || '').trim();

      if (!cleanName || !cleanDob || !cleanPhone) {
        return res
          .status(400)
          .json({ error: 'Name, Date of Birth, and Phone Number are required' });
      }

      const updated = await db.query(
        `UPDATE temple_devotees
            SET full_name = $1,
                dob = $2,
                phone = $3,
                updated_at = NOW()
          WHERE id = $4
          RETURNING id, full_name, dob, phone, created_by_name, created_at, updated_at`,
        [cleanName, cleanDob, cleanPhone, id]
      );

      if (updated.rows.length === 0) {
        return res.status(404).json({ error: 'Temple devotee record not found' });
      }

      const row = updated.rows[0];
      await logAudit(
        db,
        req.user,
        'TEMPLE_DEVOTEE_UPDATE',
        'temple_devotees',
        row.id,
        `Updated temple devotee ${row.full_name}`
      );

      res.json({ devotee: row });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid record id' });
      }

      const deleted = await db.query(
        `DELETE FROM temple_devotees
          WHERE id = $1
          RETURNING id, full_name`,
        [id]
      );

      if (deleted.rows.length === 0) {
        return res.status(404).json({ error: 'Temple devotee record not found' });
      }

      const row = deleted.rows[0];
      await logAudit(
        db,
        req.user,
        'TEMPLE_DEVOTEE_DELETE',
        'temple_devotees',
        row.id,
        `Deleted temple devotee ${row.full_name}`
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createTempleDevoteeRoutes;
