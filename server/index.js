require('dotenv').config();
const express = require('express');
const compression = require('compression');
const fs = require('node:fs');
const path = require('node:path');
const { initDb } = require('./db');
const { ensureRecycleBinSchema } = require('./recycleBinMigration');
const { ensureVisitPlannerSchema } = require('./visitPlannerMigration');
const { ensureParcelManagementSchema } = require('./parcelManagementMigration');
const { ensureDevoteeVerificationSchema } = require('./devoteeVerificationMigration');
const { ensureMentorsSchema } = require('./mentorsMigration');
const { ensureMaritalStatusSchema } = require('./maritalStatusMigration');
const { ensureSpousePhotoSchema } = require('./spousePhotoMigration');
const { ensureCallingSchema } = require('./callingMigration');
const { ensureSevaSchema } = require('./sevaMigration');
const { ensureLocationSchema } = require('./locationMigration');
const { ensureParcelLotSchema } = require('./parcelLotMigration');
const { ensureSmartDeliverySchema } = require('./smartDeliveryMigration');
const { ensureDevoteeSecuritySchema } = require('./devoteeSecurityMigration');
const { ensureDevoteeRelationshipSchema } = require('./devoteeRelationshipMigration');
const { ensureGitaDaanSchema } = require('./gitaDaanMigration');
const { ensureIdCardSchema } = require('./idCardMigration');
const { warmDevoteeCache } = require('./devoteeCache');
const { createAuthMiddleware } = require('./auth');
const createAuthRoutes = require('./routes/auth');
const createUserRoutes = require('./routes/users');
const createDevoteeRoutes = require('./routes/devotees');
const createParcelRoutes = require('./routes/parcels');
const createParcelLotRoutes = require('./routes/parcelLots');
const createAnalyticsRoutes = require('./routes/analytics');
const createCallingRoutes = require('./routes/calling');
const createSevaRoutes = require('./routes/seva');
const createTempleDevoteeRoutes = require('./routes/templeDevotees');
const createSmartDeliveryRoutes = require('./routes/smartDelivery');
const createMediaRoutes = require('./routes/media');
const createGitaDaanRoutes = require('./routes/gitaDaan');

const PORT = Number(process.env.PORT) || 4000;

let appPromise = null;

