const express = require('express');
const zlib = require('node:zlib');
const { logAudit } = require('../db');
const { invalidateDevoteeCache } = require('../devoteeCache');
const { getLocalToday, parseDob } = require('../utils/birthday');
const { ensureParcelManagementSchema } = require('../parcelManagementMigration');
const { ensureDevoteeRelationshipSchema } = require('../devoteeRelationshipMigration');
const { ensureCallingSchema } = require('../callingMigration');
const { ensureLocationSchema } = require('../locationMigration');
const { normalizePhotoUrl } = require('../utils/photo');

// Run the additive Local Delivery location migration once per server process.
// The migration itself has a fast-path check, so this is safe on serverless.
let locationSchemaPromise = null;
function ensureLocationSchemaOnce(db) {
  if (!locationSchemaPromise) {
    locationSchemaPromise = ensureLocationSchema(db).catch((err) => {
      locationSchemaPromise = null;
      throw err;
    });
  }
  return locationSchemaPromise;
}

function cleanLocationValue(value) {
  const text = String(value ?? '').trim();
  return text || null;
}

function hasSameMonthCelebration(dev) {
  const b = parseDob(dev?.dob);
  const a = parseDob(dev?.anniversary_date);
  return Boolean(b && a && b.month === a.month);
}

async function rememberAreaPin(db, area, subArea, pinCode) {
  const cleanArea = cleanLocationValue(area);
  const cleanPin = cleanLocationValue(pinCode);
  if (!cleanArea || !cleanPin) return;
  await db
    .query(
      `INSERT INTO area_pin_codes (area, sub_area, pin_code)
       VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [cleanArea, cleanLocationValue(subArea) || '', cleanPin]
    )
    .catch((err) => console.error('Area/PIN mapping warning:', err?.message));
}

function extractTextFromPdfBuffer(buffer) {
  try {
    const raw = buffer.toString('latin1');
    const chunks = [];
    const streamRegex = /stream[\r\n]+([\s\S]*?)[\r\n]*endstream/g;
    let match;
    while ((match = streamRegex.exec(raw)) !== null) {
      const streamBytes = Buffer.from(match[1], 'latin1');
      let decoded = '';
      try {
        decoded = zlib.inflateSync(streamBytes).toString('latin1');
      } catch {
        try {
          decoded = zlib.inflateRawSync(streamBytes).toString('latin1');
        } catch {
          decoded = match[1];
        }
      }
      // Extract PDF text literals inside (...)
      const litMatches = decoded.match(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g);
      if (litMatches) {
        const joined = litMatches
          .map((s) =>
            s
              .slice(1, -1)
              .replace(/\\([()\\])/g, '$1')
              .replace(/\\n/g, '\n')
              .replace(/\\r/g, ' ')
              .replace(/\\t/g, ' ')
          )
          .filter((s) => /[a-zA-Z0-9]/.test(s))
          .join(' ');
        if (joined.trim()) chunks.push(joined);
      }
    }
    if (chunks.length > 0) return chunks.join('\n');
    // Fallback: extract printable ASCII runs
    return (raw.match(/[A-Za-z0-9@.,:/\-_ ]{4,}/g) || []).join('\n');
  } catch {
    return '';
  }
}

const TEMPLE_COORDS = { lat: 23.5784335, lng: 87.296964 };
const SELF_DELIVERY_RADIUS_KM = 8;

const PARCEL_CATEGORIES = [
  'Regular Devotee Parcel',
  'Special Mahaprasad Gift Box',
  // New UI categories; legacy values remain accepted for existing parcels.
  'Birthday Parcel',
  'Anniversary Parcel',
];

const DELIVERY_METHODS = ['delhivery', 'self_delivery'];

const DELHIVERY_STATUSES = [
  'Registered',
  'Ready for Dispatch',
  'Dispatched',
  'Handed Over',
  'In Transit',
  'Out for Delivery',
  'Delivered',
  'Rejected',
  'Returned',
  'Failed',
];

const SELF_DELIVERY_STATUSES = [
  'Registered',
  'Ready for Delivery',
  'Dispatched',
  'Volunteer Assigned',
  'In Transit',
  'Out for Delivery',
  'Delivered',
  'Rejected',
  'Returned',
  'Failed',
  'Rescheduled',
];

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const aLat = (lat1 * Math.PI) / 180;
  const bLat = (lat2 * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat) * Math.cos(bLat) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function parcelDateIso(raw) {
  const parsed = parseDob(raw);
  if (!parsed) return '';
  return `${parsed.year}-${String(parsed.month).padStart(2, '0')}-${String(
    parsed.day
  ).padStart(2, '0')}`;
}

function syncLegacyGiftStatus(workflowStatus) {
  if (workflowStatus === 'Delivered') return 'delivered';
  if (
    workflowStatus === 'In Transit' ||
    workflowStatus === 'Out for Delivery' ||
    workflowStatus === 'Handed Over' ||
    workflowStatus === 'Dispatched'
  ) {
    return 'in_transit';
  }
  return 'packed';
}

function suggestDeliveryMethod(distanceKm, townCity, fullAddress) {
  if (Number.isFinite(Number(distanceKm))) {
    return Number(distanceKm) <= SELF_DELIVERY_RADIUS_KM
      ? 'self_delivery'
      : 'delhivery';
  }
  const text = `${townCity || ''} ${fullAddress || ''}`.toLowerCase();
  if (text.includes('durgapur')) return 'self_delivery';
  return 'delhivery';
}

function isValidStatusForMethod(method, status) {
  if (method === 'delhivery') return DELHIVERY_STATUSES.includes(status);
  if (method === 'self_delivery') return SELF_DELIVERY_STATUSES.includes(status);
  return false;
}

// The UI reasons about six shared labels. Translate the two labels that have
// method-specific stored values before validation so Local Home Delivery and
// Parcel Seva can send the same values.
function resolveWorkflowStatusForMethod(method, status) {
  const label = String(status || '').trim();
  if (label === 'Pending' || label === 'Pre-Calling Pending') {
    return method === 'delhivery' ? 'Ready for Dispatch' : 'Ready for Delivery';
  }
  if (label === 'Rejected') return 'Rejected';
  return status;
}

async function recordParcelHistory(
  db,
  { parcelId, action, fromStatus = null, toStatus = null, deliveryMethod = null, details = '', user }
) {
  await db.query(
    `INSERT INTO parcel_history
       (parcel_id, action, from_status, to_status, delivery_method, details, changed_by, changed_by_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      parcelId,
      action,
      fromStatus,
      toStatus,
      deliveryMethod,
      details,
      user?.id || null,
      user?.name || user?.username || 'Staff',
    ]
  );
}

async function syncLegacyBirthdayParcels(db) {
  try {
    await db.query(`
      ALTER TABLE parcels ADD COLUMN IF NOT EXISTS is_parcel_seva BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE parcels ADD COLUMN IF NOT EXISTS parcel_seva_at TIMESTAMPTZ;
    `);
    // 1. Sync any devotees marked packed/in_transit/delivered in devotee_birthday_wishes that are missing from parcels
    await db.query(`
      INSERT INTO parcels (
        devotee_id, devotee_code, full_name, contact_no, town_city, full_address,
        parcel_year, gift_status, workflow_status, occasion, delivery_date, is_archived, updated_at
      )
      SELECT
        d.id,
        COALESCE(d.devotee_id, ''),
        COALESCE(d.full_name, ''),
        COALESCE(d.contact_no::text, ''),
        COALESCE(d.town_city, ''),
        COALESCE(d.full_address, ''),
        w.wish_year,
        w.gift_status,
        CASE w.gift_status
          WHEN 'delivered' THEN 'Delivered'
          WHEN 'in_transit' THEN 'In Transit'
          ELSE 'Ready for Dispatch'
        END,
        'Birthday',
        CASE WHEN w.gift_status = 'delivered' THEN w.wished_at::date ELSE NULL END,
        FALSE,
        w.wished_at
      FROM devotee_birthday_wishes w
      JOIN devotee_data d ON d.id::text = w.devotee_id AND d.deleted_at IS NULL
      WHERE w.gift_status IN ('packed', 'in_transit', 'delivered')
        AND NOT EXISTS (
          SELECT 1 FROM devotee_removals rem
          WHERE rem.devotee_id = d.id AND rem.category = 'parcel'
        )
        AND NOT EXISTS (
          SELECT 1 FROM parcels p
          WHERE p.devotee_id = d.id AND p.parcel_year = w.wish_year AND p.is_archived = FALSE
        )
    `);

    // 2. Ensure any parcel with active gift_status is synced to workflow_status and is_archived = FALSE
    await db.query(`
      UPDATE parcels
         SET workflow_status = CASE
               WHEN gift_status = 'delivered' THEN 'Delivered'
               WHEN gift_status = 'in_transit' AND workflow_status IN ('Registered', 'Ready for Dispatch') THEN 'In Transit'
               WHEN gift_status = 'packed' AND workflow_status = 'Registered' THEN 'Ready for Dispatch'
               ELSE workflow_status
             END,
             delivery_date = CASE
               WHEN gift_status = 'delivered' AND delivery_date IS NULL THEN updated_at::date
               ELSE delivery_date
             END,
             parcel_code = COALESCE(parcel_code, 'PCL-' || parcel_year || '-' || LPAD(id::text, 4, '0')),
             is_archived = FALSE
       WHERE gift_status IN ('packed', 'in_transit', 'delivered')
         AND (
           is_archived = TRUE
           OR parcel_code IS NULL
           OR (gift_status = 'delivered' AND (workflow_status <> 'Delivered' OR delivery_date IS NULL))
         )
    `);
  } catch (err) {
    console.error('syncLegacyBirthdayParcels warning:', err?.message);
  }
}

