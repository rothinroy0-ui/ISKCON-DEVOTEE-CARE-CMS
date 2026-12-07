const express = require('express');
const { verifyPassword, hashPassword, signToken, resolvePermissions } = require('../auth');
const { logAudit } = require('../db');

function createAuthRoutes(db, { requireAuth, requireRole }) {
  const router = express.Router();
  let phoneColReady = false;
  const ensurePhoneCol = async () => {
    if (phoneColReady) return;
    await db.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT');
    phoneColReady = true;
  };

  async function lookupDevoteeProfile(user) {
    try {
      const cleanPhone = String(user?.phone || '').replace(/\D/g, '').slice(-10);
      const cleanName = String(user?.name || '').trim().toLowerCase();
      if (!cleanPhone && !cleanName) return null;

      const res = await db.query(
        `SELECT id, devotee_id, full_name, initiated_name, spiritual_master,
                contact_no, whatsapp_no, dob, anniversary_date, gender,
                blood_group, town_city, full_address, marital_status, status
           FROM devotee_data
          WHERE deleted_at IS NULL
            AND (
              ($1 <> '' AND (RIGHT(REGEXP_REPLACE(COALESCE(contact_no::text, ''), '\\D', '', 'g'), 10) = $1
                          OR RIGHT(REGEXP_REPLACE(COALESCE(whatsapp_no::text, ''), '\\D', '', 'g'), 10) = $1))
              OR ($2 <> '' AND LOWER(TRIM(COALESCE(full_name, ''))) = $2)
            )
          ORDER BY CASE WHEN ($1 <> '' AND RIGHT(REGEXP_REPLACE(COALESCE(contact_no::text, ''), '\\D', '', 'g'), 10) = $1) THEN 0 ELSE 1 END, id ASC
          LIMIT 1`,
        [cleanPhone, cleanName]
      );
      return res.rows[0] || null;
    } catch {
      return null;
    }
  }

  router.post('/login', async (req, res, next) => {
    try {
      await ensurePhoneCol();
      const { username, password } = req.body || {};
      if (!username || !password) {
        return res.status(400).json({ error: 'Username and password are required' });
      }

      const result = await db.query(
        'SELECT id, name, username, email, phone, password_hash, role, permissions, is_active FROM users WHERE username = $1',
        [String(username).trim().toLowerCase()]
      );
      const user = result.rows[0];

      if (!user || !verifyPassword(String(password), user.password_hash)) {
        return res.status(401).json({ error: 'Invalid username or password' });
      }

      if (!user.is_active) {
        return res.status(403).json({ error: 'Your account is deactivated. Contact admin.' });
      }

      const token = signToken({ id: user.id, role: user.role });
      await logAudit(db, user, 'LOGIN', 'user', user.id, 'User logged in');
      const devoteeProfile = await lookupDevoteeProfile(user);

      res.json({
        token,
        user: {
          id: user.id,
          name: user.name,
          username: user.username,
          email: user.email,
          phone: user.phone || null,
          role: user.role,
          permissions: resolvePermissions(user),
          devoteeProfile,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, async (req, res) => {
    const devoteeProfile = await lookupDevoteeProfile(req.user);
    res.json({ user: { ...req.user, devoteeProfile } });
  });

  // Only Admin users can update profile fields; role is always verified from DB in requireAuth.
  const adminOnly =
    typeof requireRole === 'function'
      ? requireRole('admin')
      : (req, res, next) =>
          req.user?.role === 'admin'
            ? next()
            : res.status(403).json({ error: 'Only Admin users can update profile information.' });

  router.put('/profile', requireAuth, adminOnly, async (req, res, next) => {
    try {
      await ensurePhoneCol();
      const { name, email, phone } = req.body || {};
      const nextName = name !== undefined ? String(name).trim() : req.user.name;
      if (!nextName) {
        return res.status(400).json({ error: 'Name is required' });
      }
      const nextEmail = email !== undefined ? (email ? String(email).trim() : null) : req.user.email;
      const nextPhone = phone !== undefined ? (phone ? String(phone).trim() : null) : req.user.phone;

      const updated = await db.query(
        `UPDATE users
            SET name = $1, email = $2, phone = $3, updated_at = NOW()
          WHERE id = $4
          RETURNING id, name, username, email, phone, role, permissions, is_active`,
        [nextName, nextEmail, nextPhone, req.user.id]
      );
      const u = updated.rows[0];
      await logAudit(db, req.user, 'UPDATE_PROFILE', 'user', req.user.id, `Updated profile${nextPhone ? ` (phone: ${nextPhone})` : ''}`);
      res.json({
        user: {
          ...u,
          permissions: resolvePermissions(u),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/change-password', requireAuth, async (req, res, next) => {
    try {
      const { currentPassword, newPassword } = req.body || {};
      if (!currentPassword || !newPassword || String(newPassword).length < 6) {
        return res.status(400).json({ error: 'Current password and new password (min 6 chars) are required' });
      }

      const result = await db.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
      const row = result.rows[0];
      if (!row || !verifyPassword(String(currentPassword), row.password_hash)) {
        return res.status(400).json({ error: 'Current password is incorrect' });
      }

      await db.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
        hashPassword(String(newPassword)),
        req.user.id,
      ]);
      await logAudit(db, req.user, 'CHANGE_PASSWORD', 'user', req.user.id, 'Password updated');
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/forgot-password', async (req, res, next) => {
    try {
      const { username, email, newPassword } = req.body || {};
      const cleanUser = String(username || '').trim().toLowerCase();
      const cleanEmail = String(email || '').trim().toLowerCase();

      if (!cleanUser) {
        return res.status(400).json({ error: 'Username is required' });
      }

      const result = await db.query(
        'SELECT id, name, username, email, is_active FROM users WHERE LOWER(username) = $1',
        [cleanUser]
      );
      const user = result.rows[0];
      if (!user) {
        return res.status(404).json({ error: 'No account found with that username.' });
      }
      if (!user.is_active) {
        return res.status(403).json({ error: 'Account is deactivated. Please contact Admin.' });
      }

      const storedEmail = String(user.email || '').trim().toLowerCase();

      // If the user has an email on file and provided matching email + newPassword, reset immediately.
      if (storedEmail && cleanEmail && storedEmail === cleanEmail) {
        if (!newPassword || String(newPassword).length < 6) {
          return res.status(400).json({ error: 'New password must be at least 6 characters.' });
        }
        await db.query(
          'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
          [hashPassword(String(newPassword)), user.id]
        );
        await logAudit(
          db,
          user,
          'FORGOT_PASSWORD_RESET',
          'user',
          user.id,
          `Password reset via Forgot Password (${user.username})`
        );
        return res.json({
          ok: true,
          reset: true,
          message: 'Password reset successfully! You can now sign in with your new password.',
        });
      }

      // If email did not match when account has an email
      if (storedEmail && cleanEmail && storedEmail !== cleanEmail) {
        return res.status(400).json({
          error: 'Registered email does not match our records for this username.',
        });
      }

      // Otherwise log a reset request for Admin in audit_logs
      await logAudit(
        db,
        user,
        'PASSWORD_RESET_REQUEST',
        'user',
        user.id,
        `Password reset requested by ${user.name} (@${user.username})`
      );
      return res.json({
        ok: true,
        reset: false,
        message: storedEmail
          ? 'Enter your registered email and a new password to reset immediately, or contact Admin.'
          : 'No email is linked to this account. Your reset request has been logged for the Admin to update in User Management.',
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createAuthRoutes;