async function createApp() {
  const db = await initDb();
  if (!process.env.VERCEL) {
    await Promise.all([
      ensureRecycleBinSchema(db).catch((err) =>
        console.error('RecycleBin migration warning:', err?.message)
      ),
      ensureVisitPlannerSchema(db).catch((err) =>
        console.error('VisitPlanner migration warning:', err?.message)
      ),
      ensureParcelManagementSchema(db).catch((err) =>
        console.error('ParcelManagement migration warning:', err?.message)
      ),
      ensureDevoteeVerificationSchema(db).catch((err) =>
        console.error('DevoteeVerification migration warning:', err?.message)
      ),
      ensureMentorsSchema(db).catch((err) =>
        console.error('Mentors migration warning:', err?.message)
      ),
      ensureMaritalStatusSchema(db).catch((err) =>
        console.error('MaritalStatus migration warning:', err?.message)
      ),
      ensureSpousePhotoSchema(db).catch((err) =>
        console.error('SpousePhoto migration warning:', err?.message)
      ),
      ensureSevaSchema(db).catch((err) =>
        console.error('Seva migration warning:', err?.message)
      ),
      ensureCallingSchema(db).catch((err) =>
        console.error('Calling migration warning:', err?.message)
      ),
      ensureLocationSchema(db).catch((err) =>
        console.error('Location migration warning:', err?.message)
      ),
      ensureParcelLotSchema(db).catch((err) =>
        console.error('ParcelLot migration warning:', err?.message)
      ),
      ensureSmartDeliverySchema(db).catch((err) =>
        console.error('SmartDelivery migration warning:', err?.message)
      ),
      ensureDevoteeSecuritySchema(db).catch((err) =>
        console.error('DevoteeSecurity RLS migration warning:', err?.message)
      ),
      ensureDevoteeRelationshipSchema(db).catch((err) =>
        console.error('DevoteeRelationship migration warning:', err?.message)
      ),
      ensureGitaDaanSchema(db).catch((err) =>
        console.error('GitaDaan migration warning:', err?.message)
      ),
      ensureIdCardSchema(db).catch((err) =>
        console.error('IdCard migration warning:', err?.message)
      ),
    ]);
  }
  const authMiddleware = createAuthMiddleware(db);

  // Keep the devotee cache warm on long-running servers. Serverless functions
  // are short-lived, so they rely on the per-invocation read instead.
  if (!process.env.VERCEL) {
    warmDevoteeCache(db);
    const refresher = setInterval(() => warmDevoteeCache(db), 120000);
    if (typeof refresher.unref === 'function') refresher.unref();
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(compression({ threshold: 1024 }));
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', async (_req, res, next) => {
    try {
      await db.query('SELECT 1');
      res.json({ ok: true, database: 'postgresql', timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  // Public, CDN-cached avatar proxy (Drive thumbnails served from our origin).
  app.use('/api/media', createMediaRoutes());

  app.use('/api/auth', createAuthRoutes(db, authMiddleware));
  app.use('/api/users', createUserRoutes(db, authMiddleware));
  app.use('/api/devotees', createDevoteeRoutes(db, authMiddleware));
  app.use('/api/parcels', createParcelRoutes(db, authMiddleware));
  app.use('/api/parcel-lots', createParcelLotRoutes(db, authMiddleware));
  app.use('/api/analytics', createAnalyticsRoutes(db, authMiddleware));
  app.use('/api/seva', createSevaRoutes(db, authMiddleware));
app.use('/api/calling', createCallingRoutes(db, authMiddleware));
  app.use('/api/temple-devotees', createTempleDevoteeRoutes(db, authMiddleware));
  app.use('/api/smart-delivery', createSmartDeliveryRoutes(db, authMiddleware));
  app.use('/api/gita-daan', createGitaDaanRoutes(db, authMiddleware));

  app.get('/api/settings/marquee', authMiddleware.requireAuth, async (_req, res, next) => {
    try {
      const r = await db
        .query("SELECT value FROM portal_settings WHERE key = 'marquee_config'")
        .catch(() => ({ rows: [] }));
      const defaults = {
        enabled: true,
        text: 'Hare Krishna! Welcome to ISKCON Durgapur (RADHAPUR Devotee Care) — Devotee Management System Portal.',
        behavior: 'scroll',
        speed: 'normal',
      };
      if (r.rows.length === 0) {
        return res.json({ marquee: defaults });
      }
      try {
        const parsed = JSON.parse(r.rows[0].value);
        return res.json({ marquee: { ...defaults, ...parsed } });
      } catch {
        return res.json({ marquee: defaults });
      }
    } catch (err) {
      next(err);
    }
  });

  app.put(
    '/api/settings/marquee',
    authMiddleware.requireAuth,
    authMiddleware.requirePermission('devotees_edit', 'bulk_fix'),
    async (req, res, next) => {
      try {
        const { enabled = true, text = '', behavior = 'scroll', speed = 'normal' } = req.body || {};
        const marquee = {
          enabled: Boolean(enabled),
          text: String(text || '').trim(),
          behavior: ['scroll', 'alternate'].includes(behavior) ? behavior : 'scroll',
          speed: ['slow', 'normal', 'fast'].includes(speed) ? speed : 'normal',
        };
        await db.query(
          `INSERT INTO portal_settings (key, value, updated_by, updated_at)
           VALUES ('marquee_config', $1, $2, NOW())
           ON CONFLICT (key) DO UPDATE SET
             value = EXCLUDED.value,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()`,
          [JSON.stringify(marquee), req.user.name || req.user.username]
        );
        res.json({ ok: true, marquee });
      } catch (err) {
        next(err);
      }
    }
  );

  const clientDist = path.join(__dirname, '..', 'client', 'dist');
  if (!process.env.VERCEL && fs.existsSync(clientDist)) {
    app.use(
      express.static(clientDist, {
        etag: true,
        lastModified: true,
        setHeaders(res, filePath) {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use((err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: err?.message || 'Internal server error' });
  });

  return app;
}

function getApp() {
  if (!appPromise) {
    appPromise = createApp().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

if (require.main === module) {
  getApp()
    .then((app) => {
      app.listen(PORT, () => {
        console.log(`CMS Portal server running at http://localhost:${PORT} (PostgreSQL)`);
      });
    })
    .catch((err) => {
      console.error('Failed to start CMS Portal server:', err.message);
      process.exit(1);
    });
}

module.exports = { createApp, getApp };
