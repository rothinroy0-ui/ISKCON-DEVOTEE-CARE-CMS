const express = require('express');
const { logAudit } = require('../db');
const { invalidateDevoteeCache } = require('../devoteeCache');
const { ensureSmartDeliverySchema } = require('../smartDeliveryMigration');
const {
  DEFAULT_ORIGIN,
  getGoogleMapsKey,
  hasValidCoords,
  geocodeAddress,
  reverseGeocode,
  computeOptimalOrEvaluatedRoute,
} = require('../routing');

let schemaPromise = null;
function ensureSchemaOnce(db) {
  if (!schemaPromise) {
    schemaPromise = ensureSmartDeliverySchema(db).catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  return schemaPromise;
}

const SAMPLE_SIX_DEVOTEES = [
  {
    devotee_name: 'Arjuna Das (Devotee A)',
    phone: '9832100101',
    address: 'Sector 2B, Bidhannagar, Durgapur, West Bengal 713212',
    city: 'Durgapur',
    latitude: 23.5169,
    longitude: 87.3452,
    parcel_details: 'Mahaprasadam Box & Bhagavad Gita',
    parcel_count: 1,
    special_instructions: 'Call 5 minutes before arriving at gate',
  },
  {
    devotee_name: 'Bhakti Devi Dasi (Devotee B)',
    phone: '9832100102',
    address: 'City Centre, Junction Mall Area, Durgapur, West Bengal 713216',
    city: 'Durgapur',
    latitude: 23.5396,
    longitude: 87.3036,
    parcel_details: 'Janmashtami Prasadam & Tulasi Mala',
    parcel_count: 2,
    special_instructions: 'Deliver to security desk if unavailable',
  },
  {
    devotee_name: 'Chaitanya Nitai Das (Devotee C)',
    phone: '9832100103',
    address: 'Sagarbhanga Colony, Durgapur, West Bengal 713211',
    city: 'Durgapur',
    latitude: 23.5048,
    longitude: 87.2898,
    parcel_details: 'Srimad Bhagavatam Set (Vol 1-2)',
    parcel_count: 1,
    special_instructions: 'Ground floor flat near community hall',
  },
  {
    devotee_name: 'Damodar Priya Dasi (Devotee D)',
    phone: '9832100104',
    address: 'Benachity Main Road, Durgapur, West Bengal 713213',
    city: 'Durgapur',
    latitude: 23.5491,
    longitude: 87.2724,
    parcel_details: 'Special Dry Fruit Laddu Prasadam',
    parcel_count: 1,
    special_instructions: 'Ring bell twice, elderly devotee at home',
  },
  {
    devotee_name: 'Eklavya Gouranga Das (Devotee E)',
    phone: '9832100105',
    address: 'A-Zone, Steel Township, Durgapur, West Bengal 713204',
    city: 'Durgapur',
    latitude: 23.5628,
    longitude: 87.3189,
    parcel_details: 'Nectar of Devotion Book & Prasadam',
    parcel_count: 1,
    special_instructions: 'Quarter No. 45, Street 12',
  },
  {
    devotee_name: 'Radhika Manjari Dasi (Devotee F)',
    phone: '9832100106',
    address: 'Muchipara, GT Road, Durgapur, West Bengal 713212',
    city: 'Durgapur',
    latitude: 23.5138,
    longitude: 87.3675,
    parcel_details: 'Festival Mahaprasad & Calendar',
    parcel_count: 2,
    special_instructions: 'Near Muchipara bus stand, yellow gate',
  },
];

function computeSessionStats(session, stops) {
  const totalStops = stops.length;
  const totalParcels = stops.reduce((s, x) => s + (Number(x.parcel_count) || 1), 0);
  const deliveredStops = stops.filter((s) => s.status === 'delivered');
  const pendingStops = stops.filter((s) => s.status === 'pending' || s.status === 'current');
  const skippedStops = stops.filter((s) => s.status === 'skipped');
  const deliveredCount = deliveredStops.length;
  const deliveredParcels = deliveredStops.reduce(
    (s, x) => s + (Number(x.parcel_count) || 1),
    0
  );
  const pendingCount = pendingStops.length;
  const pendingParcels = pendingStops.reduce(
    (s, x) => s + (Number(x.parcel_count) || 1),
    0
  );
  const skippedCount = skippedStops.length;
  const progressPercent =
    totalStops > 0 ? Math.round((deliveredCount / totalStops) * 100) : 0;

  return {
    totalStops,
    totalParcels,
    deliveredCount,
    deliveredParcels,
    pendingCount,
    pendingParcels,
    skippedCount,
    progressPercent,
    coveredDistanceM: Number(session.covered_distance_m) || 0,
    remainingDistanceM: Number(session.remaining_distance_m) || 0,
    remainingDurationS: Number(session.remaining_duration_s) || 0,
    totalDistanceM:
      Number(session.total_distance_m) ||
      (Number(session.covered_distance_m) || 0) +
        (Number(session.remaining_distance_m) || 0),
    onlySkippedRemaining: pendingCount === 0 && skippedCount > 0,
  };
}

async function fetchFullSession(db, sessionId) {
  const [sessRes, stopsRes, histRes] = await Promise.all([
    db.query('SELECT * FROM delivery_sessions WHERE id = $1', [sessionId]),
    db.query(
      'SELECT * FROM delivery_stops WHERE session_id = $1 ORDER BY sequence_order ASC, id ASC',
      [sessionId]
    ),
    db.query(
      'SELECT * FROM delivery_history_logs WHERE session_id = $1 ORDER BY event_at DESC, id DESC LIMIT 100',
      [sessionId]
    ),
  ]);
  const session = sessRes.rows[0];
  if (!session) return null;

  const stops = stopsRes.rows;
  const currentStop =
    stops.find((s) => s.status === 'current') ||
    stops.find((s) => s.status === 'pending') ||
    null;

  return {
    session,
    stops,
    currentStop,
    history: histRes.rows,
    stats: computeSessionStats(session, stops),
  };
}

function getEffectiveOrigin(session, overrideOrigin = null) {
  if (hasValidCoords(overrideOrigin)) {
    return {
      lat: Number(overrideOrigin.lat ?? overrideOrigin.latitude),
      lng: Number(overrideOrigin.lng ?? overrideOrigin.longitude),
      label: overrideOrigin.label || 'Live GPS',
    };
  }
  if (
    hasValidCoords({
      lat: session.current_lat,
      lng: session.current_lng,
    })
  ) {
    return {
      lat: Number(session.current_lat),
      lng: Number(session.current_lng),
      label: 'Current GPS',
    };
  }
  if (
    hasValidCoords({
      lat: session.last_delivered_lat,
      lng: session.last_delivered_lng,
    })
  ) {
    return {
      lat: Number(session.last_delivered_lat),
      lng: Number(session.last_delivered_lng),
      label: 'Last Delivery Location',
    };
  }
  if (
    hasValidCoords({
      lat: session.start_lat,
      lng: session.start_lng,
    })
  ) {
    return {
      lat: Number(session.start_lat),
      lng: Number(session.start_lng),
      label: session.start_label || DEFAULT_ORIGIN.label,
    };
  }
  return DEFAULT_ORIGIN;
}

/**
 * Recalculate route for all remaining active (`pending` / `current`) stops
 * and persist sequence_order, leg distances, durations, polyline, and totals.
 */
async function recalculateSessionRoute(
  db,
  sessionId,
  {
    originOverride = null,
    preserveOrder = false,
    pinnedFirstId = null,
    promoteFirst = false,
    updateTotalPlanned = false,
  } = {}
) {
  const sessRes = await db.query('SELECT * FROM delivery_sessions WHERE id = $1', [
    sessionId,
  ]);
  const session = sessRes.rows[0];
  if (!session) return null;

  const stopsRes = await db.query(
    'SELECT * FROM delivery_stops WHERE session_id = $1 ORDER BY sequence_order ASC, id ASC',
    [sessionId]
  );
  const allStops = stopsRes.rows;

  const deliveredStops = allStops.filter((s) => s.status === 'delivered');
  const activeStops = allStops.filter(
    (s) => s.status === 'pending' || s.status === 'current'
  );
  const skippedStops = allStops.filter((s) => s.status === 'skipped');

  const origin = getEffectiveOrigin(session, originOverride);

  let orderedActive = activeStops;
  let routeResult = {
    orderedStops: [],
    geometry: [],
    totalDistanceM: 0,
    totalDurationS: 0,
    provider: session.routing_provider || 'osrm',
    algorithm: preserveOrder ? 'manual' : 'held-karp',
  };

  if (activeStops.length > 0) {
    routeResult = await computeOptimalOrEvaluatedRoute(origin, activeStops, {
      preserveOrder,
      pinnedFirstId,
    });
    orderedActive = routeResult.orderedStops;
  }

  let seq = 1;
  for (const s of deliveredStops) {
    await db.query(
      'UPDATE delivery_stops SET sequence_order = $1, updated_at = NOW() WHERE id = $2',
      [seq++, s.id]
    );
  }

  const shouldPromote = promoteFirst || session.status === 'active';
  for (let i = 0; i < orderedActive.length; i += 1) {
    const s = orderedActive[i];
    const nextStatus = shouldPromote && i === 0 ? 'current' : 'pending';
    await db.query(
      `UPDATE delivery_stops
          SET sequence_order = $1,
              status = $2,
              is_manual_order = $3,
              distance_from_prev_m = $4,
              duration_from_prev_s = $5,
              updated_at = NOW()
        WHERE id = $6`,
      [
        seq++,
        nextStatus,
        Boolean(preserveOrder),
        Number(s.distance_from_prev_m) || 0,
        Number(s.duration_from_prev_s) || 0,
        s.id,
      ]
    );
  }

  for (const s of skippedStops) {
    await db.query(
      'UPDATE delivery_stops SET sequence_order = $1, updated_at = NOW() WHERE id = $2',
      [seq++, s.id]
    );
  }

  const coveredM = Number(session.covered_distance_m) || 0;
  const remainingM = Number(routeResult.totalDistanceM) || 0;
  const remainingS = Number(routeResult.totalDurationS) || 0;
  const nextTotalM = updateTotalPlanned
    ? coveredM + remainingM
    : Math.max(Number(session.total_distance_m) || 0, coveredM + remainingM);

  await db.query(
    `UPDATE delivery_sessions
        SET remaining_distance_m = $1,
            remaining_duration_s = $2,
            total_distance_m = $3,
            routing_provider = $4,
            optimization_algorithm = $5,
            route_geometry = $6::jsonb,
            updated_at = NOW()
      WHERE id = $7`,
    [
      remainingM,
      remainingS,
      nextTotalM,
      routeResult.provider || 'osrm',
      routeResult.algorithm || 'held-karp',
      JSON.stringify(routeResult.geometry || []),
      sessionId,
    ]
  );

  return fetchFullSession(db, sessionId);
}

async function logDeliveryEvent(
  db,
  {
    sessionId,
    stopId = null,
    devoteeName,
    address,
    parcelDetails = '',
    status,
    sequenceNumber = null,
    distanceCoveredM = 0,
    notes = '',
    actorName = 'Volunteer',
  }
) {
  await db.query(
    `INSERT INTO delivery_history_logs
       (session_id, stop_id, devotee_name, address, parcel_details, status, sequence_number, distance_covered_m, notes, actor_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      sessionId,
      stopId,
      devoteeName,
      address,
      parcelDetails,
      status,
      sequenceNumber,
      Number(distanceCoveredM) || 0,
      notes || null,
      actorName,
    ]
  );
}

function createSmartDeliveryRoutes(db, { requireAuth, requirePermission }) {
  const router = express.Router();
  router.use(requireAuth);
  router.use(
    requirePermission(
      'smart_delivery',
      'parcels',
      'parcels_durgapur',
      'parcels_routes',
      'devotees',
      'seva_view'
    )
  );
  router.use(async (_req, _res, next) => {
    try {
      await ensureSchemaOnce(db);
      next();
    } catch (err) {
      next(err);
    }
  });

  // Configuration & provider status
  router.get('/config', (_req, res) => {
    const hasGoogleKey = Boolean(getGoogleMapsKey());
    res.json({
      hasGoogleMapsKey: hasGoogleKey,
      routingProvider: hasGoogleKey ? 'google' : 'osrm',
      templeOrigin: DEFAULT_ORIGIN,
    });
  });

  // Geocode or reverse-geocode an address / coordinate pair
  router.post('/geocode', async (req, res, next) => {
    try {
      const { address, city, latitude, longitude } = req.body || {};
      if (
        Number.isFinite(Number(latitude)) &&
        Number.isFinite(Number(longitude)) &&
        !String(address || '').trim()
      ) {
        const rev = await reverseGeocode(Number(latitude), Number(longitude));
        return res.json({
          latitude: Number(latitude),
          longitude: Number(longitude),
          formattedAddress: rev?.formattedAddress || '',
          provider: rev?.provider || 'coords',
        });
      }

      if (!String(address || '').trim() && !String(city || '').trim()) {
        return res.status(400).json({ error: 'Enter an address or coordinates to locate.' });
      }
      const geo = await geocodeAddress(address, city);
      if (!geo) {
        return res.status(404).json({
          error:
            'Could not find coordinates for this address. Try adding city/PIN code or pick the location directly on the map.',
        });
      }
      res.json(geo);
    } catch (err) {
      next(err);
    }
  });

  // List all delivery sessions (newest/active first)
  router.get('/sessions', async (_req, res, next) => {
    try {
      const result = await db.query(`
        SELECT s.*,
               COUNT(st.id)::int AS stop_count,
               COALESCE(SUM(st.parcel_count), 0)::int AS parcel_count,
               COUNT(st.id) FILTER (WHERE st.status = 'delivered')::int AS delivered_count,
               COUNT(st.id) FILTER (WHERE st.status IN ('pending', 'current'))::int AS pending_count,
               COUNT(st.id) FILTER (WHERE st.status = 'skipped')::int AS skipped_count
          FROM delivery_sessions s
          LEFT JOIN delivery_stops st ON st.session_id = s.id
         GROUP BY s.id
         ORDER BY
           CASE s.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END,
           s.updated_at DESC,
           s.id DESC
      `);
      res.json({ sessions: result.rows });
    } catch (err) {
      next(err);
    }
  });

  // Create new delivery session (optionally seeding 6 sample devotees)
  router.post('/sessions', async (req, res, next) => {
    try {
      const {
        title = `Delivery Run — ${new Date().toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
        })}`,
        start_lat = DEFAULT_ORIGIN.lat,
        start_lng = DEFAULT_ORIGIN.lng,
        start_label = DEFAULT_ORIGIN.label,
        seedSample = false,
      } = req.body || {};

      const sessRes = await db.query(
        `INSERT INTO delivery_sessions
           (title, start_lat, start_lng, start_label, current_lat, current_lng, volunteer_id, volunteer_name, created_by, created_by_name)
         VALUES ($1, $2, $3, $4, $2, $3, $5, $6, $5, $6)
         RETURNING *`,
        [
          String(title || '').trim() || 'Prasadam & Parcel Delivery',
          Number(start_lat) || DEFAULT_ORIGIN.lat,
          Number(start_lng) || DEFAULT_ORIGIN.lng,
          String(start_label || DEFAULT_ORIGIN.label).trim(),
          req.user.id,
          req.user.name || req.user.username,
        ]
      );
      const session = sessRes.rows[0];
      const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const sessionCode = `DLV-${datePart}-${String(session.id).padStart(3, '0')}`;
      await db.query('UPDATE delivery_sessions SET session_code = $1 WHERE id = $2', [
        sessionCode,
        session.id,
      ]);

      if (seedSample) {
        for (let i = 0; i < SAMPLE_SIX_DEVOTEES.length; i += 1) {
          const d = SAMPLE_SIX_DEVOTEES[i];
          await db.query(
            `INSERT INTO delivery_stops
               (session_id, devotee_name, phone, address, city, latitude, longitude, geocode_status, formatted_address, parcel_details, parcel_count, special_instructions, status, sequence_order)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'geocoded', $4, $8, $9, $10, 'pending', $11)`,
            [
              session.id,
              d.devotee_name,
              d.phone,
              d.address,
              d.city,
              d.latitude,
              d.longitude,
              d.parcel_details,
              d.parcel_count,
              d.special_instructions,
              i + 1,
            ]
          );
        }
        const evaluated = await recalculateSessionRoute(db, session.id, {
          preserveOrder: true,
          updateTotalPlanned: true,
        });
        await logAudit(
          db,
          req.user,
          'SMART_DELIVERY_CREATE',
          'delivery_sessions',
          session.id,
          `Created sample 6-devotee delivery session ${sessionCode}`
        );
        return res.status(201).json(evaluated);
      }

      const full = await fetchFullSession(db, session.id);
      await logAudit(
        db,
        req.user,
        'SMART_DELIVERY_CREATE',
        'delivery_sessions',
        session.id,
        `Created delivery session ${sessionCode}`
      );
      res.status(201).json(full);
    } catch (err) {
      next(err);
    }
  });

  // Get single session full state
  router.get('/sessions/:id', async (req, res, next) => {
    try {
      const full = await fetchFullSession(db, Number(req.params.id));
      if (!full) return res.status(404).json({ error: 'Delivery session not found' });
      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Update session metadata or GPS origin
  router.patch('/sessions/:id', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const { title, status, current_lat, current_lng, start_lat, start_lng, start_label } =
        req.body || {};

      const cur = await db.query('SELECT * FROM delivery_sessions WHERE id = $1', [
        sessionId,
      ]);
      if (cur.rows.length === 0) {
        return res.status(404).json({ error: 'Delivery session not found' });
      }

      const allowedStatus = ['draft', 'active', 'paused', 'completed'].includes(status)
        ? status
        : cur.rows[0].status;

      await db.query(
        `UPDATE delivery_sessions
            SET title = COALESCE($1, title),
                status = $2,
                current_lat = COALESCE($3, current_lat),
                current_lng = COALESCE($4, current_lng),
                start_lat = COALESCE($5, start_lat),
                start_lng = COALESCE($6, start_lng),
                start_label = COALESCE($7, start_label),
                updated_at = NOW()
          WHERE id = $8`,
        [
          title ? String(title).trim() : null,
          allowedStatus,
          Number.isFinite(Number(current_lat)) ? Number(current_lat) : null,
          Number.isFinite(Number(current_lng)) ? Number(current_lng) : null,
          Number.isFinite(Number(start_lat)) ? Number(start_lat) : null,
          Number.isFinite(Number(start_lng)) ? Number(start_lng) : null,
          start_label ? String(start_label).trim() : null,
          sessionId,
        ]
      );

      const full = await fetchFullSession(db, sessionId);
      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/sessions/:id', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const del = await db.query(
        'DELETE FROM delivery_sessions WHERE id = $1 RETURNING id, session_code',
        [sessionId]
      );
      if (del.rows.length === 0) {
        return res.status(404).json({ error: 'Delivery session not found' });
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Add a single devotee stop (with auto-geocoding if coordinates not supplied)
  router.post('/sessions/:id/stops', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const sessRes = await db.query('SELECT * FROM delivery_sessions WHERE id = $1', [
        sessionId,
      ]);
      if (sessRes.rows.length === 0) {
        return res.status(404).json({ error: 'Delivery session not found' });
      }

      const {
        devotee_name,
        phone,
        address,
        city = '',
        latitude = null,
        longitude = null,
        parcel_details = 'Prasadam & Spiritual Books',
        parcel_count = 1,
        special_instructions = '',
        devotee_id = null,
        parcel_id = null,
      } = req.body || {};

      if (!String(devotee_name || '').trim()) {
        return res.status(400).json({ error: 'Devotee name is required' });
      }
      if (!String(address || '').trim()) {
        return res.status(400).json({ error: 'Delivery address is required' });
      }

      let lat = Number.isFinite(Number(latitude)) && Number(latitude) !== 0 ? Number(latitude) : null;
      let lng = Number.isFinite(Number(longitude)) && Number(longitude) !== 0 ? Number(longitude) : null;
      let geocodeStatus = lat !== null && lng !== null ? 'manual' : 'pending';
      let formattedAddress = String(address).trim();

      if (lat === null || lng === null) {
        const geo = await geocodeAddress(address, city);
        if (geo) {
          lat = geo.latitude;
          lng = geo.longitude;
          geocodeStatus = 'geocoded';
          formattedAddress = geo.formattedAddress || formattedAddress;
        } else {
          geocodeStatus = 'failed';
        }
      }

      const maxSeqRes = await db.query(
        'SELECT COALESCE(MAX(sequence_order), 0)::int AS max_seq FROM delivery_stops WHERE session_id = $1',
        [sessionId]
      );
      const nextSeq = (maxSeqRes.rows[0]?.max_seq || 0) + 1;

      const ins = await db.query(
        `INSERT INTO delivery_stops
           (session_id, devotee_id, parcel_id, devotee_name, phone, address, city, latitude, longitude, geocode_status, formatted_address, parcel_details, parcel_count, special_instructions, status, sequence_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'pending', $15)
         RETURNING *`,
        [
          sessionId,
          devotee_id ? Number(devotee_id) : null,
          parcel_id ? Number(parcel_id) : null,
          String(devotee_name).trim(),
          String(phone || '').trim() || 'N/A',
          String(address).trim(),
          String(city || '').trim() || null,
          lat,
          lng,
          geocodeStatus,
          formattedAddress,
          String(parcel_details || 'Prasadam & Spiritual Books').trim(),
          Math.max(1, Number(parcel_count) || 1),
          String(special_instructions || '').trim() || null,
          nextSeq,
        ]
      );

      // Re-evaluate or re-optimize route when session is active/draft
      const session = sessRes.rows[0];
      const full = await recalculateSessionRoute(db, sessionId, {
        preserveOrder: session.status === 'draft',
        promoteFirst: session.status === 'active',
        updateTotalPlanned: session.status === 'draft',
      });

      res.status(201).json({ stop: ins.rows[0], ...full });
    } catch (err) {
      next(err);
    }
  });

  // Bulk add multiple devotee stops
  router.post('/sessions/:id/stops/bulk', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const sessRes = await db.query('SELECT * FROM delivery_sessions WHERE id = $1', [
        sessionId,
      ]);
      if (sessRes.rows.length === 0) {
        return res.status(404).json({ error: 'Delivery session not found' });
      }
      const items = Array.isArray(req.body?.stops) ? req.body.stops : [];
      if (items.length === 0) {
        return res.status(400).json({ error: 'Provide at least one devotee record.' });
      }

      const maxSeqRes = await db.query(
        'SELECT COALESCE(MAX(sequence_order), 0)::int AS max_seq FROM delivery_stops WHERE session_id = $1',
        [sessionId]
      );
      let nextSeq = (maxSeqRes.rows[0]?.max_seq || 0) + 1;

      const added = [];
      for (const item of items.slice(0, 60)) {
        const name = String(item.devotee_name || item.full_name || '').trim();
        const address = String(item.address || item.full_address || '').trim();
        if (!name || !address) continue;

        let lat =
          Number.isFinite(Number(item.latitude)) && Number(item.latitude) !== 0
            ? Number(item.latitude)
            : null;
        let lng =
          Number.isFinite(Number(item.longitude)) && Number(item.longitude) !== 0
            ? Number(item.longitude)
            : null;
        let geocodeStatus = lat !== null && lng !== null ? 'manual' : 'pending';
        let formattedAddress = address;

        if (lat === null || lng === null) {
          const geo = await geocodeAddress(address, item.city || item.town_city || '');
          if (geo) {
            lat = geo.latitude;
            lng = geo.longitude;
            geocodeStatus = 'geocoded';
            formattedAddress = geo.formattedAddress || address;
          } else {
            geocodeStatus = 'failed';
          }
        }

        const ins = await db.query(
          `INSERT INTO delivery_stops
             (session_id, devotee_id, parcel_id, devotee_name, phone, address, city, latitude, longitude, geocode_status, formatted_address, parcel_details, parcel_count, special_instructions, status, sequence_order)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'pending', $15)
           RETURNING *`,
          [
            sessionId,
            item.devotee_id ? Number(item.devotee_id) : null,
            item.parcel_id ? Number(item.parcel_id) : null,
            name,
            String(item.phone || item.contact_no || 'N/A').trim(),
            address,
            String(item.city || item.town_city || '').trim() || null,
            lat,
            lng,
            geocodeStatus,
            formattedAddress,
            String(item.parcel_details || 'Prasadam & Spiritual Books').trim(),
            Math.max(1, Number(item.parcel_count) || 1),
            String(item.special_instructions || '').trim() || null,
            nextSeq++,
          ]
        );
        added.push(ins.rows[0]);
      }

      const session = sessRes.rows[0];
      const full = await recalculateSessionRoute(db, sessionId, {
        preserveOrder: session.status === 'draft',
        promoteFirst: session.status === 'active',
        updateTotalPlanned: session.status === 'draft',
      });

      res.status(201).json({ addedCount: added.length, ...full });
    } catch (err) {
      next(err);
    }
  });

  // Search CMS devotees & pending local parcels to import into Smart Delivery
  router.get('/cms-candidates', async (req, res, next) => {
    try {
      const q = String(req.query.q || '').trim().toLowerCase();
      const [parcelRes, devoteeRes] = await Promise.all([
        db.query(`
          SELECT p.id AS parcel_id,
                 p.devotee_id,
                 p.parcel_code,
                 p.full_name,
                 p.contact_no,
                 p.town_city,
                 p.full_address,
                 p.parcel_category,
                 p.remarks,
                 dl.latitude,
                 dl.longitude
            FROM parcels p
            LEFT JOIN devotee_locations dl ON dl.devotee_id = p.devotee_id AND dl.failed = FALSE
           WHERE COALESCE(p.is_archived, FALSE) = FALSE
             AND p.gift_status <> 'none'
             AND p.workflow_status NOT IN ('Delivered', 'Returned', 'Failed')
           ORDER BY p.id DESC
           LIMIT 100
        `),
        db.query(`
          SELECT d.id AS devotee_id,
                 d.full_name,
                 COALESCE(d.contact_no::text, '') AS contact_no,
                 d.town_city,
                 d.full_address,
                 dl.latitude,
                 dl.longitude
            FROM devotee_data d
            LEFT JOIN devotee_locations dl ON dl.devotee_id = d.id AND dl.failed = FALSE
           WHERE d.deleted_at IS NULL
             AND COALESCE(d.full_address, '') <> ''
           ORDER BY d.id DESC
           LIMIT 120
        `),
      ]);

      const matches = (row) =>
        !q ||
        [row.full_name, row.contact_no, row.town_city, row.full_address, row.parcel_code]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);

      res.json({
        parcels: parcelRes.rows.filter(matches).slice(0, 40),
        devotees: devoteeRes.rows.filter(matches).slice(0, 40),
      });
    } catch (err) {
      next(err);
    }
  });

  // Edit a stop (devotee info, address, coordinates, parcel details, instructions)
  router.patch('/sessions/:id/stops/:stopId', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const stopId = Number(req.params.stopId);
      const curRes = await db.query(
        'SELECT * FROM delivery_stops WHERE id = $1 AND session_id = $2',
        [stopId, sessionId]
      );
      const cur = curRes.rows[0];
      if (!cur) return res.status(404).json({ error: 'Stop not found' });

      const {
        devotee_name,
        phone,
        address,
        city,
        latitude,
        longitude,
        parcel_details,
        parcel_count,
        special_instructions,
      } = req.body || {};

      const nextAddress = address !== undefined ? String(address).trim() : cur.address;
      const nextCity = city !== undefined ? String(city).trim() : cur.city || '';
      const coordsProvided =
        Number.isFinite(Number(latitude)) &&
        Number.isFinite(Number(longitude)) &&
        !(Number(latitude) === 0 && Number(longitude) === 0);

      let nextLat = cur.latitude;
      let nextLng = cur.longitude;
      let nextGeoStatus = cur.geocode_status;
      let nextFormatted = cur.formatted_address;

      if (coordsProvided) {
        nextLat = Number(latitude);
        nextLng = Number(longitude);
        nextGeoStatus = 'manual';
      } else if (nextAddress !== cur.address || nextCity !== (cur.city || '')) {
        const geo = await geocodeAddress(nextAddress, nextCity);
        if (geo) {
          nextLat = geo.latitude;
          nextLng = geo.longitude;
          nextGeoStatus = 'geocoded';
          nextFormatted = geo.formattedAddress || nextAddress;
        } else {
          nextGeoStatus = 'failed';
        }
      }

      await db.query(
        `UPDATE delivery_stops
            SET devotee_name = COALESCE($1, devotee_name),
                phone = COALESCE($2, phone),
                address = $3,
                city = $4,
                latitude = $5,
                longitude = $6,
                geocode_status = $7,
                formatted_address = $8,
                parcel_details = COALESCE($9, parcel_details),
                parcel_count = COALESCE($10, parcel_count),
                special_instructions = $11,
                updated_at = NOW()
          WHERE id = $12`,
        [
          devotee_name ? String(devotee_name).trim() : null,
          phone ? String(phone).trim() : null,
          nextAddress,
          nextCity || null,
          nextLat,
          nextLng,
          nextGeoStatus,
          nextFormatted,
          parcel_details ? String(parcel_details).trim() : null,
          Number.isFinite(Number(parcel_count)) ? Math.max(1, Number(parcel_count)) : null,
          special_instructions !== undefined
            ? String(special_instructions).trim() || null
            : cur.special_instructions,
          stopId,
        ]
      );

      const sessRes = await db.query('SELECT status FROM delivery_sessions WHERE id = $1', [
        sessionId,
      ]);
      const full = await recalculateSessionRoute(db, sessionId, {
        preserveOrder: sessRes.rows[0]?.status === 'draft',
        promoteFirst: sessRes.rows[0]?.status === 'active',
      });
      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Delete a stop and recalculate remaining route
  router.delete('/sessions/:id/stops/:stopId', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const stopId = Number(req.params.stopId);
      const del = await db.query(
        'DELETE FROM delivery_stops WHERE id = $1 AND session_id = $2 RETURNING id',
        [stopId, sessionId]
      );
      if (del.rows.length === 0) return res.status(404).json({ error: 'Stop not found' });

      const sessRes = await db.query('SELECT status FROM delivery_sessions WHERE id = $1', [
        sessionId,
      ]);
      const full = await recalculateSessionRoute(db, sessionId, {
        preserveOrder: sessRes.rows[0]?.status === 'draft',
        promoteFirst: sessRes.rows[0]?.status === 'active',
      });
      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Optimize route using real road distances + TSP solver
  router.post('/sessions/:id/optimize', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const { currentLat, currentLng } = req.body || {};
      const originOverride =
        hasValidCoords({ lat: currentLat, lng: currentLng })
          ? { lat: Number(currentLat), lng: Number(currentLng), label: 'Live GPS' }
          : null;

      if (originOverride) {
        await db.query(
          'UPDATE delivery_sessions SET current_lat = $1, current_lng = $2, updated_at = NOW() WHERE id = $3',
          [originOverride.lat, originOverride.lng, sessionId]
        );
      }

      const full = await recalculateSessionRoute(db, sessionId, {
        originOverride,
        preserveOrder: false,
        updateTotalPlanned: true,
      });
      if (!full) return res.status(404).json({ error: 'Delivery session not found' });

      await logDeliveryEvent(db, {
        sessionId,
        devoteeName: 'System Optimizer',
        address: `${full.stats.pendingCount} remaining stops`,
        status: 'reoptimized',
        notes: `Optimized via ${full.session.routing_provider} (${full.session.optimization_algorithm})`,
        actorName: req.user.name || req.user.username,
      });

      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Manual reorder of pending stops
  router.post('/sessions/:id/reorder', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const orderedStopIds = Array.isArray(req.body?.orderedStopIds)
        ? req.body.orderedStopIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
        : [];
      if (orderedStopIds.length === 0) {
        return res.status(400).json({ error: 'Provide orderedStopIds array' });
      }

      const stopsRes = await db.query(
        `SELECT id, status FROM delivery_stops
          WHERE session_id = $1 AND status IN ('pending', 'current')`,
        [sessionId]
      );
      const activeIds = new Set(stopsRes.rows.map((r) => r.id));
      let seq = 1000;
      for (const id of orderedStopIds) {
        if (activeIds.has(id)) {
          await db.query(
            `UPDATE delivery_stops
                SET sequence_order = $1,
                    is_manual_order = TRUE,
                    status = 'pending',
                    updated_at = NOW()
              WHERE id = $2 AND session_id = $3`,
            [seq++, id, sessionId]
          );
        }
      }

      const sessRes = await db.query('SELECT status FROM delivery_sessions WHERE id = $1', [
        sessionId,
      ]);
      const full = await recalculateSessionRoute(db, sessionId, {
        preserveOrder: true,
        promoteFirst: sessRes.rows[0]?.status === 'active',
      });
      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Start Delivery: optimizes if needed, activates session, promotes 1st stop to 'current'
  router.post('/sessions/:id/start', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const { currentLat, currentLng, optimizeFirst = true } = req.body || {};

      const sessRes = await db.query('SELECT * FROM delivery_sessions WHERE id = $1', [
        sessionId,
      ]);
      const session = sessRes.rows[0];
      if (!session) return res.status(404).json({ error: 'Delivery session not found' });

      const stopsCheck = await db.query(
        `SELECT COUNT(*)::int AS cnt FROM delivery_stops
          WHERE session_id = $1 AND status IN ('pending', 'current', 'skipped')`,
        [sessionId]
      );
      if ((stopsCheck.rows[0]?.cnt || 0) === 0) {
        return res
          .status(400)
          .json({ error: 'Add at least one pending devotee before starting delivery.' });
      }

      // If only skipped stops remain when starting/resuming, re-queue them as pending
      const pendingCheck = await db.query(
        `SELECT COUNT(*)::int AS cnt FROM delivery_stops
          WHERE session_id = $1 AND status IN ('pending', 'current')`,
        [sessionId]
      );
      if ((pendingCheck.rows[0]?.cnt || 0) === 0) {
        await db.query(
          `UPDATE delivery_stops SET status = 'pending', updated_at = NOW()
            WHERE session_id = $1 AND status = 'skipped'`,
          [sessionId]
        );
      }

      const originOverride =
        hasValidCoords({ lat: currentLat, lng: currentLng })
          ? { lat: Number(currentLat), lng: Number(currentLng), label: 'Live GPS' }
          : null;

      await db.query(
        `UPDATE delivery_sessions
            SET status = 'active',
                started_at = COALESCE(started_at, NOW()),
                current_lat = COALESCE($1, current_lat),
                current_lng = COALESCE($2, current_lng),
                updated_at = NOW()
          WHERE id = $3`,
        [
          originOverride ? originOverride.lat : null,
          originOverride ? originOverride.lng : null,
          sessionId,
        ]
      );

      const full = await recalculateSessionRoute(db, sessionId, {
        originOverride,
        preserveOrder: !optimizeFirst,
        promoteFirst: true,
        updateTotalPlanned: !session.started_at,
      });

      await logDeliveryEvent(db, {
        sessionId,
        stopId: full.currentStop?.id || null,
        devoteeName: full.currentStop?.devotee_name || session.title,
        address: full.currentStop?.address || session.start_label || '',
        parcelDetails: full.currentStop?.parcel_details || '',
        status: 'started',
        sequenceNumber: full.currentStop?.sequence_order || 1,
        notes: 'Delivery session started',
        actorName: req.user.name || req.user.username,
      });

      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Mark stop as delivered -> prevents duplicate, logs, updates covered distance, recalculates remaining route & auto-selects next stop
  router.post('/sessions/:id/stops/:stopId/deliver', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const stopId = Number(req.params.stopId);
      const { currentLat, currentLng, delivery_notes = '' } = req.body || {};

      const [sessRes, stopRes] = await Promise.all([
        db.query('SELECT * FROM delivery_sessions WHERE id = $1', [sessionId]),
        db.query('SELECT * FROM delivery_stops WHERE id = $1 AND session_id = $2', [
          stopId,
          sessionId,
        ]),
      ]);
      const session = sessRes.rows[0];
      const stop = stopRes.rows[0];
      if (!session || !stop) {
        return res.status(404).json({ error: 'Delivery stop or session not found' });
      }
      if (stop.status === 'delivered') {
        return res.status(409).json({
          error: `${stop.devotee_name}'s parcel is already marked as delivered.`,
        });
      }

      const deliveredLat = hasValidCoords({ lat: currentLat, lng: currentLng })
        ? Number(currentLat)
        : stop.latitude;
      const deliveredLng = hasValidCoords({ lat: currentLat, lng: currentLng })
        ? Number(currentLng)
        : stop.longitude;

      const legM = Number(stop.distance_from_prev_m) || 0;
      const nextCoveredM = (Number(session.covered_distance_m) || 0) + legM;

      await db.query(
        `UPDATE delivery_stops
            SET status = 'delivered',
                delivered_at = NOW(),
                delivered_lat = $1,
                delivered_lng = $2,
                delivery_notes = COALESCE(NULLIF($3, ''), delivery_notes),
                updated_at = NOW()
          WHERE id = $4`,
        [deliveredLat, deliveredLng, String(delivery_notes || '').trim(), stopId]
      );

      // Sync linked CMS parcel if this stop came from parcels table
      if (stop.parcel_id) {
        await db
          .query(
            `UPDATE parcels
                SET workflow_status = 'Delivered',
                    gift_status = 'delivered',
                    delivery_date = COALESCE(delivery_date, CURRENT_DATE),
                    updated_by = $1,
                    updated_by_name = $2,
                    updated_at = NOW()
              WHERE id = $3`,
            [req.user.id, req.user.name || req.user.username, stop.parcel_id]
          )
          .catch(() => {});
        invalidateDevoteeCache();
      }

      // Origin for recalculating remaining route: current GPS if valid, else this delivered stop's coordinates
      const nextOrigin = hasValidCoords({ lat: currentLat, lng: currentLng })
        ? { lat: Number(currentLat), lng: Number(currentLng), label: 'Live GPS' }
        : hasValidCoords(stop)
        ? { lat: Number(stop.latitude), lng: Number(stop.longitude), label: stop.devotee_name }
        : null;

      await db.query(
        `UPDATE delivery_sessions
            SET covered_distance_m = $1,
                last_delivered_lat = COALESCE($2, last_delivered_lat),
                last_delivered_lng = COALESCE($3, last_delivered_lng),
                current_lat = COALESCE($4, current_lat),
                current_lng = COALESCE($5, current_lng),
                updated_at = NOW()
          WHERE id = $6`,
        [
          nextCoveredM,
          stop.latitude,
          stop.longitude,
          nextOrigin ? nextOrigin.lat : null,
          nextOrigin ? nextOrigin.lng : null,
          sessionId,
        ]
      );

      await logDeliveryEvent(db, {
        sessionId,
        stopId,
        devoteeName: stop.devotee_name,
        address: stop.address,
        parcelDetails: stop.parcel_details,
        status: 'delivered',
        sequenceNumber: stop.sequence_order,
        distanceCoveredM: legM,
        notes: delivery_notes || 'Parcel delivered successfully',
        actorName: req.user.name || req.user.username,
      });

      // Check remaining pending vs skipped stops
      const remRes = await db.query(
        `SELECT
           COUNT(*) FILTER (WHERE status IN ('pending', 'current'))::int AS pending_cnt,
           COUNT(*) FILTER (WHERE status = 'skipped')::int AS skipped_cnt
         FROM delivery_stops WHERE session_id = $1`,
        [sessionId]
      );
      const pendingCnt = remRes.rows[0]?.pending_cnt || 0;
      const skippedCnt = remRes.rows[0]?.skipped_cnt || 0;

      if (pendingCnt === 0 && skippedCnt === 0) {
        await db.query(
          `UPDATE delivery_sessions
              SET status = 'completed',
                  completed_at = NOW(),
                  remaining_distance_m = 0,
                  remaining_duration_s = 0,
                  route_geometry = '[]'::jsonb,
                  updated_at = NOW()
            WHERE id = $1`,
          [sessionId]
        );
        const completedSession = await fetchFullSession(db, sessionId);
        return res.json(completedSession);
      }

      // Dynamically recalculate optimal route for all remaining pending stops!
      const updated = await recalculateSessionRoute(db, sessionId, {
        originOverride: nextOrigin,
        preserveOrder: false,
        promoteFirst: true,
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // Skip a stop temporarily (orange marker) -> recalculates remaining route & picks next best
  router.post('/sessions/:id/stops/:stopId/skip', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const stopId = Number(req.params.stopId);
      const { reason = 'Temporarily postponed', currentLat, currentLng } = req.body || {};

      const stopRes = await db.query(
        'SELECT * FROM delivery_stops WHERE id = $1 AND session_id = $2',
        [stopId, sessionId]
      );
      const stop = stopRes.rows[0];
      if (!stop) return res.status(404).json({ error: 'Stop not found' });
      if (stop.status === 'delivered') {
        return res.status(400).json({ error: 'Delivered stop cannot be skipped' });
      }

      await db.query(
        `UPDATE delivery_stops
            SET status = 'skipped',
                skipped_at = NOW(),
                delivery_notes = COALESCE(NULLIF($1, ''), delivery_notes),
                updated_at = NOW()
          WHERE id = $2`,
        [String(reason || '').trim(), stopId]
      );

      await logDeliveryEvent(db, {
        sessionId,
        stopId,
        devoteeName: stop.devotee_name,
        address: stop.address,
        parcelDetails: stop.parcel_details,
        status: 'skipped',
        sequenceNumber: stop.sequence_order,
        notes: reason,
        actorName: req.user.name || req.user.username,
      });

      const originOverride = hasValidCoords({ lat: currentLat, lng: currentLng })
        ? { lat: Number(currentLat), lng: Number(currentLng), label: 'Live GPS' }
        : null;

      const updated = await recalculateSessionRoute(db, sessionId, {
        originOverride,
        preserveOrder: false,
        promoteFirst: true,
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // Manually select another pending or skipped stop as the current destination
  router.post('/sessions/:id/stops/:stopId/select', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const stopId = Number(req.params.stopId);
      const { currentLat, currentLng } = req.body || {};

      const stopRes = await db.query(
        'SELECT * FROM delivery_stops WHERE id = $1 AND session_id = $2',
        [stopId, sessionId]
      );
      const stop = stopRes.rows[0];
      if (!stop) return res.status(404).json({ error: 'Stop not found' });
      if (stop.status === 'delivered') {
        return res.status(400).json({ error: 'Stop is already delivered' });
      }

      await db.query(
        `UPDATE delivery_stops
            SET status = 'pending',
                updated_at = NOW()
          WHERE session_id = $1 AND status = 'current'`,
        [sessionId]
      );
      await db.query(
        `UPDATE delivery_stops
            SET status = 'current',
                updated_at = NOW()
          WHERE id = $1`,
        [stopId]
      );

      const originOverride = hasValidCoords({ lat: currentLat, lng: currentLng })
        ? { lat: Number(currentLat), lng: Number(currentLng), label: 'Live GPS' }
        : null;

      const updated = await recalculateSessionRoute(db, sessionId, {
        originOverride,
        preserveOrder: false,
        pinnedFirstId: stopId,
        promoteFirst: true,
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // Re-queue all skipped stops back into pending & optimize
  router.post('/sessions/:id/requeue-skipped', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const { currentLat, currentLng } = req.body || {};
      await db.query(
        `UPDATE delivery_stops
            SET status = 'pending',
                updated_at = NOW()
          WHERE session_id = $1 AND status = 'skipped'`,
        [sessionId]
      );
      const originOverride = hasValidCoords({ lat: currentLat, lng: currentLng })
        ? { lat: Number(currentLat), lng: Number(currentLng), label: 'Live GPS' }
        : null;
      const updated = await recalculateSessionRoute(db, sessionId, {
        originOverride,
        preserveOrder: false,
        promoteFirst: true,
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // Recalculate remaining route from live GPS position
  router.post('/sessions/:id/recalculate', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const { currentLat, currentLng, preserveOrder = false } = req.body || {};
      const originOverride = hasValidCoords({ lat: currentLat, lng: currentLng })
        ? { lat: Number(currentLat), lng: Number(currentLng), label: 'Live GPS' }
        : null;

      if (originOverride) {
        await db.query(
          'UPDATE delivery_sessions SET current_lat = $1, current_lng = $2, updated_at = NOW() WHERE id = $3',
          [originOverride.lat, originOverride.lng, sessionId]
        );
      }

      const full = await recalculateSessionRoute(db, sessionId, {
        originOverride,
        preserveOrder: Boolean(preserveOrder),
        promoteFirst: true,
      });
      if (!full) return res.status(404).json({ error: 'Delivery session not found' });
      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Complete session explicitly
  router.post('/sessions/:id/complete', async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      await db.query(
        `UPDATE delivery_sessions
            SET status = 'completed',
                completed_at = COALESCE(completed_at, NOW()),
                remaining_distance_m = 0,
                remaining_duration_s = 0,
                route_geometry = '[]'::jsonb,
                updated_at = NOW()
          WHERE id = $1`,
        [sessionId]
      );
      const full = await fetchFullSession(db, sessionId);
      if (!full) return res.status(404).json({ error: 'Delivery session not found' });
      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Global delivery history (completed vs pending across sessions)
  router.get('/history', async (req, res, next) => {
    try {
      const statusFilter = String(req.query.status || 'all').toLowerCase();
      const sessionId = req.query.sessionId ? Number(req.query.sessionId) : null;

      const params = [];
      const where = [];
      if (['delivered', 'pending', 'current', 'skipped'].includes(statusFilter)) {
        if (statusFilter === 'pending') {
          where.push(`st.status IN ('pending', 'current')`);
        } else {
          params.push(statusFilter);
          where.push(`st.status = $${params.length}`);
        }
      }
      if (sessionId) {
        params.push(sessionId);
        where.push(`st.session_id = $${params.length}`);
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const result = await db.query(
        `SELECT st.*,
                s.session_code,
                s.title AS session_title,
                s.status AS session_status
           FROM delivery_stops st
           JOIN delivery_sessions s ON s.id = st.session_id
          ${whereSql}
          ORDER BY COALESCE(st.delivered_at, st.updated_at) DESC, st.sequence_order ASC
          LIMIT 300`,
        params
      );

      res.json({ records: result.rows });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createSmartDeliveryRoutes;
