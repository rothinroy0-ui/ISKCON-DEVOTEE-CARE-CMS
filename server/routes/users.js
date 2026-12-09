const express = require('express');
const {
  ALL_PERMISSIONS,
  DEFAULT_PERMISSIONS_BY_ROLE,
  VALID_ROLES,
  normalizeMobileNumber,
  resolvePermissions,
  hashPassword,
} = require('../auth');
const { logAudit } = require('../db');

function sanitizePermissions(perms, role) {
  if (Array.isArray(perms)) {
    const clean = Array.from(
      new Set(
        perms.filter((p) => p !== 'parcel_calling' && ALL_PERMISSIONS.includes(p))
      )
    );
    return JSON.stringify(clean);
  }
  return JSON.stringify(DEFAULT_PERMISSIONS_BY_ROLE[role] || DEFAULT_PERMISSIONS_BY_ROLE.viewer);
}

function createUserRoutes(db, { requireAuth, requireRole, requirePermission }) {
  const router = express.Router();
  const adminOnly =
    typeof requireRole === 'function'
      ? requireRole('admin')
      : (req, res, next) =>
          req.user?.role === 'admin'
            ? next()
            : res.status(403).json({ error: 'Only Admin users can manage users.' });
  router.use(requireAuth, adminOnly, requirePermission('users'));

  let phoneColReady = false;
  const ensurePhoneCol = async () => {
    if (phoneColReady) return;
    await db.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT');
    phoneColReady = true;
  };

  router.get('/', async (_req, res, next) => {
    try {
      await ensurePhoneCol();
      const result = await db.query(
        'SELECT id, name, username, email, phone, role, permissions, is_active, created_at, updated_at FROM users ORDER BY id ASC'
      );
      res.json({
        users: result.rows.map((u) => ({
          ...u,
          permissions: resolvePermissions(u),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/sevas', async (req, res, next) => {
    try {
      const userId = Number(req.params.id);
      if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({ error: 'Invalid user id' });
      }
      const result = await db.query(
        `SELECT id, seva_code, seva_title, status, due_date, priority
           FROM seva_assignments
          WHERE assigned_to = $1
            AND status IN ('Assigned', 'Accepted', 'In Progress')
          ORDER BY due_date ASC NULLS LAST, id DESC`,
        [userId]
      );
      res.json({ sevas: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      await ensurePhoneCol();
      const { name, email, phone, password, role, permissions, is_active = true } = req.body || {};
      const cleanName = String(name || '').trim();
      const cleanMobile = normalizeMobileNumber(phone);

      if (!cleanName || cleanMobile.length !== 10 || !password) {
        return res.status(400).json({
          error: 'Full name, 10-digit mobile number, and password are required',
        });
      }
      if (String(password).length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
      }

      const validRole = VALID_ROLES.includes(role) ? role : 'editor';
      const permsJson = sanitizePermissions(permissions, validRole);

      const existing = await db.query(
        `SELECT id FROM users
          WHERE username = $1
             OR RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '\\D', '', 'g'), 10) = $1
          LIMIT 1`,
        [cleanMobile]
      );
      if (existing.rows.length > 0) {
        return res.status(409).json({ error: 'A user with this mobile number already exists' });
      }

      const inserted = await db.query(
        `INSERT INTO users (name, username, email, phone, password_hash, role, permissions, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, name, username, email, phone, role, permissions, is_active, created_at, updated_at`,
        [
          cleanName,
          cleanMobile,
          email ? String(email).trim() : null,
          cleanMobile,
          hashPassword(String(password)),
          validRole,
          permsJson,
          Boolean(is_active),
        ]
      );
      const created = {
        ...inserted.rows[0],
        permissions: resolvePermissions(inserted.rows[0]),
      };

      await logAudit(
        db,
        req.user,
        'CREATE_USER',
        'user',
        created.id,
        `Created user ${created.username} (${created.role})`
      );
      res.status(201).json({ user: created });
    } catch (err) {
      next(err);
    }
  });

  router.put('/:id', async (req, res, next) => {
    try {
      await ensurePhoneCol();
      const userId = Number(req.params.id);
      const existingRes = await db.query('SELECT * FROM users WHERE id = $1', [userId]);
      const existing = existingRes.rows[0];
      if (!existing) {
        return res.status(404).json({ error: 'User not found' });
      }

      const { name, email, phone, role, permissions, is_active, password } = req.body || {};
      const nextName = name !== undefined ? String(name).trim() : existing.name;
      if (!nextName) {
        return res.status(400).json({ error: 'Name is required' });
      }

      const nextPhoneRaw = phone !== undefined ? normalizeMobileNumber(phone) : normalizeMobileNumber(existing.phone || existing.username);
      if (!nextPhoneRaw || nextPhoneRaw.length !== 10) {
        return res.status(400).json({ error: 'Valid 10-digit mobile number is required' });
      }

      const dup = await db.query(
        `SELECT id FROM users
          WHERE id <> $1
            AND (username = $2 OR RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '\\D', '', 'g'), 10) = $2)
          LIMIT 1`,
        [userId, nextPhoneRaw]
      );
      if (dup.rows.length > 0) {
        return res.status(409).json({ error: 'Another user already uses this mobile number' });
      }

      const nextEmail = email !== undefined ? (email ? String(email).trim() : null) : existing.email;
      const nextRole = role && VALID_ROLES.includes(role) ? role : existing.role;
      const nextActive = is_active !== undefined ? Boolean(is_active) : existing.is_active;
      const nextPerms =
        permissions !== undefined
          ? sanitizePermissions(permissions, nextRole)
          : existing.permissions;

      if (userId === req.user.id && !nextActive) {
        return res.status(400).json({ error: 'You cannot deactivate your own account' });
      }
      if (userId === req.user.id && nextRole !== 'admin') {
        return res.status(400).json({ error: 'You cannot remove your own admin role' });
      }

      let nextHash = existing.password_hash;
      if (password && String(password).trim().length > 0) {
        if (String(password).length < 6) {
          return res.status(400).json({ error: 'Password must be at least 6 characters' });
        }
        nextHash = hashPassword(String(password));
      }

      const updatedRes = await db.query(
        `UPDATE users
            SET name = $1,
                username = $2,
                email = $3,
                phone = $4,
                role = $5,
                permissions = $6,
                is_active = $7,
                password_hash = $8,
                updated_at = NOW()
          WHERE id = $9
         RETURNING id, name, username, email, phone, role, permissions, is_active, created_at, updated_at`,
        [nextName, nextPhoneRaw, nextEmail, nextPhoneRaw, nextRole, nextPerms, nextActive, nextHash, userId]
      );
      const updated = {
        ...updatedRes.rows[0],
        permissions: resolvePermissions(updatedRes.rows[0]),
      };

      await logAudit(
        db,
        req.user,
        'UPDATE_USER',
        'user',
        userId,
        `Updated user ${updated.username} (${updated.role})`
      );
      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const userId = Number(req.params.id);
      if (userId === req.user.id) {
        return res.status(400).json({ error: 'You cannot delete your own account' });
      }

      const existingRes = await db.query('SELECT id, username FROM users WHERE id = $1', [userId]);
      const existing = existingRes.rows[0];
      if (!existing) {
        return res.status(404).json({ error: 'User not found' });
      }

      await db.query('DELETE FROM users WHERE id = $1', [userId]);
      await logAudit(db, req.user, 'DELETE_USER', 'user', userId, `Deleted user ${existing.username}`);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createUserRoutes;