function createParcelRoutes(db, { requireAuth, requirePermission }) {
  const router = express.Router();
  router.use(requireAuth);

  let schemaReadyPromise = null;
  router.use(async (_req, _res, next) => {
    try {
      if (!schemaReadyPromise) {
        schemaReadyPromise = Promise.all([
          ensureParcelManagementSchema(db),
          ensureDevoteeRelationshipSchema(db),
        ]).catch((err) => {
          schemaReadyPromise = null;
          console.error('Parcel schema lazy check warning:', err?.message);
        });
      }
      await schemaReadyPromise;
      next();
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/dashboard',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (_req, res, next) => {
      try {
        await syncLegacyBirthdayParcels(db);
        const [summaryRes, byStatusRes, recentHistoryRes] = await Promise.all([
          db.query(`
            SELECT
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE delivery_method = 'delhivery')::int AS delhivery_total,
              COUNT(*) FILTER (WHERE delivery_method = 'self_delivery')::int AS self_total,
              COUNT(*) FILTER (WHERE parcel_category = 'Regular Devotee Parcel')::int AS regular_total,
              COUNT(*) FILTER (WHERE parcel_category = 'Special Mahaprasad Gift Box')::int AS gift_box_total,
              COUNT(*) FILTER (WHERE parcel_category = 'Birthday Parcel')::int AS birthday_total,
              COUNT(*) FILTER (WHERE parcel_category = 'Birthday Parcel' AND workflow_status = 'Delivered')::int AS birthday_delivered,
              COUNT(*) FILTER (WHERE parcel_category = 'Anniversary Parcel')::int AS anniversary_total,
              COUNT(*) FILTER (WHERE parcel_category = 'Anniversary Parcel' AND workflow_status = 'Delivered')::int AS anniversary_delivered,
              COUNT(*) FILTER (WHERE workflow_status = 'Delivered')::int AS delivered_total,
              COUNT(*) FILTER (WHERE workflow_status IN ('In Transit', 'Out for Delivery', 'Handed Over', 'Dispatched'))::int AS in_transit_total,
              COUNT(*) FILTER (WHERE workflow_status IN ('Registered', 'Ready for Dispatch', 'Ready for Delivery', 'Volunteer Assigned', 'Rescheduled'))::int AS pending_total,
              COUNT(*) FILTER (WHERE workflow_status IN ('Failed', 'Returned'))::int AS failed_total
            FROM parcels
            WHERE COALESCE(is_archived, FALSE) = FALSE AND gift_status <> 'none'
          `),
          db.query(`
            SELECT delivery_method, workflow_status, COUNT(*)::int AS count
            FROM parcels
            WHERE COALESCE(is_archived, FALSE) = FALSE AND gift_status <> 'none'
            GROUP BY delivery_method, workflow_status
            ORDER BY count DESC
          `),
          db.query(`
            SELECT ph.id, ph.parcel_id, ph.action, ph.to_status, ph.details, ph.changed_by_name, ph.created_at,
                   p.parcel_code, p.full_name
            FROM parcel_history ph
            JOIN parcels p ON p.id = ph.parcel_id
            ORDER BY ph.created_at DESC
            LIMIT 12
          `),
        ]);

        let recentHistory = recentHistoryRes.rows;
        if (recentHistory.length === 0) {
          const fallbackRes = await db
            .query(`
              SELECT p.id, p.id AS parcel_id, 'PARCEL_STATUS' AS action,
                     p.workflow_status AS to_status,
                     (CASE WHEN p.delivery_method = 'delhivery' THEN 'Delhivery Courier' ELSE 'Self Delivery' END) AS details,
                     COALESCE(p.updated_by_name, 'System') AS changed_by_name,
                     p.updated_at AS created_at,
                     p.parcel_code, p.full_name
              FROM parcels p
              WHERE COALESCE(p.is_archived, FALSE) = FALSE AND p.gift_status <> 'none'
              ORDER BY p.updated_at DESC
              LIMIT 12
            `)
            .catch(() => ({ rows: [] }));
          recentHistory = fallbackRes.rows;
        }

        res.json({
          summary: summaryRes.rows[0] || {},
          byStatus: byStatusRes.rows,
          recentHistory,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/volunteers',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (_req, res, next) => {
      try {
        const result = await db.query(
          `SELECT id, name, username, role
           FROM users
           WHERE is_active = TRUE
           ORDER BY name ASC`
        );
        res.json({ volunteers: result.rows });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/trips',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (_req, res, next) => {
      try {
        const result = await db.query(`
          SELECT t.*,
                 COUNT(p.id)::int AS stop_count,
                 COUNT(p.id) FILTER (WHERE p.workflow_status = 'Delivered')::int AS delivered_count
          FROM parcel_trips t
          LEFT JOIN parcels p ON p.trip_id = t.id AND p.is_archived = FALSE
          GROUP BY t.id
          ORDER BY t.trip_date DESC, t.id DESC
        `);
        res.json({ trips: result.rows });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/duplicates',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (_req, res, next) => {
      try {
        const result = await db.query(`
          WITH enriched AS (
            SELECT p.*,
                   lower(regexp_replace(COALESCE(d.full_name, ''), '[^a-z0-9 ]', '', 'g')) AS name_key,
                   regexp_replace(COALESCE(d.contact_no::text, ''), '\\D', '', 'g') AS phone_key
              FROM parcels p
              JOIN devotee_data d ON d.id = p.devotee_id
             WHERE p.is_archived = FALSE
          )
          SELECT name_key,
                 phone_key,
                 parcel_year,
                 COUNT(*)::int AS parcel_count,
                 COUNT(DISTINCT devotee_id)::int AS devotee_count,
                 jsonb_agg(
                   jsonb_build_object(
                     'id', id,
                     'parcel_code', parcel_code,
                     'full_name', full_name,
                     'devotee_id', devotee_id,
                     'workflow_status', workflow_status,
                     'delivery_method', delivery_method,
                     'parcel_category', parcel_category,
                     'occasion', occasion,
                     'created_at', created_at
                   ) ORDER BY id
                 ) AS parcels
            FROM enriched
           WHERE name_key <> '' OR phone_key <> ''
           GROUP BY name_key, phone_key, parcel_year
          HAVING COUNT(*) > 1
           ORDER BY parcel_count DESC, name_key ASC
           LIMIT 100
        `);
        const groups = result.rows.map((r) => ({
          ...r,
          reason: r.devotee_count > 1
            ? 'Same name/phone across multiple devotee records'
            : 'Multiple active parcels for the same devotee',
        }));
        res.json({ groups });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/trips',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (req, res, next) => {
      try {
        const {
          trip_name,
          trip_date,
          volunteer_id,
          parcel_ids = [],
          total_distance_km = null,
          notes = '',
        } = req.body || {};

        if (!String(trip_name || '').trim()) {
          return res.status(400).json({ error: 'Trip name is required' });
        }
        const ids = Array.isArray(parcel_ids)
          ? parcel_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0)
          : [];
        if (ids.length === 0) {
          return res.status(400).json({ error: 'Select at least one parcel for this trip' });
        }

        let volunteerName = null;
        if (volunteer_id) {
          const vRes = await db.query('SELECT id, name FROM users WHERE id = $1', [
            Number(volunteer_id),
          ]);
          volunteerName = vRes.rows[0]?.name || null;
        }

        const dateStr = trip_date || getLocalToday().toISOString().slice(0, 10);
        const tripRes = await db.query(
          `INSERT INTO parcel_trips
             (trip_name, trip_date, volunteer_id, volunteer_name, total_stops, total_distance_km, notes, created_by, created_by_name)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING *`,
          [
            String(trip_name).trim(),
            dateStr,
            volunteer_id ? Number(volunteer_id) : null,
            volunteerName,
            ids.length,
            total_distance_km !== null ? Number(total_distance_km) : null,
            String(notes || '').trim() || null,
            req.user.id,
            req.user.name || req.user.username,
          ]
        );
        const trip = tripRes.rows[0];
        const tripCode = `TRP-${dateStr.replace(/-/g, '')}-${String(trip.id).padStart(3, '0')}`;
        await db.query('UPDATE parcel_trips SET trip_code = $1 WHERE id = $2', [
          tripCode,
          trip.id,
        ]);
        trip.trip_code = tripCode;

        for (let i = 0; i < ids.length; i += 1) {
          const parcelId = ids[i];
          await db.query(
            `UPDATE parcels
                SET trip_id = $1,
                    route_order = $2,
                    delivery_method = 'self_delivery',
                    assigned_volunteer_id = COALESCE($3, assigned_volunteer_id),
                    assigned_volunteer_name = COALESCE($4, assigned_volunteer_name),
                    delivery_date = COALESCE($5, delivery_date),
                    updated_by = $6,
                    updated_by_name = $7,
                    updated_at = NOW()
              WHERE id = $8`,
            [
              trip.id,
              i + 1,
              volunteer_id ? Number(volunteer_id) : null,
              volunteerName,
              dateStr,
              req.user.id,
              req.user.name || req.user.username,
              parcelId,
            ]
          );
          await recordParcelHistory(db, {
            parcelId,
            action: 'TRIP_ASSIGNED',
            deliveryMethod: 'self_delivery',
            details: `Assigned to trip ${tripCode} (Stop #${i + 1})${volunteerName ? ` · Volunteer: ${volunteerName}` : ''}`,
            user: req.user,
          });
        }

        await logAudit(
          db,
          req.user,
          'PARCEL_TRIP_CREATE',
          'parcel_trips',
          trip.id,
          `Created trip ${tripCode} (${trip.trip_name}) with ${ids.length} stop(s)`
        );
        invalidateDevoteeCache();
        res.status(201).json({ trip });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/trips/:id',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (req, res, next) => {
      try {
        const tripId = Number(req.params.id);
        const { status, notes } = req.body || {};
        if (!['Planned', 'In Progress', 'Completed'].includes(status)) {
          return res.status(400).json({ error: 'Invalid trip status' });
        }
        const upd = await db.query(
          `UPDATE parcel_trips
              SET status = $1,
                  notes = COALESCE($2, notes),
                  updated_at = NOW()
            WHERE id = $3
            RETURNING *`,
          [status, notes !== undefined ? String(notes).trim() : null, tripId]
        );
        if (upd.rows.length === 0) {
          return res.status(404).json({ error: 'Trip not found' });
        }
        const trip = upd.rows[0];

        // When starting a trip, mark its pending parcels as Out for Delivery
        if (status === 'In Progress') {
          const pendingStops = await db.query(
            `SELECT id, workflow_status
               FROM parcels
              WHERE trip_id = $1
                AND is_archived = FALSE
                AND workflow_status IN ('Registered', 'Ready for Delivery', 'Ready for Dispatch', 'Volunteer Assigned', 'Pending')`,
            [tripId]
          );
          if (pendingStops.rows.length > 0) {
            await db.query(
              `UPDATE parcels
                  SET workflow_status = 'Out for Delivery',
                      gift_status = 'in_transit',
                      updated_by = $1,
                      updated_by_name = $2,
                      updated_at = NOW()
                WHERE id = ANY($3::int[])`,
              [
                req.user.id,
                req.user.name || req.user.username,
                pendingStops.rows.map((r) => r.id),
              ]
            );
            for (const stop of pendingStops.rows) {
              await recordParcelHistory(db, {
                parcelId: stop.id,
                action: 'TRIP_STARTED',
                fromStatus: stop.workflow_status,
                toStatus: 'Out for Delivery',
                deliveryMethod: 'self_delivery',
                details: `Trip ${trip.trip_code || trip.id} started`,
                user: req.user,
              });
            }
          }
        }

        await logAudit(
          db,
          req.user,
          'PARCEL_TRIP_STATUS',
          'parcel_trips',
          trip.id,
          `Trip ${trip.trip_code || trip.id} marked ${status}`
        );
        invalidateDevoteeCache();
        res.json({ trip });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (req, res, next) => {
      try {
        await ensureLocationSchemaOnce(db).catch((err) =>
          console.error('Location schema warning:', err?.message)
        );
        await syncLegacyBirthdayParcels(db);
        const {
          delivery_method = 'all',
          category = 'all',
          status = 'all',
          volunteer_id = 'all',
          trip_id = 'all',
          search = '',
        } = req.query;

        const result = await db.query(`
          SELECT p.*,
                 d.initiated_name,
                 d.is_verified AS is_verified,
                 d.verified_by_name AS verified_by_name,
                 d.verified_at AS verified_at,
                 d.whatsapp_no,
                 d.upload_your_passport_size_photo AS photo_raw,
                 d.dob AS dob_raw,
                 d.anniversary_date AS anniversary_raw,
                 dl.latitude,
                 dl.longitude,
                 pt.trip_code,
                 pt.trip_name,
                 COALESCE(
                   (SELECT MAX(ph.created_at) FROM parcel_history ph
                     WHERE ph.parcel_id = p.id
                       AND (ph.to_status IN ('Volunteer Assigned', 'Out for Delivery', 'Dispatched', 'Handed Over')
                            OR ph.action ILIKE '%ASSIGN%')),
                   p.dispatch_date::timestamptz,
                   CASE WHEN p.assigned_volunteer_id IS NOT NULL THEN p.updated_at ELSE NULL END
                 ) AS assigned_at,
                 CASE
                   WHEN p.workflow_status = 'Delivered' OR p.gift_status = 'delivered' THEN
                     COALESCE(
                       (SELECT MAX(ph.created_at) FROM parcel_history ph
                         WHERE ph.parcel_id = p.id AND ph.to_status = 'Delivered'),
                       p.delivery_date::timestamptz,
                       p.updated_at
                     )
                   ELSE NULL
                 END AS delivered_at,
                 COALESCE(
                   p.dispatch_date::timestamptz,
                   (SELECT MAX(ph.created_at) FROM parcel_history ph
                     WHERE ph.parcel_id = p.id
                       AND ph.to_status IN ('Dispatched', 'Handed Over', 'In Transit', 'Out for Delivery'))
                 ) AS dispatched_at,
                 COALESCE(
                   (SELECT MAX(l.called_at) FROM parcel_call_logs l
                     WHERE l.parcel_id = p.id AND l.call_type = 'Pre-Calling'),
                   (SELECT e.completed_at FROM parcel_calling_entries e
                     WHERE e.parcel_id = p.id AND e.calling_type = 'Pre-Calling' AND e.is_completed = TRUE
                     ORDER BY e.id DESC LIMIT 1)
                 ) AS pre_call_at,
                 COALESCE(
                   (SELECT MAX(l.called_at) FROM parcel_call_logs l
                     WHERE l.parcel_id = p.id AND l.call_type = 'Post-Calling'),
                   (SELECT e.completed_at FROM parcel_calling_entries e
                     WHERE e.parcel_id = p.id AND e.calling_type = 'Post-Calling' AND e.is_completed = TRUE
                     ORDER BY e.id DESC LIMIT 1)
                 ) AS post_call_at,
                 (SELECT e.status FROM parcel_calling_entries e
                   WHERE e.parcel_id = p.id AND e.calling_type = 'Pre-Calling'
                   ORDER BY e.id DESC LIMIT 1) AS pre_call_status,
                 (SELECT e.is_completed FROM parcel_calling_entries e
                   WHERE e.parcel_id = p.id AND e.calling_type = 'Pre-Calling'
                   ORDER BY e.id DESC LIMIT 1) AS pre_call_completed,
                 (SELECT l.outcome FROM parcel_call_logs l
                   WHERE l.parcel_id = p.id AND l.call_type = 'Pre-Calling'
                   ORDER BY l.called_at DESC NULLS LAST, l.id DESC LIMIT 1) AS pre_call_outcome
          FROM parcels p
          LEFT JOIN devotee_data d ON d.id = p.devotee_id
          LEFT JOIN devotee_locations dl ON dl.devotee_id = p.devotee_id AND dl.failed = FALSE
          LEFT JOIN parcel_trips pt ON pt.id = p.trip_id
          WHERE COALESCE(p.is_archived, FALSE) = FALSE
            AND p.gift_status <> 'none'
            AND (d.id IS NULL OR d.deleted_at IS NULL)
          ORDER BY p.id DESC
        `);

        let list = result.rows.map((r) => {
          const lat = r.latitude !== null && r.latitude !== undefined ? Number(r.latitude) : null;
          const lng = r.longitude !== null && r.longitude !== undefined ? Number(r.longitude) : null;
          const computedDist =
            r.distance_km !== null && r.distance_km !== undefined
              ? Number(r.distance_km)
              : Number.isFinite(lat) && Number.isFinite(lng)
              ? Number(haversineKm(TEMPLE_COORDS.lat, TEMPLE_COORDS.lng, lat, lng).toFixed(1))
              : null;
          return {
            ...r,
            latitude: Number.isFinite(lat) ? lat : null,
            longitude: Number.isFinite(lng) ? lng : null,
            distance_km: computedDist,
            suggested_method:
              r.suggested_method ||
              suggestDeliveryMethod(computedDist, r.town_city, r.full_address),
            whatsapp_no: r.whatsapp_no ? String(r.whatsapp_no) : '',
            photo_url: normalizePhotoUrl(r.photo_raw),
            dob_iso: parcelDateIso(r.dob_raw),
            anniversary_iso: parcelDateIso(r.anniversary_raw),
            pin_code: r.pin_code || r.devotee_pin_code || '',
            area: r.area || r.devotee_area || '',
            sub_area: r.sub_area || r.devotee_sub_area || '',
            pre_call_status: r.pre_call_status || '',
            pre_call_completed: Boolean(r.pre_call_completed),
            pre_call_outcome: r.pre_call_outcome || '',
          };
        });

        if (delivery_method !== 'all') {
          list = list.filter((p) => p.delivery_method === delivery_method);
        }
        if (category !== 'all') {
          list = list.filter((p) => p.parcel_category === category);
        }
        if (status !== 'all') {
          list = list.filter((p) => p.workflow_status === status);
        }
        if (volunteer_id !== 'all') {
          list = list.filter((p) => String(p.assigned_volunteer_id || '') === String(volunteer_id));
        }
        if (trip_id !== 'all') {
          list = list.filter((p) => String(p.trip_id || '') === String(trip_id));
        }
        if (String(search).trim()) {
          const q = String(search).trim().toLowerCase();
          list = list.filter(
            (p) =>
              (p.parcel_code && p.parcel_code.toLowerCase().includes(q)) ||
              (p.devotee_code && p.devotee_code.toLowerCase().includes(q)) ||
              (p.full_name && p.full_name.toLowerCase().includes(q)) ||
              (p.initiated_name && p.initiated_name.toLowerCase().includes(q)) ||
              (p.contact_no && p.contact_no.toLowerCase().includes(q)) ||
              (p.town_city && p.town_city.toLowerCase().includes(q)) ||
              (p.awb_number && p.awb_number.toLowerCase().includes(q)) ||
              (p.assigned_volunteer_name && p.assigned_volunteer_name.toLowerCase().includes(q))
          );
        }

        res.json({ parcels: list });
      } catch (err) {
        next(err);
      }
    }
  );

  // Area / Sub-Area / PIN hierarchy used by the Local Delivery filters.
  // The same area may hold many PIN codes and one PIN code may serve many
  // areas, so rows are returned as (area, sub_area, pin_code) triples.
  router.get(
    '/local-locations',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (_req, res, next) => {
      try {
        await ensureLocationSchemaOnce(db).catch((err) =>
          console.error('Location schema warning:', err?.message)
        );
        const result = await db.query(`
          SELECT DISTINCT area, sub_area, pin_code
            FROM (
              SELECT TRIM(area) AS area,
                     COALESCE(TRIM(sub_area), '') AS sub_area,
                     TRIM(pin_code) AS pin_code
                FROM area_pin_codes
               WHERE TRIM(COALESCE(area, '')) <> ''
                 AND TRIM(COALESCE(pin_code, '')) <> ''
              UNION
              SELECT TRIM(area) AS area,
                     COALESCE(TRIM(sub_area), '') AS sub_area,
                     TRIM(pin_code) AS pin_code
                FROM parcels
               WHERE COALESCE(is_archived, FALSE) = FALSE
                 AND TRIM(COALESCE(area, '')) <> ''
                 AND TRIM(COALESCE(pin_code, '')) <> ''
              UNION
              SELECT TRIM(area) AS area,
                     COALESCE(TRIM(sub_area), '') AS sub_area,
                     TRIM(pin_code) AS pin_code
                FROM devotee_data
               WHERE deleted_at IS NULL
                 AND TRIM(COALESCE(area, '')) <> ''
                 AND TRIM(COALESCE(pin_code, '')) <> ''
            ) t
           WHERE area IS NOT NULL AND TRIM(area) <> ''
           ORDER BY area ASC, sub_area ASC, pin_code ASC
        `);
        res.json({ locations: result.rows });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/check-duplicate',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (req, res, next) => {
      try {
        const devoteeId = Number(req.body?.devotee_id);
        const category = String(req.body?.parcel_category || PARCEL_CATEGORIES[0]);
        const occasion = String(req.body?.occasion || '').trim();
        if (!Number.isInteger(devoteeId) || devoteeId <= 0) {
          return res.status(400).json({ error: 'Valid devotee is required' });
        }

        const [devRes, dupRes] = await Promise.all([
          db.query(
            `SELECT d.id, d.devotee_id, d.full_name, d.town_city, d.full_address,
                    dl.latitude, dl.longitude
             FROM devotee_data d
             LEFT JOIN devotee_locations dl ON dl.devotee_id = d.id AND dl.failed = FALSE
             WHERE d.id = $1 AND d.deleted_at IS NULL`,
            [devoteeId]
          ),
          db.query(
            `SELECT id, parcel_code, delivery_method, workflow_status, parcel_category, occasion, created_at
             FROM parcels
             WHERE devotee_id = $1
               AND is_archived = FALSE
               AND gift_status <> 'none'
               AND workflow_status NOT IN ('Delivered', 'Returned', 'Failed')
               AND parcel_category = $2
               AND COALESCE(occasion, '') = $3
             LIMIT 1`,
            [devoteeId, category, occasion]
          ),
        ]);

        const dev = devRes.rows[0];
        if (!dev) {
          return res.status(404).json({ error: 'Devotee not found' });
        }

        const lat = dev.latitude !== null && dev.latitude !== undefined ? Number(dev.latitude) : null;
        const lng = dev.longitude !== null && dev.longitude !== undefined ? Number(dev.longitude) : null;
        const distanceKm =
          Number.isFinite(lat) && Number.isFinite(lng)
            ? Number(haversineKm(TEMPLE_COORDS.lat, TEMPLE_COORDS.lng, lat, lng).toFixed(1))
            : null;
        const suggestedMethod = suggestDeliveryMethod(
          distanceKm,
          dev.town_city,
          dev.full_address
        );

        res.json({
          duplicate: dupRes.rows[0] || null,
          distance_km: distanceKm,
          suggested_method: suggestedMethod,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (req, res, next) => {
      try {
        await ensureLocationSchemaOnce(db).catch((err) =>
          console.error('Location schema warning:', err?.message)
        );
        const body = req.body || {};
        const devoteeId = Number(body.devotee_id);
        const deliveryMethod = DELIVERY_METHODS.includes(body.delivery_method)
          ? body.delivery_method
          : null;
        const parcelCategory = PARCEL_CATEGORIES.includes(body.parcel_category)
          ? body.parcel_category
          : PARCEL_CATEGORIES[0];
        const occasion = String(body.occasion || '').trim();

        if (!Number.isInteger(devoteeId) || devoteeId <= 0) {
          return res.status(400).json({ error: 'Please select a valid devotee' });
        }
        if (!deliveryMethod) {
          return res.status(400).json({ error: 'Please select a delivery method (Delhivery or Self Delivery)' });
        }

        const devRes = await db.query(
          `SELECT d.*, dl.latitude, dl.longitude
           FROM devotee_data d
           LEFT JOIN devotee_locations dl ON dl.devotee_id = d.id AND dl.failed = FALSE
           WHERE d.id = $1 AND d.deleted_at IS NULL`,
          [devoteeId]
        );
        const dev = devRes.rows[0];
        if (!dev) {
          return res.status(404).json({ error: 'Devotee not found' });
        }

        const removalCategory =
          parcelCategory === 'Birthday Parcel'
            ? 'birthday'
            : parcelCategory === 'Anniversary Parcel'
            ? 'anniversary'
            : null;
        if (removalCategory) {
          const removedRes = await db.query(
            `SELECT status FROM devotee_removals
              WHERE devotee_id = $1 AND category = $2`,
            [devoteeId, removalCategory]
          );
          if (removedRes.rows.length > 0) {
            return res.status(409).json({
              error: `${dev.full_name} has been removed from the ${removalCategory} list (${removedRes.rows[0].status || 'Removed'}). Restore the member before scheduling a new ${removalCategory} parcel.`,
            });
          }
        }
        if (parcelCategory === 'Anniversary Parcel') {
          const spouseRes = await db.query(
            `SELECT c.primary_name, p.full_name
               FROM devotee_couples c
               JOIN devotee_data p ON p.id = c.primary_devotee_id AND p.deleted_at IS NULL
              WHERE c.status = 'Active' AND c.spouse_devotee_id = $1
              LIMIT 1`,
            [devoteeId]
          );
          if (spouseRes.rows.length > 0) {
            return res.status(409).json({
              error: `${dev.full_name} is linked as the spouse of ${spouseRes.rows[0].full_name || spouseRes.rows[0].primary_name}. One shared anniversary parcel must be created for ${
                spouseRes.rows[0].full_name || spouseRes.rows[0].primary_name
              } instead.`,
            });
          }
        }

        const dupRes = await db.query(
          `SELECT id, parcel_code, workflow_status
           FROM parcels
           WHERE devotee_id = $1
             AND is_archived = FALSE
             AND gift_status <> 'none'
             AND workflow_status NOT IN ('Delivered', 'Returned', 'Failed')
             AND parcel_category = $2
             AND COALESCE(occasion, '') = $3
           LIMIT 1`,
          [devoteeId, parcelCategory, occasion]
        );
        if (dupRes.rows.length > 0) {
          const dup = dupRes.rows[0];
          return res.status(409).json({
            error: `Duplicate active parcel prevented: ${dup.parcel_code} (${dup.workflow_status}) already exists for ${dev.full_name} (${parcelCategory}${occasion ? ` - ${occasion}` : ''}).`,
          });
        }

        const year = getLocalToday().getFullYear();

        if (
          (parcelCategory === 'Birthday Parcel' || parcelCategory === 'Anniversary Parcel') &&
          hasSameMonthCelebration(dev)
        ) {
          const otherCategory =
            parcelCategory === 'Birthday Parcel' ? 'Anniversary Parcel' : 'Birthday Parcel';
          const otherRes = await db.query(
            `SELECT parcel_code, workflow_status
               FROM parcels
              WHERE devotee_id = $1
                AND parcel_year = $2
                AND parcel_category = $3
                AND is_archived = FALSE
                AND gift_status <> 'none'
              LIMIT 1`,
            [devoteeId, year, otherCategory]
          );
          if (otherRes.rows.length > 0) {
            const other = otherRes.rows[0];
            return res.status(409).json({
              error: `Locked: ${dev.full_name} has Birthday & Anniversary in the same month and already has ${other.parcel_code || otherCategory} (${other.workflow_status}) for ${year}. Only 1 parcel is allowed.`,
            });
          }
        }

        const lat = dev.latitude !== null && dev.latitude !== undefined ? Number(dev.latitude) : null;
        const lng = dev.longitude !== null && dev.longitude !== undefined ? Number(dev.longitude) : null;
        const distanceKm =
          Number.isFinite(lat) && Number.isFinite(lng)
            ? Number(haversineKm(TEMPLE_COORDS.lat, TEMPLE_COORDS.lng, lat, lng).toFixed(1))
            : null;
        const suggestedMethod = suggestDeliveryMethod(
          distanceKm,
          dev.town_city,
          dev.full_address
        );

        let volunteerName = null;
        const volunteerId = body.assigned_volunteer_id ? Number(body.assigned_volunteer_id) : null;
        if (volunteerId) {
          const vRes = await db.query('SELECT name FROM users WHERE id = $1', [volunteerId]);
          volunteerName = vRes.rows[0]?.name || null;
        }

        // Never auto-dispatch: every newly registered parcel starts at "Registered".
        const initialStatus = 'Registered';
        const ins = await db.query(
          `INSERT INTO parcels (
             devotee_id, devotee_code, full_name, contact_no, town_city, full_address,
             parcel_year, gift_status, delivery_method, parcel_category, workflow_status,
             occasion, distance_km, suggested_method,
             awb_number, courier_partner, tracking_url, dispatch_date,
             assigned_volunteer_id, assigned_volunteer_name, delivery_date, remarks,
             created_by, created_by_name, updated_by, updated_by_name, updated_at,
             area, sub_area, pin_code
           )
           VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, 'packed', $8, $9, $10,
             $11, $12, $13,
             $14, $15, $16, $17,
             $18, $19, $20, $21,
             $22, $23, $22, $23, NOW(),
             $24, $25, $26
           )
           RETURNING *`,
          [
            dev.id,
            dev.devotee_id || '',
            dev.full_name || '',
            dev.contact_no ? String(dev.contact_no) : '',
            dev.town_city || '',
            dev.full_address || '',
            year,
            deliveryMethod,
            parcelCategory,
            initialStatus,
            occasion || null,
            distanceKm,
            suggestedMethod,
            String(body.awb_number || '').trim() || null,
            String(body.courier_partner || 'Delhivery').trim(),
            String(body.tracking_url || '').trim() || null,
            body.dispatch_date || null,
            volunteerId,
            volunteerName,
            body.delivery_date || null,
            String(body.remarks || '').trim() || null,
            req.user.id,
            req.user.name || req.user.username,
            cleanLocationValue(body.area) || cleanLocationValue(dev.area),
            cleanLocationValue(body.sub_area) || cleanLocationValue(dev.sub_area),
            cleanLocationValue(body.pin_code) || cleanLocationValue(dev.pin_code),
          ]
        );

        const parcel = ins.rows[0];
        await rememberAreaPin(db, parcel.area, parcel.sub_area, parcel.pin_code);
        const parcelCode = `PCL-${year}-${String(parcel.id).padStart(4, '0')}`;
        await db.query('UPDATE parcels SET parcel_code = $1 WHERE id = $2', [
          parcelCode,
          parcel.id,
        ]);
        parcel.parcel_code = parcelCode;

        if (deliveryMethod !== 'self_delivery') {
          try {
            await ensureCallingSchema(db);
            await db.query(
              `INSERT INTO parcel_calling_entries
                 (parcel_id, source_module, source_record_id, calling_type, created_by, status, is_completed, source)
               VALUES ($1, 'Parcels', $1, 'Pre-Calling', $2, 'Not Called', FALSE, 'Auto')
               ON CONFLICT (parcel_id, calling_type) DO NOTHING`,
              [parcel.id, req.user.id]
            );
          } catch (err) {
            console.error('Auto pre-calling warning:', err?.message);
          }
        }

        await recordParcelHistory(db, {
          parcelId: parcel.id,
          action: 'PARCEL_REGISTERED',
          toStatus: initialStatus,
          deliveryMethod,
          details: `${parcelCategory}${occasion ? ` (${occasion})` : ''} · Method: ${
            deliveryMethod === 'delhivery' ? 'Delhivery Courier' : 'Self Delivery'
          }${suggestedMethod !== deliveryMethod ? ` (Overrode suggestion: ${suggestedMethod})` : ''}`,
          user: req.user,
        });

        await logAudit(
          db,
          req.user,
          'PARCEL_REGISTER',
          'parcels',
          parcel.id,
          `Registered ${parcelCode} for ${dev.full_name} via ${deliveryMethod}`
        );

        invalidateDevoteeCache();
        res.status(201).json({ parcel });
      } catch (err) {
        if (err.code === '23505') {
          return res.status(409).json({
            error: 'An active parcel already exists for this devotee, category, and occasion.',
          });
        }
        next(err);
      }
    }
  );

  router.post(
    '/bulk-create',
    requirePermission('parcels_manage', 'parcels', 'devotees_edit'),
    async (req, res, next) => {
      try {
        const body = req.body || {};
        const rawIds = Array.isArray(body.devotee_ids) ? body.devotee_ids : [];
        const ids = [
          ...new Set(
            rawIds
              .map((value) => Number(value))
              .filter((value) => Number.isInteger(value) && value > 0)
          ),
        ];
        if (ids.length === 0) {
          return res.status(400).json({ error: 'Select at least one devotee' });
        }
        if (ids.length > 200) {
          return res.status(400).json({ error: 'Please select 200 devotees or fewer per batch' });
        }

        const parcelCategory = PARCEL_CATEGORIES.includes(body.parcel_category)
          ? body.parcel_category
          : PARCEL_CATEGORIES[0];
        const occasion = String(body.occasion || '').trim().slice(0, 80) || null;
        const methodChoice = ['auto', ...DELIVERY_METHODS].includes(body.delivery_method)
          ? body.delivery_method
          : 'auto';
        const deliveryDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.delivery_date || ''))
          ? body.delivery_date
          : null;
        const remarks = String(body.remarks || '').trim().slice(0, 500) || null;
        const year = getLocalToday().getFullYear();

        const otherCategory =
          parcelCategory === 'Birthday Parcel'
            ? 'Anniversary Parcel'
            : parcelCategory === 'Anniversary Parcel'
            ? 'Birthday Parcel'
            : null;
        const removalCategory =
          parcelCategory === 'Birthday Parcel'
            ? 'birthday'
            : parcelCategory === 'Anniversary Parcel'
            ? 'anniversary'
            : null;

        const [devRes, existingRes, otherExistingRes, removalRes, coupleRes] =
          await Promise.all([
          db.query(
            `SELECT d.id, d.devotee_id, d.full_name, d.contact_no, d.town_city, d.full_address,
                    d.dob, d.anniversary_date,
                    dl.latitude, dl.longitude
               FROM devotee_data d
               LEFT JOIN devotee_locations dl ON dl.devotee_id = d.id AND dl.failed = FALSE
              WHERE d.id = ANY($1::int[]) AND d.deleted_at IS NULL`,
            [ids]
          ),
          db.query(
            `SELECT devotee_id, parcel_code, workflow_status
               FROM parcels
              WHERE devotee_id = ANY($1::int[])
                AND parcel_year = $2
                AND parcel_category = $3
                AND COALESCE(occasion, '') = $4
                AND is_archived = FALSE
                AND gift_status <> 'none'
                AND workflow_status NOT IN ('Delivered', 'Returned', 'Failed')`,
            [ids, year, parcelCategory, occasion || '']
          ),
          otherCategory
            ? db.query(
                `SELECT devotee_id, parcel_code, workflow_status
                   FROM parcels
                  WHERE devotee_id = ANY($1::int[])
                    AND parcel_year = $2
                    AND parcel_category = $3
                    AND is_archived = FALSE
                    AND gift_status <> 'none'`,
                [ids, year, otherCategory]
              )
            : Promise.resolve({ rows: [] }),
          removalCategory
            ? db.query(
                `SELECT devotee_id FROM devotee_removals
                  WHERE devotee_id = ANY($1::int[]) AND category = $2`,
                [ids, removalCategory]
              )
            : Promise.resolve({ rows: [] }),
          removalCategory === 'anniversary'
            ? db.query(
                `SELECT c.spouse_devotee_id, c.primary_name
                   FROM devotee_couples c
                  WHERE c.status = 'Active' AND c.spouse_devotee_id = ANY($1::int[])`,
                [ids]
              )
            : Promise.resolve({ rows: [] }),
          ]);

        const devotees = devRes.rows;
        const foundIds = new Set(devotees.map((row) => row.id));
        const existing = new Map(existingRes.rows.map((row) => [row.devotee_id, row]));
        const otherExisting = new Map(otherExistingRes.rows.map((row) => [row.devotee_id, row]));
        const removedIds = new Set(removalRes.rows.map((row) => Number(row.devotee_id)));
        const spouseToPrimary = new Map(
          coupleRes.rows.map((row) => [
            Number(row.spouse_devotee_id),
            row.primary_name || 'their spouse',
          ])
        );
        const created = [];
        const skipped = [];
        const failed = [];

        for (const id of ids) {
          if (!foundIds.has(id)) {
            failed.push({ devotee_id: id, name: null, reason: 'Devotee not found or removed' });
          }
        }

        for (const dev of devotees) {
          if (removedIds.has(Number(dev.id))) {
            skipped.push({
              devotee_id: dev.id,
              name: dev.full_name,
              reason: `Removed from the ${removalCategory} list — future ${removalCategory} parcels are stopped`,
            });
            continue;
          }

          if (parcelCategory === 'Anniversary Parcel' && spouseToPrimary.has(Number(dev.id))) {
            skipped.push({
              devotee_id: dev.id,
              name: dev.full_name,
              reason: `Married couple — one shared anniversary parcel is sent to ${spouseToPrimary.get(
                Number(dev.id)
              )}`,
            });
            continue;
          }

          const dup = existing.get(dev.id);
          if (dup) {
            skipped.push({
              devotee_id: dev.id,
              name: dev.full_name,
              reason: `${dup.parcel_code || 'Active parcel'} already ${String(
                dup.workflow_status || ''
              ).toLowerCase()}`,
            });
            continue;
          }

          if (otherCategory && hasSameMonthCelebration(dev) && otherExisting.has(dev.id)) {
            const other = otherExisting.get(dev.id);
            skipped.push({
              devotee_id: dev.id,
              name: dev.full_name,
              reason: `Locked: Same-month Birthday & Anniversary (${other.parcel_code || otherCategory} already created for ${year})`,
            });
            continue;
          }

          const lat =
            dev.latitude !== null && dev.latitude !== undefined ? Number(dev.latitude) : null;
          const lng =
            dev.longitude !== null && dev.longitude !== undefined ? Number(dev.longitude) : null;
          const distanceKm =
            Number.isFinite(lat) && Number.isFinite(lng)
              ? Number(
                  haversineKm(TEMPLE_COORDS.lat, TEMPLE_COORDS.lng, lat, lng).toFixed(1)
                )
              : null;
          const suggestedMethod = suggestDeliveryMethod(
            distanceKm,
            dev.town_city,
            dev.full_address
          );
          const deliveryMethod =
            methodChoice === 'auto' ? suggestedMethod : methodChoice;

          try {
            const ins = await db.query(
              `INSERT INTO parcels (
                 devotee_id, devotee_code, full_name, contact_no, town_city, full_address,
                 parcel_year, gift_status, delivery_method, parcel_category, workflow_status,
                 occasion, distance_km, suggested_method, delivery_date, remarks,
                 created_by, created_by_name, updated_by, updated_by_name, updated_at
               )
               VALUES (
                 $1, $2, $3, $4, $5, $6,
                 $7, 'packed', $8, $9, 'Registered',
                 $10, $11, $12, $13, $14,
                 $15, $16, $15, $16, NOW()
               )
               RETURNING id`,
              [
                dev.id,
                dev.devotee_id || '',
                dev.full_name || '',
                dev.contact_no ? String(dev.contact_no) : '',
                dev.town_city || '',
                dev.full_address || '',
                year,
                deliveryMethod,
                parcelCategory,
                occasion,
                distanceKm,
                suggestedMethod,
                deliveryDate,
                remarks,
                req.user.id,
                req.user.name || req.user.username,
              ]
            );

            const parcelId = ins.rows[0].id;
            const parcelCode = `PCL-${year}-${String(parcelId).padStart(4, '0')}`;
            await db.query('UPDATE parcels SET parcel_code = $1 WHERE id = $2', [
              parcelCode,
              parcelId,
            ]);

            if (deliveryMethod !== 'self_delivery') {
              try {
                await ensureCallingSchema(db);
                await db.query(
                  `INSERT INTO parcel_calling_entries
                     (parcel_id, source_module, source_record_id, calling_type, created_by, status, is_completed, source)
                   VALUES ($1, 'Parcels', $1, 'Pre-Calling', $2, 'Not Called', FALSE, 'Auto')
                   ON CONFLICT (parcel_id, calling_type) DO NOTHING`,
                  [parcelId, req.user.id]
                );
              } catch (err) {
                console.error('Auto pre-calling warning:', err?.message);
              }
            }

            await recordParcelHistory(db, {
              parcelId,
              action: 'PARCEL_REGISTERED',
              toStatus: 'Registered',
              deliveryMethod,
              details: `${parcelCategory}${occasion ? ` (${occasion})` : ''} · Method: ${
                deliveryMethod === 'delhivery' ? 'Delhivery Courier' : 'Self Delivery'
              }${
                deliveryMethod !== suggestedMethod
                  ? ` (Overrode suggestion: ${suggestedMethod})`
                  : ''
              } · Bulk registration`,
              user: req.user,
            });

            created.push({
              id: parcelId,
              parcel_code: parcelCode,
              devotee_id: dev.id,
              name: dev.full_name,
              delivery_method: deliveryMethod,
              suggested_method: suggestedMethod,
              distance_km: distanceKm,
            });
          } catch (err) {
            if (err.code === '23505') {
              skipped.push({
                devotee_id: dev.id,
                name: dev.full_name,
                reason: 'An active parcel already exists for this year and category',
              });
            } else {
              failed.push({ devotee_id: dev.id, name: dev.full_name, reason: err.message });
            }
          }
        }

        if (created.length > 0) {
          await logAudit(
            db,
            req.user,
            'PARCEL_BULK_REGISTER',
            'parcels',
            created[0].id,
            `Bulk registered ${created.length} ${parcelCategory}${
              occasion ? ` (${occasion})` : ''
            } parcel(s) for ${year}: ${created
              .slice(0, 10)
              .map((row) => row.parcel_code)
              .join(', ')}${created.length > 10 ? '…' : ''}`
          );
          invalidateDevoteeCache();
        }

        res.json({
          requested: ids.length,
          year,
          parcel_category: parcelCategory,
          occasion,
          created,
          skipped,
          failed,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/bulk-parcel-seva',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (req, res, next) => {
      try {
        await db.query(`
          ALTER TABLE parcels ADD COLUMN IF NOT EXISTS is_parcel_seva BOOLEAN NOT NULL DEFAULT FALSE;
          ALTER TABLE parcels ADD COLUMN IF NOT EXISTS parcel_seva_at TIMESTAMPTZ;
        `);
        const ids = Array.isArray(req.body?.ids)
          ? [...new Set(req.body.ids.map(Number).filter((id) => Number.isInteger(id)))]
          : [];
        if (ids.length === 0) {
          return res.status(400).json({ error: 'Select at least one parcel.' });
        }
        const transfer = req.body?.is_parcel_seva !== false;
        const upd = await db.query(
          `UPDATE parcels
              SET is_parcel_seva = $2,
                  parcel_seva_at = CASE WHEN $2 THEN COALESCE(parcel_seva_at, NOW()) ELSE NULL END,
                  updated_at = NOW()
            WHERE id = ANY($1::int[]) AND is_archived = FALSE
            RETURNING id, parcel_code, full_name`,
          [ids, transfer]
        );
        await logAudit(
          db,
          req.user,
          transfer ? 'PARCEL_TRANSFER_TO_SEVA' : 'PARCEL_REMOVE_FROM_SEVA',
          'parcels',
          upd.rows[0]?.id || null,
          `${transfer ? 'Transferred' : 'Removed'} ${upd.rowCount || 0} parcel(s) ${transfer ? 'to' : 'from'} Parcel Seva`
        );
        res.json({ updated: upd.rowCount || 0, is_parcel_seva: transfer });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/bulk-delete',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (req, res, next) => {
      try {
        const ids = Array.isArray(req.body?.ids)
          ? [...new Set(req.body.ids.map(Number).filter((id) => Number.isInteger(id)))]
          : [];
        if (ids.length === 0) {
          return res.status(400).json({ error: 'Select at least one parcel to delete.' });
        }

        const currentRes = await db.query(
          `SELECT id, parcel_code, full_name, workflow_status
             FROM parcels
            WHERE id = ANY($1::int[]) AND is_archived = FALSE`,
          [ids]
        );
        const current = currentRes.rows;
        if (current.length === 0) {
          return res.status(404).json({ error: 'No active parcels found for the selected rows.' });
        }

        const activeIds = current.map((row) => row.id);
        await db.query(
          `UPDATE parcels
              SET is_archived = TRUE,
                  gift_status = 'none',
                  updated_by = $1,
                  updated_by_name = $2,
                  updated_at = NOW()
            WHERE id = ANY($3::int[])`,
          [req.user.id, req.user.name || req.user.username, activeIds]
        );

        for (const row of current) {
          await recordParcelHistory(db, {
            parcelId: row.id,
            action: 'PARCEL_DELETED',
            fromStatus: row.workflow_status,
            toStatus: 'Archived',
            details: `Removed ${row.parcel_code || `#${row.id}`} from active parcels (bulk delete)`,
            user: req.user,
          });
        }

        await logAudit(
          db,
          req.user,
          'PARCEL_BULK_DELETE',
          'parcels',
          activeIds[0],
          `Bulk deleted ${activeIds.length} parcel(s): ${current
            .slice(0, 10)
            .map((row) => row.parcel_code || `#${row.id}`)
            .join(', ')}${activeIds.length > 10 ? '…' : ''}`
        );
        invalidateDevoteeCache();

        res.json({
          ok: true,
          requested: ids.length,
          deleted: activeIds.length,
          skipped: ids.length - activeIds.length,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/:id',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (req, res, next) => {
      try {
        await ensureLocationSchemaOnce(db).catch((err) =>
          console.error('Location schema warning:', err?.message)
        );
        const parcelId = Number(req.params.id);
        const existingRes = await db.query(
          'SELECT * FROM parcels WHERE id = $1 AND is_archived = FALSE',
          [parcelId]
        );
        const existing = existingRes.rows[0];
        if (!existing) {
          return res.status(404).json({ error: 'Parcel not found' });
        }

        const body = req.body || {};
        const nextMethod =
          body.delivery_method && DELIVERY_METHODS.includes(body.delivery_method)
            ? body.delivery_method
            : existing.delivery_method;
        const nextCategory =
          body.parcel_category && PARCEL_CATEGORIES.includes(body.parcel_category)
            ? body.parcel_category
            : existing.parcel_category;

        let nextStatus = resolveWorkflowStatusForMethod(
          nextMethod,
          body.workflow_status || existing.workflow_status
        );
        if (body.delivery_method && body.delivery_method !== existing.delivery_method && !body.workflow_status) {
          nextStatus = 'Registered';
        }
        if (!isValidStatusForMethod(nextMethod, nextStatus)) {
          return res.status(400).json({
            error: `Status "${nextStatus}" is not valid for ${nextMethod === 'delhivery' ? 'Delhivery Courier' : 'Self Delivery'}`,
          });
        }

        let volunteerId =
          body.assigned_volunteer_id !== undefined
            ? body.assigned_volunteer_id
              ? Number(body.assigned_volunteer_id)
              : null
            : existing.assigned_volunteer_id;
        let volunteerName = existing.assigned_volunteer_name;
        if (body.assigned_volunteer_id !== undefined) {
          if (volunteerId) {
            const vRes = await db.query('SELECT name FROM users WHERE id = $1', [volunteerId]);
            volunteerName = vRes.rows[0]?.name || null;
          } else {
            volunteerName = null;
          }
        }

        const giftStatus = syncLegacyGiftStatus(nextStatus);
        const upd = await db.query(
          `UPDATE parcels
              SET full_name = $20,
                  contact_no = $21,
                  town_city = $22,
                  full_address = $23,
                  delivery_method = $1,
                  parcel_category = $2,
                  workflow_status = $3,
                  gift_status = $4,
                  awb_number = $5,
                  courier_partner = $6,
                  tracking_url = $7,
                  dispatch_date = $8,
                  receipt_url = $9,
                  delivery_proof_url = $10,
                  assigned_volunteer_id = $11,
                  assigned_volunteer_name = $12,
                  delivery_date = CASE
                    WHEN $3 = 'Delivered' THEN COALESCE($13, delivery_date, CURRENT_DATE)
                    ELSE $13
                  END,
                  recipient_confirmation = $14,
                  remarks = $15,
                  pod_url = $16,
                  updated_by = $17,
                  updated_by_name = $18,
                  area = $24,
                  sub_area = $25,
                  pin_code = $26,
                  updated_at = NOW()
            WHERE id = $19
            RETURNING *`,
          [
            nextMethod,
            nextCategory,
            nextStatus,
            giftStatus,
            body.awb_number !== undefined ? String(body.awb_number || '').trim() || null : existing.awb_number,
            body.courier_partner !== undefined ? String(body.courier_partner || 'Delhivery').trim() : existing.courier_partner,
            body.tracking_url !== undefined ? String(body.tracking_url || '').trim() || null : existing.tracking_url,
            body.dispatch_date !== undefined ? body.dispatch_date || null : existing.dispatch_date,
            body.receipt_url !== undefined ? String(body.receipt_url || '').trim() || null : existing.receipt_url,
            body.delivery_proof_url !== undefined ? String(body.delivery_proof_url || '').trim() || null : existing.delivery_proof_url,
            volunteerId,
            volunteerName,
            body.delivery_date !== undefined ? body.delivery_date || null : existing.delivery_date,
            body.recipient_confirmation !== undefined ? String(body.recipient_confirmation || '').trim() || null : existing.recipient_confirmation,
            body.remarks !== undefined ? String(body.remarks || '').trim() || null : existing.remarks,
            body.pod_url !== undefined ? String(body.pod_url || '').trim() || null : existing.pod_url,
            req.user.id,
            req.user.name || req.user.username,
            parcelId,
            body.full_name !== undefined ? String(body.full_name || '').trim() || existing.full_name : existing.full_name,
            body.contact_no !== undefined ? String(body.contact_no || '').trim() : existing.contact_no,
            body.town_city !== undefined ? String(body.town_city || '').trim() : existing.town_city,
            body.full_address !== undefined ? String(body.full_address || '').trim() : existing.full_address,
            body.area !== undefined ? cleanLocationValue(body.area) : existing.area,
            body.sub_area !== undefined ? cleanLocationValue(body.sub_area) : existing.sub_area,
            body.pin_code !== undefined ? cleanLocationValue(body.pin_code) : existing.pin_code,
          ]
        );

        // Keep the Area ↔ PIN mapping in sync when a parcel is edited. One area
        // may store several PINs and a PIN may be reused by several areas.
        const savedLocation = upd.rows[0];
        await rememberAreaPin(
          db,
          body.area !== undefined ? body.area : savedLocation.area,
          body.sub_area !== undefined ? body.sub_area : savedLocation.sub_area,
          body.pin_code !== undefined ? body.pin_code : savedLocation.pin_code
        );

        await recordParcelHistory(db, {
          parcelId,
          action: existing.workflow_status !== nextStatus ? 'STATUS_CHANGED' : 'PARCEL_UPDATED',
          fromStatus: existing.workflow_status,
          toStatus: nextStatus,
          deliveryMethod: nextMethod,
          details: [
            existing.delivery_method !== nextMethod ? `Method → ${nextMethod}` : null,
            body.awb_number ? `AWB: ${body.awb_number}` : null,
            volunteerName && volunteerId !== existing.assigned_volunteer_id
              ? `Volunteer: ${volunteerName}`
              : null,
            body.remarks ? `Remarks: ${body.remarks}` : null,
          ]
            .filter(Boolean)
            .join(' · ') || 'Updated parcel details',
          user: req.user,
        });

        await logAudit(
          db,
          req.user,
          'PARCEL_UPDATE',
          'parcels',
          parcelId,
          `${existing.parcel_code || `#${parcelId}`}: ${existing.workflow_status} → ${nextStatus}`
        );

        if (nextStatus === 'Delivered' && nextMethod === 'delhivery') {
          try {
            await ensureCallingSchema(db);
            await db.query(
              `INSERT INTO parcel_calling_entries
                 (parcel_id, source_module, source_record_id, calling_type, created_by, status, is_completed, source)
               VALUES ($1, 'Parcels', $1, 'Post-Calling', $2, 'Not Called', FALSE, 'Auto')
               ON CONFLICT (parcel_id, calling_type) DO NOTHING`,
              [parcelId, req.user.id]
            );
          } catch (err) {
            console.error('Auto post-calling warning:', err?.message);
          }
        }

        // A parcel switched from Local Delivery to Courier must automatically
        // enter Prasadam Dispatch Seva (Pre-Calling). ON CONFLICT keeps it idempotent.
        if (
          nextMethod === 'delhivery' &&
          existing.delivery_method !== 'delhivery' &&
          nextStatus !== 'Delivered'
        ) {
          try {
            await ensureCallingSchema(db);
            await db.query(
              `INSERT INTO parcel_calling_entries
                 (parcel_id, source_module, source_record_id, calling_type, created_by, status, is_completed, source)
               VALUES ($1, 'Parcels', $1, 'Pre-Calling', $2, 'Not Called', FALSE, 'Auto')
               ON CONFLICT (parcel_id, calling_type) DO NOTHING`,
              [parcelId, req.user.id]
            );
          } catch (err) {
            console.error('Auto pre-calling (method switch) warning:', err?.message);
          }
        }

        invalidateDevoteeCache();
        res.json({ parcel: upd.rows[0] });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/bulk-assign',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (req, res, next) => {
      try {
        const {
          ids = [],
          delivery_method,
          assigned_volunteer_id,
          workflow_status,
          delivery_date,
          parcel_category,
          remarks,
        } = req.body || {};

        const parcelIds = Array.isArray(ids)
          ? ids.map(Number).filter((n) => Number.isInteger(n) && n > 0)
          : [];
        if (parcelIds.length === 0) {
          return res.status(400).json({ error: 'Select at least one parcel' });
        }

        let volunteerName = null;
        const volId = assigned_volunteer_id ? Number(assigned_volunteer_id) : null;
        if (volId) {
          const vRes = await db.query('SELECT name FROM users WHERE id = $1', [volId]);
          volunteerName = vRes.rows[0]?.name || null;
        }

        let updated = 0;
        for (const id of parcelIds) {
          const curRes = await db.query(
            'SELECT * FROM parcels WHERE id = $1 AND is_archived = FALSE',
            [id]
          );
          const cur = curRes.rows[0];
          if (!cur) continue;

          const nextMethod =
            delivery_method && DELIVERY_METHODS.includes(delivery_method)
              ? delivery_method
              : cur.delivery_method;
          let nextStatus = resolveWorkflowStatusForMethod(
            nextMethod,
            workflow_status || cur.workflow_status
          );
          if (!isValidStatusForMethod(nextMethod, nextStatus)) {
            nextStatus =
              nextMethod === 'self_delivery' && volId
                ? 'Volunteer Assigned'
                : 'Registered';
          }
          const giftStatus = syncLegacyGiftStatus(nextStatus);
          const nextCategory =
            parcel_category && PARCEL_CATEGORIES.includes(parcel_category)
              ? parcel_category
              : cur.parcel_category;
          const nextRemarks =
            remarks !== undefined && String(remarks).trim()
              ? String(remarks).trim()
              : cur.remarks;

          await db.query(
            `UPDATE parcels
                SET delivery_method = $1,
                    workflow_status = $2,
                    gift_status = $3,
                    parcel_category = $4,
                    assigned_volunteer_id = COALESCE($5, assigned_volunteer_id),
                    assigned_volunteer_name = COALESCE($6, assigned_volunteer_name),
                    delivery_date = COALESCE($7, delivery_date),
                    remarks = COALESCE($8, remarks),
                    updated_by = $9,
                    updated_by_name = $10,
                    updated_at = NOW()
              WHERE id = $11`,
            [
              nextMethod,
              nextStatus,
              giftStatus,
              nextCategory,
              volId,
              volunteerName,
              delivery_date || null,
              nextRemarks,
              req.user.id,
              req.user.name || req.user.username,
              id,
            ]
          );

          await recordParcelHistory(db, {
            parcelId: id,
            action: 'BULK_EDIT',
            fromStatus: cur.workflow_status,
            toStatus: nextStatus,
            deliveryMethod: nextMethod,
            details: [
              parcel_category ? `Category: ${nextCategory}` : null,
              delivery_method ? `Method: ${nextMethod}` : null,
              volunteerName ? `Volunteer: ${volunteerName}` : null,
              workflow_status ? `Status: ${nextStatus}` : null,
              delivery_date ? `Date: ${delivery_date}` : null,
              remarks ? `Remarks: ${String(remarks).trim()}` : null,
            ]
              .filter(Boolean)
              .join(' · '),
            user: req.user,
          });
          updated += 1;
        }

        const hasEditFields = Boolean(
          parcel_category || remarks || delivery_method || workflow_status || volId || delivery_date
        );
        await logAudit(
          db,
          req.user,
          hasEditFields ? 'PARCEL_BULK_EDIT' : 'PARCEL_BULK_ASSIGN',
          'parcels',
          null,
          `Bulk updated ${updated} parcel(s)${volunteerName ? ` · Volunteer: ${volunteerName}` : ''}`
        );
        invalidateDevoteeCache();
        res.json({ ok: true, updated });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/:id',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (req, res, next) => {
      try {
        const parcelId = Number(req.params.id);
        const curRes = await db.query(
          'SELECT id, parcel_code, full_name, workflow_status FROM parcels WHERE id = $1 AND is_archived = FALSE',
          [parcelId]
        );
        const cur = curRes.rows[0];
        if (!cur) {
          return res.status(404).json({ error: 'Parcel not found' });
        }

        await db.query(
          `UPDATE parcels
              SET is_archived = TRUE,
                  gift_status = 'none',
                  updated_by = $1,
                  updated_by_name = $2,
                  updated_at = NOW()
            WHERE id = $3`,
          [req.user.id, req.user.name || req.user.username, parcelId]
        );

        await recordParcelHistory(db, {
          parcelId,
          action: 'PARCEL_DELETED',
          fromStatus: cur.workflow_status,
          toStatus: 'Archived',
          details: `Removed ${cur.parcel_code || `#${parcelId}`} from active parcels`,
          user: req.user,
        });

        await logAudit(
          db,
          req.user,
          'PARCEL_DELETE',
          'parcels',
          parcelId,
          `Archived parcel ${cur.parcel_code || `#${parcelId}`} for ${cur.full_name}`
        );
        invalidateDevoteeCache();
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/:id/history',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (req, res, next) => {
      try {
        const parcelId = Number(req.params.id);
        const result = await db.query(
          `SELECT * FROM parcel_history WHERE parcel_id = $1 ORDER BY created_at DESC, id DESC`,
          [parcelId]
        );
        res.json({ history: result.rows });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/ai-extract',
    requirePermission('parcels', 'parcels_durgapur', 'parcels_courier', 'parcels_seva', 'devotees_edit'),
    async (req, res, next) => {
      try {
        const {
          fileName = '',
          mimeType = '',
          textContent = '',
          base64Data = '',
          prompt = '',
        } = req.body || {};

        if (!String(textContent || '').trim() && !String(base64Data || '').trim()) {
          return res.status(400).json({ error: 'Please upload a file with readable content.' });
        }

        let extracted = [];
        let usedAiEngine = 'smart-parser';

        // Optional Gemini Vision/Text extraction when GEMINI_API_KEY is configured
        const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
        if (apiKey) {
          try {
            const parts = [
              {
                text: `Extract parcel/courier/delivery records from this uploaded file (${fileName}). User goal: "${
                  prompt || 'Extract devotee name, phone, city, address, AWB number, courier partner, tracking URL, delivery method, workflow status, dispatch date, and category'
                }". Return ONLY valid JSON array of objects with keys: full_name, devotee_code, phone, town_city, full_address, delivery_method ("delhivery" or "self_delivery"), parcel_category ("Regular Devotee Parcel" or "Special Mahaprasad Gift Box"), workflow_status, awb_number, courier_partner, tracking_url, dispatch_date, remarks.`,
              },
            ];
            if (textContent) {
              parts.push({ text: String(textContent).slice(0, 30000) });
            } else if (base64Data) {
              parts.push({
                inline_data: {
                  mime_type: mimeType || 'image/png',
                  data: String(base64Data),
                },
              });
            }

            const geminiResp = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ parts }] }),
                signal: AbortSignal.timeout(20000),
              }
            );
            if (geminiResp.ok) {
              const geminiData = await geminiResp.json();
              const rawText =
                geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || '';
              const jsonMatch = rawText.match(/\[[\s\S]*\]/);
              if (jsonMatch) {
                const parsed = JSON.parse(jsonMatch[0]);
                if (Array.isArray(parsed) && parsed.length > 0) {
                  extracted = parsed;
                  usedAiEngine = 'gemini';
                }
              }
            }
          } catch {
            // Fallback to built-in smart parser
          }
        }

        // Built-in Smart AI Pattern Extractor (works offline & without external keys)
        if (extracted.length === 0) {
          let rawText = String(textContent || '').trim();
          if (!rawText && base64Data && (mimeType === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf'))) {
            rawText = extractTextFromPdfBuffer(Buffer.from(String(base64Data), 'base64')).trim();
          }
          const lines = rawText
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);

          // Try JSON array first
          if (rawText.startsWith('[') || rawText.startsWith('{')) {
            try {
              const parsed = JSON.parse(rawText);
              const arr = Array.isArray(parsed) ? parsed : [parsed];
              extracted = arr.map((item) => ({
                full_name: item.full_name || item.name || item.recipient || '',
                devotee_code: item.devotee_code || item.devotee_id || '',
                phone: String(item.phone || item.mobile || item.contact_no || ''),
                town_city: item.town_city || item.city || '',
                full_address: item.full_address || item.address || '',
                delivery_method:
                  String(item.delivery_method || '').toLowerCase().includes('self')
                    ? 'self_delivery'
                    : item.awb_number || item.awb
                    ? 'delhivery'
                    : 'self_delivery',
                parcel_category: item.parcel_category || 'Regular Devotee Parcel',
                workflow_status: item.workflow_status || item.status || '',
                awb_number: item.awb_number || item.awb || '',
                courier_partner: item.courier_partner || 'Delhivery',
                tracking_url: item.tracking_url || '',
                dispatch_date: item.dispatch_date || '',
                remarks: item.remarks || '',
              }));
            } catch {
              // continue to line/text extraction
            }
          }

          // Try CSV/TSV table rows if multiple lines with commas/tabs
          if (extracted.length === 0 && lines.length >= 2 && /[,|\t]/.test(lines[0])) {
            const sep = lines[0].includes('\t') ? '\t' : ',';
            const headers = lines[0].split(sep).map((h) => h.trim().toLowerCase());
            const hasHeaderKeywords = headers.some((h) =>
              /name|phone|mobile|awb|status|city|address|devotee|tracking/.test(h)
            );
            if (hasHeaderKeywords) {
              for (const line of lines.slice(1, 51)) {
                const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
                const obj = {};
                headers.forEach((h, i) => {
                  const val = cols[i] || '';
                  if (/devotee.?id|code/.test(h)) obj.devotee_code = val;
                  else if (/name|recipient/.test(h)) obj.full_name = val;
                  else if (/phone|mobile|contact/.test(h)) obj.phone = val;
                  else if (/city|town/.test(h)) obj.town_city = val;
                  else if (/address/.test(h)) obj.full_address = val;
                  else if (/awb|waybill/.test(h)) obj.awb_number = val;
                  else if (/track/.test(h)) obj.tracking_url = val;
                  else if (/status/.test(h)) obj.workflow_status = val;
                  else if (/method|mode/.test(h)) obj.delivery_method = val;
                  else if (/date/.test(h)) obj.dispatch_date = val;
                  else if (/courier/.test(h)) obj.courier_partner = val;
                  else if (/remark|note/.test(h)) obj.remarks = val;
                });
                if (obj.full_name || obj.phone || obj.awb_number || obj.devotee_code) {
                  extracted.push({
                    ...obj,
                    delivery_method:
                      String(obj.delivery_method || '').toLowerCase().includes('self')
                        ? 'self_delivery'
                        : obj.awb_number
                        ? 'delhivery'
                        : 'self_delivery',
                    courier_partner: obj.courier_partner || 'Delhivery',
                  });
                }
              }
            }
          }

          // Fallback: scan PDF/document text for all matching devotees, phones, IDs, or single receipt
          if (extracted.length === 0 && rawText) {
            const devListRes = await db.query(
              `SELECT id, devotee_id, full_name, contact_no, whatsapp_no, town_city, full_address
               FROM devotee_data WHERE deleted_at IS NULL`
            );
            const lowerRaw = rawText.toLowerCase();
            const matchedFromDoc = [];
            const seenIds = new Set();

            for (const d of devListRes.rows) {
              const code = String(d.devotee_id || '').trim();
              const phone = String(d.contact_no || '').replace(/\D/g, '').slice(-10);
              const name = String(d.full_name || '').trim();
              const hitByCode = code.length >= 5 && lowerRaw.includes(code.toLowerCase());
              const hitByPhone = phone.length === 10 && rawText.includes(phone);
              const hitByName = name.length >= 5 && lowerRaw.includes(name.toLowerCase());

              if ((hitByCode || hitByPhone || hitByName) && !seenIds.has(d.id)) {
                seenIds.add(d.id);
                matchedFromDoc.push({
                  full_name: name,
                  devotee_code: code,
                  phone,
                  town_city: d.town_city || '',
                  full_address: d.full_address || '',
                  delivery_method: /delhivery|awb|courier/i.test(rawText)
                    ? 'delhivery'
                    : 'self_delivery',
                  parcel_category: /gift\s*box|mahaprasad/i.test(rawText)
                    ? 'Special Mahaprasad Gift Box'
                    : 'Regular Devotee Parcel',
                  workflow_status: '',
                  awb_number: '',
                  courier_partner: /delhivery/i.test(rawText) ? 'Delhivery' : '',
                  tracking_url: '',
                  dispatch_date: '',
                  remarks: prompt ? `Extracted (${prompt}) from ${fileName}` : `From ${fileName}`,
                });
                if (matchedFromDoc.length >= 60) break;
              }
            }

            if (matchedFromDoc.length > 0) {
              extracted = matchedFromDoc;
            } else {
              const phoneMatch = rawText.match(/(?:\+?91[\s-]?)?([6-9]\d{9})\b/);
              const awbMatch =
                rawText.match(/(?:awb|waybill|tracking\s*(?:no|id|#))[:\s#-]*([A-Z0-9-]{6,20})/i) ||
                rawText.match(/\b(\d{11,16})\b/);
              const urlMatch = rawText.match(/https?:\/\/[^\s"'<>]+/i);
              const idMatch = rawText.match(/\b(ISKCON[_-]?DGP[_-]?\d+)\b/i);
              const nameMatch = rawText.match(/(?:name|to|devotee|recipient)[:\s-]+([^\n,;]{3,50})/i);
              const cityMatch = rawText.match(/(?:city|town)[:\s-]+([^\n,;]{2,40})/i);
              const statusMatch = rawText.match(
                /\b(Delivered|Out for Delivery|In Transit|Handed Over|Ready for Dispatch|Ready for Delivery|Volunteer Assigned|Rescheduled|Returned|Failed)\b/i
              );
              const dateMatch = rawText.match(/\b(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})\b/);

              const isDelhivery =
                /delhivery|awb|waybill|courier/i.test(rawText) || Boolean(awbMatch);

              extracted.push({
                full_name: nameMatch ? nameMatch[1].trim() : '',
                devotee_code: idMatch ? idMatch[1].toUpperCase() : '',
                phone: phoneMatch ? phoneMatch[1] : '',
                town_city: cityMatch ? cityMatch[1].trim() : '',
                full_address: '',
                delivery_method: isDelhivery ? 'delhivery' : 'self_delivery',
                parcel_category: /gift\s*box|mahaprasad/i.test(rawText)
                  ? 'Special Mahaprasad Gift Box'
                  : 'Regular Devotee Parcel',
                workflow_status: statusMatch ? statusMatch[1] : '',
                awb_number: awbMatch ? awbMatch[1] : '',
                courier_partner: isDelhivery ? 'Delhivery' : '',
                tracking_url: urlMatch ? urlMatch[0] : '',
                dispatch_date: dateMatch ? dateMatch[1] : '',
                remarks: prompt ? `Extracted for: ${prompt}` : `From ${fileName}`,
              });
            }
          }
        }

        // Match extracted records against existing devotees & active parcels
        const [devRes, parcelRes] = await Promise.all([
          db.query(
            `SELECT id, devotee_id, full_name, contact_no, whatsapp_no, town_city, full_address
             FROM devotee_data WHERE deleted_at IS NULL`
          ),
          db.query(
            `SELECT id, devotee_id, parcel_code, awb_number, full_name, workflow_status, delivery_method
             FROM parcels WHERE is_archived = FALSE AND gift_status <> 'none'`
          ),
        ]);

        const devotees = devRes.rows;
        const activeParcels = parcelRes.rows;

        const enriched = extracted.map((item, idx) => {
          const cleanPhone = String(item.phone || '').replace(/\D/g, '').slice(-10);
          const cleanCode = String(item.devotee_code || '').trim().toLowerCase();
          const cleanName = String(item.full_name || '').trim().toLowerCase();
          const cleanAwb = String(item.awb_number || '').trim().toLowerCase();

          const matchedDevotee = devotees.find(
            (d) =>
              (cleanCode && String(d.devotee_id || '').toLowerCase() === cleanCode) ||
              (cleanPhone &&
                (String(d.contact_no || '').endsWith(cleanPhone) ||
                  String(d.whatsapp_no || '').endsWith(cleanPhone))) ||
              (cleanName && String(d.full_name || '').toLowerCase() === cleanName)
          );

          const matchedParcel = activeParcels.find(
            (p) =>
              (cleanAwb && String(p.awb_number || '').toLowerCase() === cleanAwb) ||
              (matchedDevotee && p.devotee_id === matchedDevotee.id)
          );

          return {
            index: idx + 1,
            ...item,
            matched_devotee: matchedDevotee
              ? {
                  id: matchedDevotee.id,
                  devotee_id: matchedDevotee.devotee_id,
                  full_name: matchedDevotee.full_name,
                  contact_no: String(matchedDevotee.contact_no || ''),
                  town_city: matchedDevotee.town_city || '',
                }
              : null,
            matched_parcel: matchedParcel || null,
          };
        });

        res.json({ records: enriched, usedAiEngine });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

module.exports = createParcelRoutes;
