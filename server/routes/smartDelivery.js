const express = require('express');
const { logAudit } = require('../db');
const { invalidateDevoteeCache } = require('../devoteeCache');
const { ensureSmartDeliverySchema } = require('../smartDeliveryMigration');
const {
  DEFAULT_ORIGIN,
  getGoogleMapsKey,
  hasValidCoords,
  haversineMeters,
  geocodeAddress,
  reverseGeocode,
  computeArrivalEstimates,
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
  const sessRes = await db.query('SELECT * FROM delivery_sessions WHERE id = $1', [sessionId]);
  const session = sessRes.rows[0];
  if (!session) return null;

  const stopsRes = await db.query(
    'SELECT * FROM delivery_stops WHERE session_id = $1 ORDER BY sequence_order ASC, id ASC',
    [sessionId]
  );
  const histRes = await db.query(
    'SELECT * FROM delivery_history_logs WHERE session_id = $1 ORDER BY event_at DESC, id DESC LIMIT 100',
    [sessionId]
  );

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

      await syncSessionToLinkedTrip(db, sessionId, null, null, 'In Progress');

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
        const linkedRes = await db
          .query(
            `UPDATE parcels
                SET workflow_status = 'Delivered',
                    gift_status = 'delivered',
                    delivery_date = COALESCE(delivery_date, CURRENT_DATE),
                    updated_by = $1,
                    updated_by_name = $2,
                    updated_at = NOW()
              WHERE id = $3
              RETURNING id, delivery_method`,
            [req.user.id, req.user.name || req.user.username, stop.parcel_id]
          )
          .catch(() => null);
        const linkedParcel = linkedRes?.rows?.[0];
        // Courier parcels continue into Prasadam Receipt Seva (Post-Calling).
        if (linkedParcel?.delivery_method === 'delhivery') {
          try {
            const { ensureCallingSchema } = require('../callingMigration');
            await ensureCallingSchema(db);
            await db.query(
              `INSERT INTO parcel_calling_entries
                 (parcel_id, source_module, source_record_id, calling_type, created_by, status, is_completed, source)
               VALUES ($1, 'Parcels', $1, 'Post-Calling', $2, 'Not Called', FALSE, 'Auto')
               ON CONFLICT (parcel_id, calling_type) DO NOTHING`,
              [stop.parcel_id, req.user.id]
            );
          } catch (err) {
            console.error('Auto post-calling warning:', err?.message);
          }
        }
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

      await syncSessionToLinkedTrip(db, sessionId, stop, 'Delivered', null);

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
        await syncSessionToLinkedTrip(db, sessionId, null, null, 'Completed');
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

      await syncSessionToLinkedTrip(db, sessionId, stop, 'Not Delivered', null);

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
      await syncSessionToLinkedTrip(db, sessionId, null, null, 'Completed');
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

  // =========================================================================
  // TRANSFERRED DEVOTEES POOL & AUTOMATED TRIP MANAGEMENT
  // =========================================================================

  async function runInTransaction(fn) {
    if (typeof db.connect !== 'function') {
      return fn(db);
    }
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  function getTripOriginPoint(trip, originOverride = null) {
    const ovLat = originOverride?.latitude ?? originOverride?.lat;
    const ovLng = originOverride?.longitude ?? originOverride?.lng;
    if (originOverride && hasValidCoords({ latitude: ovLat, longitude: ovLng })) {
      return {
        latitude: Number(ovLat),
        longitude: Number(ovLng),
        label: originOverride.label || trip?.start_label || DEFAULT_ORIGIN.label,
      };
    }
    if (trip && hasValidCoords({ latitude: trip.current_lat, longitude: trip.current_lng })) {
      return {
        latitude: Number(trip.current_lat),
        longitude: Number(trip.current_lng),
        label: trip.start_label || 'Current Location',
      };
    }
    if (
      trip &&
      hasValidCoords({ latitude: trip.last_delivered_lat, longitude: trip.last_delivered_lng })
    ) {
      return {
        latitude: Number(trip.last_delivered_lat),
        longitude: Number(trip.last_delivered_lng),
        label: trip.start_label || 'Last Delivered Stop',
      };
    }
    if (trip && hasValidCoords({ latitude: trip.start_lat, longitude: trip.start_lng })) {
      return {
        latitude: Number(trip.start_lat),
        longitude: Number(trip.start_lng),
        label: trip.start_label || DEFAULT_ORIGIN.label,
      };
    }
    return { ...DEFAULT_ORIGIN };
  }

  async function fetchFullSmartTrip(q, tripId) {
    const tripRes = await q.query(
      "SELECT *, TO_CHAR(trip_date, 'YYYY-MM-DD') AS trip_date_str FROM smart_delivery_trips WHERE id = $1",
      [tripId]
    );
    const trip = tripRes.rows[0];
    if (!trip) return null;

    const membersRes = await q.query(
      `SELECT td.*,
              t.parcel_code,
              t.devotee_code,
              t.area,
              t.sub_area,
              t.pin_code,
              t.parcel_category,
              t.occasion,
              t.whatsapp_no
         FROM smart_delivery_trip_devotees td
         LEFT JOIN smart_delivery_transfers t ON t.id = td.transfer_id
        WHERE td.trip_id = $1
        ORDER BY td.sequence_order ASC, td.id ASC`,
      [tripId]
    );
    const members = membersRes.rows;
    const nextDestination = members.find((m) => m.delivery_status === 'Pending') || null;
    return { trip, members, nextDestination };
  }

  async function recalculateSmartTripRoute(
    q,
    tripId,
    {
      preserveOrder = false,
      originOverride = null,
      requireRoadRouting = false,
      onlyPendingAfterStart = false,
      baseTimestamp = null,
    } = {}
  ) {
    const data = await fetchFullSmartTrip(q, tripId);
    if (!data) return null;
    const { trip, members } = data;

    if (members.length === 0) {
      await q.query(
        `UPDATE smart_delivery_trips
            SET total_devotees = 0,
                total_distance_m = 0,
                total_duration_s = 0,
                remaining_distance_m = 0,
                remaining_duration_s = 0,
                route_geometry = '[]'::jsonb,
                updated_at = NOW()
          WHERE id = $1`,
        [tripId]
      );
      return fetchFullSmartTrip(q, tripId);
    }

    const activeExecution = onlyPendingAfterStart || trip.status === 'In Progress';
    const doneStops = activeExecution
      ? members.filter((m) => m.delivery_status !== 'Pending')
      : [];
    const targetStops = activeExecution
      ? members.filter((m) => m.delivery_status === 'Pending')
      : members;

    const origin = getTripOriginPoint(trip, originOverride);

    if (targetStops.length === 0) {
      for (let i = 0; i < doneStops.length; i += 1) {
        await q.query(
          'UPDATE smart_delivery_trip_devotees SET sequence_order = $1, updated_at = NOW() WHERE id = $2',
          [i + 1, doneStops[i].id]
        );
      }
      await q.query(
        `UPDATE smart_delivery_trips
            SET total_devotees = $1,
                remaining_distance_m = 0,
                remaining_duration_s = 0,
                route_geometry = '[]'::jsonb,
                updated_at = NOW()
          WHERE id = $2`,
        [members.length, tripId]
      );
      return fetchFullSmartTrip(q, tripId);
    }

    const result = await computeOptimalOrEvaluatedRoute(origin, targetStops, {
      preserveOrder,
      requireRoadRouting,
    });

    if (!result.ok) {
      const err = new Error(result.routingError || 'Road routing service failed.');
      err.status = 502;
      err.code = 'ROUTING_API_FAILED';
      throw err;
    }

    const withEtas = computeArrivalEstimates(result.orderedStops, {
      startDateStr: trip.trip_date ? String(trip.trip_date).slice(0, 10) : null,
      scheduledTimeStr: trip.scheduled_time || '09:00',
      baseTimestamp: activeExecution ? baseTimestamp || Date.now() : baseTimestamp,
    });

    for (let i = 0; i < doneStops.length; i += 1) {
      await q.query(
        'UPDATE smart_delivery_trip_devotees SET sequence_order = $1, updated_at = NOW() WHERE id = $2',
        [i + 1, doneStops[i].id]
      );
    }

    for (let i = 0; i < withEtas.length; i += 1) {
      const m = withEtas[i];
      await q.query(
        `UPDATE smart_delivery_trip_devotees
            SET sequence_order = $1,
                distance_from_prev_m = $2,
                duration_from_prev_s = $3,
                estimated_arrival_at = $4,
                updated_at = NOW()
          WHERE id = $5`,
        [
          doneStops.length + i + 1,
          Number(m.distance_from_prev_m) || 0,
          Number(m.duration_from_prev_s) || 0,
          m.estimated_arrival_at || null,
          m.id,
        ]
      );
    }

    const remainingDist = Number(result.totalDistanceM) || 0;
    const remainingDur = Number(result.totalDurationS) || 0;
    const totalDist = activeExecution
      ? (Number(trip.covered_distance_m) || 0) + remainingDist
      : remainingDist;
    const totalDur = activeExecution
      ? Math.max(Number(trip.total_duration_s) || 0, remainingDur)
      : remainingDur;

    await q.query(
      `UPDATE smart_delivery_trips
          SET total_devotees = $1,
              total_distance_m = $2,
              total_duration_s = $3,
              remaining_distance_m = $4,
              remaining_duration_s = $5,
              routing_provider = $6,
              optimization_algorithm = $7,
              route_geometry = $8::jsonb,
              updated_at = NOW()
        WHERE id = $9`,
      [
        members.length,
        totalDist,
        totalDur,
        remainingDist,
        remainingDur,
        result.provider || 'osrm',
        result.algorithm || (preserveOrder ? 'manual' : 'held-karp'),
        JSON.stringify(result.geometry || []),
        tripId,
      ]
    );

    return fetchFullSmartTrip(q, tripId);
  }

  /**
   * Prepare selected devotee stops for preview or creation:
   * - Accepts transfer_ids (and optionally ordered_transfer_ids)
   * - Applies manual address/coord overrides
   * - Geocodes missing coordinates cleanly (never inventing coordinates)
   * - Returns resolved stops, unresolved stops, and duplicate active trip info
   */
  async function prepareTripStops(q, body = {}) {
    const {
      transfer_ids = [],
      parcel_ids = [],
      devotee_ids = [],
      ordered_transfer_ids = [],
      address_overrides = {},
      start_lat,
      start_lng,
      start_label,
    } = body;

    let ids = Array.isArray(transfer_ids)
      ? [...new Set(transfer_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
      : [];

    // Allow selecting directly from Local Seva parcels or Devotee Directory inside Trip Scheduler
    const parcelIds = Array.isArray(parcel_ids)
      ? [...new Set(parcel_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
      : [];
    if (parcelIds.length > 0) {
      const pRes = await q.query(
        `SELECT p.id AS parcel_id, p.devotee_id, p.parcel_code, p.devotee_code,
                COALESCE(NULLIF(p.full_name, ''), d.full_name) AS devotee_name,
                COALESCE(NULLIF(p.contact_no, ''), d.contact_no::text, '') AS phone,
                COALESCE(d.whatsapp_no::text, '') AS whatsapp_no,
                COALESCE(NULLIF(p.full_address, ''), d.full_address, '') AS address,
                COALESCE(NULLIF(p.town_city, ''), d.town_city, '') AS city,
                p.area, p.sub_area, p.pin_code, p.parcel_category, p.occasion, p.remarks,
                p.workflow_status, dl.latitude, dl.longitude
           FROM parcels p
           LEFT JOIN devotee_data d ON d.id = p.devotee_id
           LEFT JOIN devotee_locations dl ON dl.devotee_id = p.devotee_id AND dl.failed = FALSE
          WHERE p.id = ANY($1::int[]) AND COALESCE(p.is_archived, FALSE) = FALSE`,
        [parcelIds]
      );
      for (const row of pRes.rows) {
        const ex = await q.query(
          'SELECT id FROM smart_delivery_transfers WHERE parcel_id = $1 LIMIT 1',
          [row.parcel_id]
        );
        if (ex.rows[0]?.id) {
          ids.push(ex.rows[0].id);
        } else {
          const validCoords = hasValidCoords({ latitude: row.latitude, longitude: row.longitude });
          const ins = await q.query(
            `INSERT INTO smart_delivery_transfers
               (devotee_id, parcel_id, parcel_code, devotee_code, devotee_name, phone, whatsapp_no, address, city, area, sub_area, pin_code, latitude, longitude, geocode_status, parcel_category, occasion, delivery_notes, delivery_status)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
             ON CONFLICT (parcel_id) WHERE parcel_id IS NOT NULL DO NOTHING
             RETURNING id`,
            [
              row.devotee_id || null,
              row.parcel_id,
              row.parcel_code || null,
              row.devotee_code || null,
              String(row.devotee_name || 'Devotee').trim(),
              String(row.phone || '').trim() || null,
              String(row.whatsapp_no || '').trim() || null,
              String(row.address || row.city || '').trim(),
              String(row.city || '').trim() || null,
              row.area || null,
              row.sub_area || null,
              row.pin_code || null,
              validCoords ? Number(row.latitude) : null,
              validCoords ? Number(row.longitude) : null,
              validCoords ? 'geocoded' : 'pending',
              row.parcel_category || 'Regular Devotee Parcel',
              row.occasion || null,
              row.remarks || null,
              row.workflow_status === 'Delivered' ? 'Delivered' : 'Pending',
            ]
          );
          if (ins.rows[0]?.id) ids.push(ins.rows[0].id);
        }
      }
    }

    const devIds = Array.isArray(devotee_ids)
      ? [...new Set(devotee_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
      : [];
    if (devIds.length > 0) {
      const dRes = await q.query(
        `SELECT d.id AS devotee_id, d.devotee_id AS devotee_code, d.full_name AS devotee_name,
                COALESCE(d.contact_no::text, '') AS phone,
                COALESCE(d.whatsapp_no::text, '') AS whatsapp_no,
                COALESCE(d.full_address, '') AS address,
                COALESCE(d.town_city, '') AS city,
                dl.latitude, dl.longitude
           FROM devotee_data d
           LEFT JOIN devotee_locations dl ON dl.devotee_id = d.id AND dl.failed = FALSE
          WHERE d.id = ANY($1::int[]) AND d.deleted_at IS NULL`,
        [devIds]
      );
      for (const row of dRes.rows) {
        const ex = await q.query(
          'SELECT id FROM smart_delivery_transfers WHERE devotee_id = $1 AND parcel_id IS NULL LIMIT 1',
          [row.devotee_id]
        );
        if (ex.rows[0]?.id) {
          ids.push(ex.rows[0].id);
        } else {
          const validCoords = hasValidCoords({ latitude: row.latitude, longitude: row.longitude });
          const ins = await q.query(
            `INSERT INTO smart_delivery_transfers
               (devotee_id, devotee_code, devotee_name, phone, whatsapp_no, address, city, latitude, longitude, geocode_status, parcel_category, delivery_status)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Manual Devotee Delivery','Pending')
             RETURNING id`,
            [
              row.devotee_id,
              row.devotee_code || null,
              String(row.devotee_name || 'Devotee').trim(),
              String(row.phone || '').trim() || null,
              String(row.whatsapp_no || '').trim() || null,
              String(row.address || row.city || '').trim(),
              String(row.city || '').trim() || null,
              validCoords ? Number(row.latitude) : null,
              validCoords ? Number(row.longitude) : null,
              validCoords ? 'geocoded' : 'pending',
            ]
          );
          if (ins.rows[0]?.id) ids.push(ins.rows[0].id);
        }
      }
    }

    ids = [...new Set(ids)];

    const originValid = hasValidCoords({ latitude: start_lat, longitude: start_lng });
    const origin = originValid
      ? {
          latitude: Number(start_lat),
          longitude: Number(start_lng),
          label: String(start_label || '').trim() || 'Selected Starting Location',
        }
      : { ...DEFAULT_ORIGIN };

    if (ids.length === 0) {
      return { ids: [], stops: [], unresolvedStops: [], duplicateAssignments: [], origin };
    }

    const srcRes = await q.query(
      'SELECT * FROM smart_delivery_transfers WHERE id = ANY($1::int[])',
      [ids]
    );

    const byId = new Map(srcRes.rows.map((r) => [Number(r.id), r]));
    const orderSource =
      Array.isArray(ordered_transfer_ids) && ordered_transfer_ids.length > 0
        ? ordered_transfer_ids.map(Number).filter((id) => byId.has(id))
        : ids.filter((id) => byId.has(id));
    for (const id of ids) {
      if (byId.has(id) && !orderSource.includes(id)) orderSource.push(id);
    }

    const dupRes = await q.query(
      `SELECT td.transfer_id, td.devotee_name, t.id AS trip_id, t.trip_code, t.trip_name, t.status AS trip_status
         FROM smart_delivery_trip_devotees td
         JOIN smart_delivery_trips t ON t.id = td.trip_id
        WHERE td.transfer_id = ANY($1::int[])
          AND t.status IN ('Planned', 'In Progress')
          AND td.delivery_status = 'Pending'`,
      [orderSource]
    );

    const preparedStops = [];
    const unresolvedStops = [];

    for (const tid of orderSource) {
      const row = { ...byId.get(tid) };
      const override = address_overrides?.[String(tid)] || address_overrides?.[tid] || null;
      let updatedInDb = false;

      if (override) {
        if (override.address !== undefined) row.address = String(override.address).trim();
        if (override.city !== undefined) row.city = String(override.city).trim() || null;
        if (hasValidCoords({ latitude: override.latitude, longitude: override.longitude })) {
          row.latitude = Number(override.latitude);
          row.longitude = Number(override.longitude);
          row.geocode_status = 'manual';
          updatedInDb = true;
        } else if (override.address !== undefined) {
          // Force re-geocode when address text changed without manual pin
          row.latitude = null;
          row.longitude = null;
          row.geocode_status = 'pending';
        }
      }

      const rawAddr = String(row.address || '').trim();
      if (!hasValidCoords(row)) {
        if (!rawAddr || /^address not specified$/i.test(rawAddr)) {
          row.geocode_status = 'failed';
          row.geocode_error = 'Missing delivery address.';
          await q.query(
            "UPDATE smart_delivery_transfers SET geocode_status = 'failed', updated_at = NOW() WHERE id = $1",
            [row.id]
          );
          unresolvedStops.push(row);
        } else {
          const geo = await geocodeAddress(rawAddr, row.city || '');
          if (geo && hasValidCoords(geo)) {
            row.latitude = geo.latitude;
            row.longitude = geo.longitude;
            row.geocode_status = 'geocoded';
            row.geocode_provider = geo.provider;
            updatedInDb = true;
          } else {
            row.geocode_status = 'failed';
            row.geocode_error = `Could not resolve "${rawAddr}" to valid coordinates.`;
            await q.query(
              "UPDATE smart_delivery_transfers SET geocode_status = 'failed', updated_at = NOW() WHERE id = $1",
              [row.id]
            );
            unresolvedStops.push(row);
          }
        }
      }

      if (updatedInDb) {
        await q.query(
          `UPDATE smart_delivery_transfers
              SET address = $1,
                  city = $2,
                  latitude = $3,
                  longitude = $4,
                  geocode_status = $5,
                  updated_at = NOW()
            WHERE id = $6`,
          [row.address, row.city || null, row.latitude, row.longitude, row.geocode_status, row.id]
        );
        if (row.devotee_id && hasValidCoords(row)) {
          await q
            .query(
              `INSERT INTO devotee_locations (devotee_id, latitude, longitude, display_name, failed, source_address, geocoded_at)
               VALUES ($1, $2, $3, $4, FALSE, $5, NOW())
               ON CONFLICT (devotee_id) DO UPDATE SET
                 latitude = EXCLUDED.latitude,
                 longitude = EXCLUDED.longitude,
                 display_name = EXCLUDED.display_name,
                 failed = FALSE,
                 geocoded_at = NOW()`,
              [row.devotee_id, row.latitude, row.longitude, row.address, `${row.address}||${row.city || ''}`]
            )
            .catch(() => {});
        }
      }

      preparedStops.push(row);
    }

    return {
      ids: orderSource,
      stops: preparedStops,
      unresolvedStops,
      duplicateAssignments: dupRes.rows,
      origin,
    };
  }

  // List transferred devotees for Smart Delivery Dashboard
  router.get('/transfers', async (_req, res, next) => {
    try {
      const result = await db.query(`
        SELECT t.*,
               latest_trip.trip_id,
               latest_trip.trip_code,
               latest_trip.trip_name,
               latest_trip.trip_status
          FROM smart_delivery_transfers t
          LEFT JOIN LATERAL (
            SELECT tr.id AS trip_id,
                   tr.trip_code,
                   tr.trip_name,
                   tr.status AS trip_status
              FROM smart_delivery_trip_devotees td
              JOIN smart_delivery_trips tr ON tr.id = td.trip_id
             WHERE td.transfer_id = t.id
             ORDER BY td.id DESC
             LIMIT 1
          ) latest_trip ON TRUE
         ORDER BY t.transferred_at DESC, t.id DESC
      `);
      res.json({ transfers: result.rows });
    } catch (err) {
      next(err);
    }
  });

  // Transfer devotees from Local Seva (parcels) or Devotee Directory into Smart Delivery
  router.post('/transfers', async (req, res, next) => {
    try {
      const parcelIds = Array.isArray(req.body?.parcel_ids)
        ? [...new Set(req.body.parcel_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
        : [];
      const devoteeIds = Array.isArray(req.body?.devotee_ids)
        ? [...new Set(req.body.devotee_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
        : [];

      if (parcelIds.length === 0 && devoteeIds.length === 0) {
        return res.status(400).json({ error: 'Select at least one devotee to transfer.' });
      }

      let transferredCount = 0;
      let skippedDuplicates = 0;
      const transferred = [];

      if (parcelIds.length > 0) {
        const srcRes = await db.query(
          `SELECT p.id AS parcel_id,
                  p.devotee_id,
                  p.parcel_code,
                  p.devotee_code,
                  COALESCE(NULLIF(p.full_name, ''), d.full_name) AS devotee_name,
                  COALESCE(NULLIF(p.contact_no, ''), d.contact_no::text, '') AS phone,
                  COALESCE(d.whatsapp_no::text, '') AS whatsapp_no,
                  COALESCE(NULLIF(p.full_address, ''), d.full_address, '') AS address,
                  COALESCE(NULLIF(p.town_city, ''), d.town_city, '') AS city,
                  p.area,
                  p.sub_area,
                  p.pin_code,
                  p.parcel_category,
                  p.occasion,
                  p.remarks,
                  p.workflow_status,
                  dl.latitude,
                  dl.longitude
             FROM parcels p
             LEFT JOIN devotee_data d ON d.id = p.devotee_id
             LEFT JOIN devotee_locations dl ON dl.devotee_id = p.devotee_id AND dl.failed = FALSE
            WHERE p.id = ANY($1::int[]) AND COALESCE(p.is_archived, FALSE) = FALSE`,
          [parcelIds]
        );

        const existingRes = await db.query(
          'SELECT parcel_id FROM smart_delivery_transfers WHERE parcel_id = ANY($1::int[])',
          [parcelIds]
        );
        const existingParcelSet = new Set(existingRes.rows.map((r) => Number(r.parcel_id)));

        for (const row of srcRes.rows) {
          if (existingParcelSet.has(Number(row.parcel_id))) {
            skippedDuplicates += 1;
            continue;
          }
          const hasCoords = hasValidCoords({
            latitude: row.latitude,
            longitude: row.longitude,
          });
          const lat = hasCoords ? Number(row.latitude) : null;
          const lng = hasCoords ? Number(row.longitude) : null;
          const geoStatus = hasCoords ? 'geocoded' : 'pending';
          const deliveryStatus =
            row.workflow_status === 'Delivered'
              ? 'Delivered'
              : row.workflow_status === 'Failed' || row.workflow_status === 'Returned'
              ? 'Not Delivered'
              : 'Pending';

          const ins = await db.query(
            `INSERT INTO smart_delivery_transfers
               (devotee_id, parcel_id, parcel_code, devotee_code, devotee_name, phone, whatsapp_no, address, city, area, sub_area, pin_code, latitude, longitude, geocode_status, parcel_category, occasion, delivery_notes, delivery_status, transferred_by, transferred_by_name)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
             ON CONFLICT (parcel_id) WHERE parcel_id IS NOT NULL DO NOTHING
             RETURNING *`,
            [
              row.devotee_id || null,
              row.parcel_id,
              row.parcel_code || null,
              row.devotee_code || null,
              String(row.devotee_name || 'Devotee').trim(),
              String(row.phone || '').trim() || null,
              String(row.whatsapp_no || '').trim() || null,
              String(row.address || row.city || 'Address not specified').trim(),
              String(row.city || '').trim() || null,
              row.area || null,
              row.sub_area || null,
              row.pin_code || null,
              lat,
              lng,
              geoStatus,
              row.parcel_category || 'Regular Devotee Parcel',
              row.occasion || null,
              row.remarks || null,
              deliveryStatus,
              req.user.id,
              req.user.name || req.user.username,
            ]
          );

          if (ins.rows.length > 0) {
            transferredCount += 1;
            transferred.push(ins.rows[0]);
          } else {
            skippedDuplicates += 1;
          }
        }
      }

      if (devoteeIds.length > 0) {
        const devRes = await db.query(
          `SELECT d.id AS devotee_id,
                  d.devotee_id AS devotee_code,
                  d.full_name AS devotee_name,
                  COALESCE(d.contact_no::text, '') AS phone,
                  COALESCE(d.whatsapp_no::text, '') AS whatsapp_no,
                  COALESCE(d.full_address, '') AS address,
                  COALESCE(d.town_city, '') AS city,
                  dl.latitude,
                  dl.longitude
             FROM devotee_data d
             LEFT JOIN devotee_locations dl ON dl.devotee_id = d.id AND dl.failed = FALSE
            WHERE d.id = ANY($1::int[]) AND d.deleted_at IS NULL`,
          [devoteeIds]
        );

        const existingDevRes = await db.query(
          'SELECT devotee_id FROM smart_delivery_transfers WHERE parcel_id IS NULL AND devotee_id = ANY($1::int[])',
          [devoteeIds]
        );
        const existingDevSet = new Set(existingDevRes.rows.map((r) => Number(r.devotee_id)));

        for (const row of devRes.rows) {
          if (existingDevSet.has(Number(row.devotee_id))) {
            skippedDuplicates += 1;
            continue;
          }
          const hasCoords = hasValidCoords({
            latitude: row.latitude,
            longitude: row.longitude,
          });
          const ins = await db.query(
            `INSERT INTO smart_delivery_transfers
               (devotee_id, devotee_code, devotee_name, phone, whatsapp_no, address, city, latitude, longitude, geocode_status, parcel_category, delivery_status, transferred_by, transferred_by_name)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Home Delivery', 'Pending', $11, $12)
             ON CONFLICT (devotee_id) WHERE parcel_id IS NULL AND devotee_id IS NOT NULL DO NOTHING
             RETURNING *`,
            [
              row.devotee_id,
              row.devotee_code || null,
              String(row.devotee_name || 'Devotee').trim(),
              String(row.phone || '').trim() || null,
              String(row.whatsapp_no || '').trim() || null,
              String(row.address || row.city || 'Address not specified').trim(),
              String(row.city || '').trim() || null,
              hasCoords ? Number(row.latitude) : null,
              hasCoords ? Number(row.longitude) : null,
              hasCoords ? 'geocoded' : 'pending',
              req.user.id,
              req.user.name || req.user.username,
            ]
          );
          if (ins.rows.length > 0) {
            transferredCount += 1;
            transferred.push(ins.rows[0]);
          } else {
            skippedDuplicates += 1;
          }
        }
      }

      await logAudit(
        db,
        req.user,
        'SMART_DELIVERY_TRANSFER',
        'smart_delivery_transfers',
        transferred[0]?.id || null,
        `Transferred ${transferredCount} devotee(s) to Smart Delivery (${skippedDuplicates} duplicate(s) skipped)`
      );

      res.status(201).json({
        transferredCount,
        skippedDuplicates,
        transfers: transferred,
      });
    } catch (err) {
      next(err);
    }
  });

  // Update a transferred devotee's address, coordinates (manual correction), or status
  router.patch('/transfers/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const curRes = await db.query(
        'SELECT * FROM smart_delivery_transfers WHERE id = $1',
        [id]
      );
      const cur = curRes.rows[0];
      if (!cur) return res.status(404).json({ error: 'Transferred record not found' });

      const {
        address,
        city,
        latitude,
        longitude,
        delivery_status,
        delivery_notes,
        geocode = false,
      } = req.body || {};

      const nextAddress = address !== undefined ? String(address).trim() : cur.address;
      const nextCity = city !== undefined ? String(city).trim() : cur.city || '';
      let nextLat = cur.latitude;
      let nextLng = cur.longitude;
      let nextGeoStatus = cur.geocode_status;

      if (hasValidCoords({ latitude, longitude })) {
        nextLat = Number(latitude);
        nextLng = Number(longitude);
        nextGeoStatus = 'manual';
      } else if (geocode) {
        const geo = await geocodeAddress(nextAddress, nextCity);
        if (geo) {
          nextLat = geo.latitude;
          nextLng = geo.longitude;
          nextGeoStatus = 'geocoded';
        } else {
          nextLat = null;
          nextLng = null;
          nextGeoStatus = 'failed';
        }
      }

      const nextStatus = ['Pending', 'Delivered', 'Not Delivered'].includes(delivery_status)
        ? delivery_status
        : cur.delivery_status;

      const upd = await db.query(
        `UPDATE smart_delivery_transfers
            SET address = $1,
                city = $2,
                latitude = $3,
                longitude = $4,
                geocode_status = $5,
                delivery_status = $6,
                delivery_notes = COALESCE($7, delivery_notes),
                updated_at = NOW()
          WHERE id = $8
          RETURNING *`,
        [
          nextAddress,
          nextCity || null,
          nextLat,
          nextLng,
          nextGeoStatus,
          nextStatus,
          delivery_notes !== undefined ? String(delivery_notes).trim() : null,
          id,
        ]
      );

      // Persist verified/manual pin back to devotee_locations if devotee_id is known
      if (cur.devotee_id && hasValidCoords({ latitude: nextLat, longitude: nextLng })) {
        await db
          .query(
            `INSERT INTO devotee_locations (devotee_id, latitude, longitude, display_name, failed, source_address, geocoded_at)
             VALUES ($1, $2, $3, $4, FALSE, $5, NOW())
             ON CONFLICT (devotee_id) DO UPDATE SET
               latitude = EXCLUDED.latitude,
               longitude = EXCLUDED.longitude,
               display_name = EXCLUDED.display_name,
               failed = FALSE,
               geocoded_at = NOW()`,
            [cur.devotee_id, nextLat, nextLng, nextAddress, `${nextAddress}||${nextCity}`]
          )
          .catch(() => {});
      }

      // Sync to any trip member rows referencing this transfer
      await db.query(
        `UPDATE smart_delivery_trip_devotees
            SET address = $1,
                city = $2,
                latitude = $3,
                longitude = $4,
                geocode_status = $5,
                delivery_status = $6,
                updated_at = NOW()
          WHERE transfer_id = $7`,
        [nextAddress, nextCity || null, nextLat, nextLng, nextGeoStatus, nextStatus, id]
      );

      res.json({ transfer: upd.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  // Remove a record from Smart Delivery transferred pool (never deletes Local Seva or Devotee Directory)
  router.delete('/transfers/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const del = await db.query(
        'DELETE FROM smart_delivery_transfers WHERE id = $1 RETURNING id',
        [id]
      );
      if (del.rows.length === 0) {
        return res.status(404).json({ error: 'Transferred record not found' });
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Bulk delete selected records from Smart Delivery transferred queue (never deletes original Parcel/Devotee records)
  router.post('/transfers/bulk-delete', async (req, res, next) => {
    try {
      const ids = Array.isArray(req.body?.ids)
        ? [...new Set(req.body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
        : [];
      if (ids.length === 0) {
        return res.status(400).json({ error: 'Select one or more devotees to delete.' });
      }
      const del = await db.query(
        'DELETE FROM smart_delivery_transfers WHERE id = ANY($1::int[]) RETURNING id',
        [ids]
      );
      res.json({ ok: true, deletedCount: del.rowCount || 0 });
    } catch (err) {
      next(err);
    }
  });

  // Sync delivery session updates back into linked Smart Delivery Trip Lots & Transfers
  async function syncSessionToLinkedTrip(
    q,
    sessionId,
    stop = null,
    nextDeliveryStatus = null,
    tripStatusOverride = null
  ) {
    try {
      const tripRes = await q.query(
        'SELECT id, status FROM smart_delivery_trips WHERE session_id = $1',
        [sessionId]
      );
      if (tripRes.rows.length === 0) return;

      const tripIds = tripRes.rows.map((r) => r.id);
      if (stop && nextDeliveryStatus) {
        for (const tid of tripIds) {
          await q.query(
            `UPDATE smart_delivery_trip_devotees
                SET delivery_status = $1,
                    delivery_notes = COALESCE(NULLIF($2, ''), delivery_notes),
                    delivered_at = CASE WHEN $1 = 'Delivered' THEN COALESCE(delivered_at, NOW()) ELSE NULL END,
                    updated_at = NOW()
              WHERE trip_id = $3
                AND (
                  (parcel_id IS NOT NULL AND parcel_id = $4)
                  OR (devotee_id IS NOT NULL AND devotee_id = $5)
                  OR LOWER(devotee_name) = LOWER($6)
                )`,
            [
              nextDeliveryStatus,
              stop.delivery_notes || '',
              tid,
              stop.parcel_id || -1,
              stop.devotee_id || -1,
              stop.devotee_name || '',
            ]
          );
        }

        if (stop.parcel_id || stop.devotee_id) {
          await q.query(
            `UPDATE smart_delivery_transfers
                SET delivery_status = $1,
                    updated_at = NOW()
              WHERE (parcel_id IS NOT NULL AND parcel_id = $2)
                 OR (parcel_id IS NULL AND devotee_id IS NOT NULL AND devotee_id = $3)`,
            [nextDeliveryStatus, stop.parcel_id || -1, stop.devotee_id || -1]
          );
        }
      }

      if (tripStatusOverride) {
        for (const tid of tripIds) {
          await q.query(
            `UPDATE smart_delivery_trips
                SET status = $1,
                    started_at = CASE WHEN $1 = 'In Progress' THEN COALESCE(started_at, NOW()) ELSE started_at END,
                    completed_at = CASE WHEN $1 = 'Completed' THEN COALESCE(completed_at, NOW()) ELSE completed_at END,
                    updated_at = NOW()
              WHERE id = $2`,
            [tripStatusOverride, tid]
          );
        }
      }
    } catch (err) {
      console.error('syncSessionToLinkedTrip warning:', err?.message);
    }
  }

  // List all automated Smart Delivery trips
  router.get('/trips', async (_req, res, next) => {
    try {
      const result = await db.query(`
        SELECT t.*,
               TO_CHAR(t.trip_date, 'YYYY-MM-DD') AS trip_date_str,
               COUNT(td.id)::int AS member_count,
               COUNT(td.id) FILTER (WHERE td.delivery_status = 'Delivered')::int AS delivered_count,
               COUNT(td.id) FILTER (WHERE td.delivery_status = 'Pending')::int AS pending_count,
               COUNT(td.id) FILTER (WHERE td.delivery_status = 'Not Delivered')::int AS not_delivered_count
          FROM smart_delivery_trips t
          LEFT JOIN smart_delivery_trip_devotees td ON td.trip_id = t.id
         GROUP BY t.id
         ORDER BY
           CASE t.status WHEN 'In Progress' THEN 0 WHEN 'Planned' THEN 1 ELSE 2 END,
           t.trip_date DESC,
           t.id DESC
      `);
      res.json({ trips: result.rows });
    } catch (err) {
      next(err);
    }
  });

  // Lot-wise Delivery History & Date-wise Trips Summary across all Trips/Lots
  router.get('/trips/lot-history', async (req, res, next) => {
    try {
      const { dateFrom, dateTo } = req.query || {};
      const where = [];
      const params = [];
      if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(String(dateFrom))) {
        params.push(String(dateFrom));
        where.push(`t.trip_date >= $${params.length}::date`);
      }
      if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(String(dateTo))) {
        params.push(String(dateTo));
        where.push(`t.trip_date <= $${params.length}::date`);
      }
      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

      const tripsRes = await db.query(
        `SELECT t.*,
                TO_CHAR(t.trip_date, 'YYYY-MM-DD') AS trip_date_str,
                COUNT(td.id)::int AS member_count,
                COUNT(td.id) FILTER (WHERE td.delivery_status = 'Delivered')::int AS delivered_count,
                COUNT(td.id) FILTER (WHERE td.delivery_status = 'Pending')::int AS pending_count,
                COUNT(td.id) FILTER (WHERE td.delivery_status = 'Not Delivered')::int AS not_delivered_count
           FROM smart_delivery_trips t
           LEFT JOIN smart_delivery_trip_devotees td ON td.trip_id = t.id
          ${whereSql}
          GROUP BY t.id
          ORDER BY t.trip_date DESC, t.id DESC`,
        params
      );

      const lots = tripsRes.rows;
      const tripIds = lots.map((l) => l.id);
      let membersByTrip = new Map();

      if (tripIds.length > 0) {
        const memRes = await db.query(
          `SELECT td.*,
                  t.parcel_code,
                  t.devotee_code,
                  t.parcel_category
             FROM smart_delivery_trip_devotees td
             LEFT JOIN smart_delivery_transfers t ON t.id = td.transfer_id
            WHERE td.trip_id = ANY($1::int[])
            ORDER BY td.trip_id ASC, td.sequence_order ASC, td.id ASC`,
          [tripIds]
        );
        for (const row of memRes.rows) {
          if (!membersByTrip.has(row.trip_id)) membersByTrip.set(row.trip_id, []);
          membersByTrip.get(row.trip_id).push(row);
        }
      }

      const dayMap = new Map();
      const enrichedLots = lots.map((lot) => {
        const dateKey =
          lot.trip_date_str ||
          (lot.trip_date instanceof Date
            ? lot.trip_date.toISOString().slice(0, 10)
            : String(lot.trip_date || '').slice(0, 10));
        const lotMembers = membersByTrip.get(lot.id) || [];
        const item = {
          ...lot,
          trip_date_str: dateKey,
          members: lotMembers,
        };

        if (!dayMap.has(dateKey)) {
          dayMap.set(dateKey, {
            date: dateKey,
            trip_count: 0,
            total_devotees: 0,
            delivered_count: 0,
            pending_count: 0,
            not_delivered_count: 0,
            total_distance_m: 0,
            trips: [],
          });
        }
        const agg = dayMap.get(dateKey);
        agg.trip_count += 1;
        agg.total_devotees += Number(lot.member_count || lot.total_devotees || 0);
        agg.delivered_count += Number(lot.delivered_count || 0);
        agg.pending_count += Number(lot.pending_count || 0);
        agg.not_delivered_count += Number(lot.not_delivered_count || 0);
        agg.total_distance_m += Number(lot.total_distance_m || 0);
        agg.trips.push({
          id: lot.id,
          trip_code: lot.trip_code,
          trip_name: lot.trip_name,
          status: lot.status,
          member_count: Number(lot.member_count || 0),
          delivered_count: Number(lot.delivered_count || 0),
          total_distance_m: Number(lot.total_distance_m || 0),
        });

        return item;
      });

      const dailySummary = Array.from(dayMap.values()).sort((a, b) =>
        b.date.localeCompare(a.date)
      );

      res.json({ lots: enrichedLots, dailySummary });
    } catch (err) {
      next(err);
    }
  });

  // Preview & Optimize Trip Route before saving in DB (resolves coords, computes road route & ETAs)
  router.post('/trips/preview', async (req, res, next) => {
    try {
      const {
        trip_date,
        scheduled_time = '09:00',
        preserve_order = false,
        require_road_routing = true,
      } = req.body || {};

      const prepared = await prepareTripStops(db, req.body || {});
      if (prepared.ids.length === 0 || prepared.stops.length === 0) {
        return res.status(400).json({
          error: 'Select at least one devotee to calculate a delivery route.',
          code: 'EMPTY_SELECTION',
        });
      }

      const dateStr =
        String(trip_date || '').trim() || new Date().toISOString().slice(0, 10);
      const timeStr = String(scheduled_time || '09:00').trim() || '09:00';

      const resolvedStops = prepared.stops.filter((s) => hasValidCoords(s));
      let orderedStops = [];
      let totalDistanceM = 0;
      let totalDurationS = 0;
      let routeGeometry = [];
      let routingProvider = 'none';
      let optimizationAlgorithm = 'none';
      let routingWarnings = [];

      if (resolvedStops.length > 0) {
        const routeRes = await computeOptimalOrEvaluatedRoute(
          prepared.origin,
          resolvedStops,
          {
            preserveOrder: Boolean(preserve_order),
            requireRoadRouting: Boolean(require_road_routing),
          }
        );

        if (!routeRes.ok) {
          return res.status(502).json({
            error:
              routeRes.routingError ||
              'Road routing service failed to calculate driving distances.',
            code: 'ROUTING_API_FAILED',
            origin: prepared.origin,
            unresolvedStops: prepared.unresolvedStops,
            duplicateAssignments: prepared.duplicateAssignments,
          });
        }

        orderedStops = computeArrivalEstimates(routeRes.orderedStops, {
          startDateStr: dateStr,
          scheduledTimeStr: timeStr,
        });
        totalDistanceM = routeRes.totalDistanceM;
        totalDurationS = routeRes.totalDurationS;
        routeGeometry = routeRes.geometry;
        routingProvider = routeRes.provider;
        optimizationAlgorithm = routeRes.algorithm;
        routingWarnings = routeRes.warnings || [];
      }

      res.json({
        origin: prepared.origin,
        tripDate: dateStr,
        scheduledTime: timeStr,
        totalSelected: prepared.stops.length,
        resolvedCount: orderedStops.length,
        unresolvedStops: prepared.unresolvedStops,
        orderedStops,
        totalDistanceM,
        totalDurationS,
        routeGeometry,
        routingProvider,
        optimizationAlgorithm,
        transferIds: prepared.ids,
        duplicateAssignments: prepared.duplicateAssignments,
        warnings: [
          ...routingWarnings,
          ...(prepared.unresolvedStops.length > 0
            ? [
                `${prepared.unresolvedStops.length} selected devotee address(es) could not be geocoded and need correction before scheduling.`,
              ]
            : []),
          ...(prepared.duplicateAssignments.length > 0
            ? [
                `${prepared.duplicateAssignments.length} devotee(s) are already pending in an active trip.`,
              ]
            : []),
        ],
      });
    } catch (err) {
      next(err);
    }
  });

  async function createAutoSessionFromTrip(q, trip, members, user) {
    if (trip.session_id) {
      const existing = await fetchFullSession(q, trip.session_id);
      if (existing) return existing;
    }

    const startLat = hasValidCoords({ latitude: trip.start_lat, longitude: trip.start_lng })
      ? Number(trip.start_lat)
      : DEFAULT_ORIGIN.lat;
    const startLng = hasValidCoords({ latitude: trip.start_lat, longitude: trip.start_lng })
      ? Number(trip.start_lng)
      : DEFAULT_ORIGIN.lng;
    const startLabel = trip.start_label || DEFAULT_ORIGIN.label;

    const sessRes = await q.query(
      `INSERT INTO delivery_sessions
         (title, status, volunteer_id, volunteer_name, start_lat, start_lng, start_label,
          current_lat, current_lng, total_distance_m, remaining_distance_m, remaining_duration_s,
          routing_provider, optimization_algorithm, route_geometry, created_by, created_by_name)
       VALUES ($1,'draft',$2,$3,$4,$5,$6,$4,$5,$7,$8,$9,$10,$11,$12::jsonb,$2,$3)
       RETURNING *`,
      [
        trip.trip_name || `Smart Delivery (${String(trip.trip_date || '').slice(0, 10)})`,
        user?.id || null,
        user?.name || user?.username || null,
        startLat,
        startLng,
        startLabel,
        Number(trip.total_distance_m) || 0,
        Number(trip.remaining_distance_m ?? trip.total_distance_m) || 0,
        Number(trip.remaining_duration_s ?? trip.total_duration_s) || 0,
        trip.routing_provider || 'osrm',
        trip.optimization_algorithm || 'held-karp',
        JSON.stringify(trip.route_geometry || []),
      ]
    );

    const sess = sessRes.rows[0];
    const rawDate =
      trip.trip_date instanceof Date
        ? trip.trip_date.toISOString().slice(0, 10)
        : String(trip.trip_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const datePart = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? rawDate.replace(/-/g, '')
      : new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const sessionCode = `DLV-${datePart}-${String(sess.id).padStart(3, '0')}`;
    await q.query('UPDATE delivery_sessions SET session_code = $1 WHERE id = $2', [
      sessionCode,
      sess.id,
    ]);

    for (let i = 0; i < members.length; i += 1) {
      const m = members[i];
      const stopStatus =
        m.delivery_status === 'Delivered'
          ? 'delivered'
          : m.delivery_status === 'Not Delivered'
          ? 'skipped'
          : 'pending';
      const hasCoords = hasValidCoords({ latitude: m.latitude, longitude: m.longitude });
      await q.query(
        `INSERT INTO delivery_stops
           (session_id, devotee_id, parcel_id, devotee_name, phone, address, city,
            latitude, longitude, geocode_status, formatted_address, parcel_details,
            parcel_count, special_instructions, status, sequence_order,
            distance_from_prev_m, duration_from_prev_s, delivery_notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [
          sess.id,
          m.devotee_id || null,
          m.parcel_id || null,
          m.devotee_name || 'Devotee',
          m.phone || '—',
          m.address || m.city || 'Address not specified',
          m.city || null,
          hasCoords ? Number(m.latitude) : null,
          hasCoords ? Number(m.longitude) : null,
          hasCoords ? m.geocode_status || 'geocoded' : 'pending',
          m.address || null,
          m.parcel_category || m.parcel_code || 'Prasadam & Spiritual Books',
          1,
          m.occasion || null,
          stopStatus,
          m.sequence_order || i + 1,
          Number(m.distance_from_prev_m) || 0,
          Number(m.duration_from_prev_s) || 0,
          m.delivery_notes || null,
        ]
      );
    }

    await q.query('UPDATE smart_delivery_trips SET session_id = $1 WHERE id = $2', [
      sess.id,
      trip.id,
    ]);

    return fetchFullSession(q, sess.id);
  }

  // Create New Trip (idempotent + transactional + creates linked live Auto Trip session)
  router.post('/trips', async (req, res, next) => {
    try {
      const {
        trip_name,
        trip_date,
        scheduled_time = '09:00',
        notes = '',
        preserve_order = false,
        require_road_routing = true,
        allow_duplicate_assignment = false,
        idempotency_key = null,
      } = req.body || {};

      const cleanIdemKey = idempotency_key ? String(idempotency_key).trim().slice(0, 120) : null;
      if (cleanIdemKey) {
        const existingIdem = await db.query(
          'SELECT id FROM smart_delivery_trips WHERE idempotency_key = $1 LIMIT 1',
          [cleanIdemKey]
        );
        if (existingIdem.rows[0]?.id) {
          const fullExisting = await fetchFullSmartTrip(db, existingIdem.rows[0].id);
          if (fullExisting) {
            const sessionPayload = fullExisting.trip?.session_id
              ? await fetchFullSession(db, fullExisting.trip.session_id)
              : null;
            return res.status(200).json({ ...fullExisting, sessionPayload, deduplicated: true });
          }
        }
      }

      const prepared = await prepareTripStops(db, req.body || {});
      if (prepared.ids.length === 0 || prepared.stops.length === 0) {
        return res.status(400).json({
          error: 'Select at least one devotee to create a trip.',
          code: 'EMPTY_SELECTION',
        });
      }

      if (!allow_duplicate_assignment && prepared.duplicateAssignments.length > 0) {
        const names = prepared.duplicateAssignments
          .map((d) => `${d.devotee_name} (${d.trip_code || d.trip_name})`)
          .join(', ');
        return res.status(409).json({
          error: `Selected devotee(s) already pending in another active trip: ${names}.`,
          code: 'DUPLICATE_ASSIGNMENT',
          duplicateAssignments: prepared.duplicateAssignments,
        });
      }

      if (prepared.unresolvedStops.length > 0) {
        return res.status(422).json({
          error: `${prepared.unresolvedStops.length} selected devotee address(es) could not be geocoded. Please fix the address or pin the location on the map before scheduling.`,
          code: 'UNRESOLVED_ADDRESSES',
          unresolvedStops: prepared.unresolvedStops,
          transferIds: prepared.ids,
        });
      }

      const dateStr =
        String(trip_date || '').trim() || new Date().toISOString().slice(0, 10);
      const timeStr = String(scheduled_time || '09:00').trim() || '09:00';
      const cleanName =
        String(trip_name || '').trim() || `Smart Delivery Trip (${dateStr})`;

      const routeRes = await computeOptimalOrEvaluatedRoute(
        prepared.origin,
        prepared.stops,
        {
          preserveOrder: Boolean(preserve_order),
          requireRoadRouting: Boolean(require_road_routing),
        }
      );

      if (!routeRes.ok) {
        return res.status(502).json({
          error:
            routeRes.routingError ||
            'Road routing service failed. Cannot schedule trip without real road distances.',
          code: 'ROUTING_API_FAILED',
        });
      }

      const orderedWithEtas = computeArrivalEstimates(routeRes.orderedStops, {
        startDateStr: dateStr,
        scheduledTimeStr: timeStr,
      });

      let full;
      try {
        full = await runInTransaction(async (client) => {
          if (cleanIdemKey) {
            const dupKey = await client.query(
              'SELECT id FROM smart_delivery_trips WHERE idempotency_key = $1 LIMIT 1',
              [cleanIdemKey]
            );
            if (dupKey.rows[0]?.id) {
              const existing = await fetchFullSmartTrip(client, dupKey.rows[0].id);
              return { ...existing, deduplicated: true };
            }
          }

          const tripRes = await client.query(
            `INSERT INTO smart_delivery_trips
               (trip_name, trip_date, scheduled_time, start_lat, start_lng, start_label,
                current_lat, current_lng, total_devotees, total_distance_m, total_duration_s,
                remaining_distance_m, remaining_duration_s, routing_provider, optimization_algorithm,
                route_geometry, notes, idempotency_key, created_by, created_by_name)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19,$20)
             RETURNING *`,
            [
              cleanName,
              dateStr,
              timeStr,
              prepared.origin.latitude,
              prepared.origin.longitude,
              prepared.origin.label,
              prepared.origin.latitude,
              prepared.origin.longitude,
              orderedWithEtas.length,
              Number(routeRes.totalDistanceM) || 0,
              Number(routeRes.totalDurationS) || 0,
              Number(routeRes.totalDistanceM) || 0,
              Number(routeRes.totalDurationS) || 0,
              routeRes.provider || 'osrm',
              routeRes.algorithm || (preserve_order ? 'manual' : 'held-karp'),
              JSON.stringify(routeRes.geometry || []),
              String(notes || '').trim() || null,
              cleanIdemKey,
              req.user.id,
              req.user.name || req.user.username,
            ]
          );

          const trip = tripRes.rows[0];
          const tripCode = `TRP-${dateStr.replace(/-/g, '')}-${String(trip.id).padStart(3, '0')}`;
          await client.query(
            'UPDATE smart_delivery_trips SET trip_code = $1 WHERE id = $2',
            [tripCode, trip.id]
          );

          const parcelIdsToLink = [];
          for (let i = 0; i < orderedWithEtas.length; i += 1) {
            const s = orderedWithEtas[i];
            if (s.parcel_id) parcelIdsToLink.push(Number(s.parcel_id));
            await client.query(
              `INSERT INTO smart_delivery_trip_devotees
                 (trip_id, transfer_id, devotee_id, parcel_id, devotee_name, phone, address, city,
                  latitude, longitude, geocode_status, sequence_order, distance_from_prev_m,
                  duration_from_prev_s, estimated_arrival_at, delivery_status, delivery_notes)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
               ON CONFLICT (trip_id, transfer_id) WHERE transfer_id IS NOT NULL DO NOTHING`,
              [
                trip.id,
                s.id,
                s.devotee_id || null,
                s.parcel_id || null,
                s.devotee_name,
                s.phone || null,
                s.address,
                s.city || null,
                Number(s.latitude),
                Number(s.longitude),
                s.geocode_status || 'geocoded',
                i + 1,
                Number(s.distance_from_prev_m) || 0,
                Number(s.duration_from_prev_s) || 0,
                s.estimated_arrival_at || null,
                s.delivery_status === 'Delivered' ? 'Delivered' : 'Pending',
                s.delivery_notes || null,
              ]
            );
          }

          if (parcelIdsToLink.length > 0) {
            await client
              .query(
                `UPDATE parcels
                    SET smart_trip_id = $1,
                        updated_at = NOW()
                  WHERE id = ANY($2::int[])`,
                [trip.id, parcelIdsToLink]
              )
              .catch(() => {});
          }

          const fullCreated = await fetchFullSmartTrip(client, trip.id);
          const sessionPayload = await createAutoSessionFromTrip(
            client,
            fullCreated.trip,
            fullCreated.members,
            req.user
          );

          await logAudit(
            client,
            req.user,
            'SMART_DELIVERY_TRIP_CREATE',
            'smart_delivery_trips',
            trip.id,
            `Scheduled Smart Delivery trip ${tripCode} (${cleanName}) with ${orderedWithEtas.length} devotee(s)`
          );

          return { ...fullCreated, sessionPayload };
        });
      } catch (txErr) {
        if (cleanIdemKey && txErr?.code === '23505') {
          const dupRow = await db.query(
            'SELECT id FROM smart_delivery_trips WHERE idempotency_key = $1 LIMIT 1',
            [cleanIdemKey]
          );
          if (dupRow.rows[0]?.id) {
            const fullDup = await fetchFullSmartTrip(db, dupRow.rows[0].id);
            if (fullDup) {
              const sessionPayload = fullDup.trip?.session_id
                ? await fetchFullSession(db, fullDup.trip.session_id)
                : null;
              return res.status(200).json({ ...fullDup, sessionPayload, deduplicated: true });
            }
          }
        }
        throw txErr;
      }

      if (full?.deduplicated) {
        return res.status(200).json(full);
      }
      res.status(201).json(full);
    } catch (err) {
      next(err);
    }
  });

  // Open or create the full Auto Trip live session for a scheduled trip
  router.post('/trips/:id/open-session', async (req, res, next) => {
    try {
      const tripId = Number(req.params.id);
      const existing = await fetchFullSmartTrip(db, tripId);
      if (!existing) return res.status(404).json({ error: 'Trip not found' });
      const sessionPayload = await runInTransaction(async (client) =>
        createAutoSessionFromTrip(client, existing.trip, existing.members, req.user)
      );
      res.json({ sessionPayload });
    } catch (err) {
      next(err);
    }
  });

  // Start scheduled delivery trip with live GPS (or fallback to trip start_lat/lng)
  router.post('/trips/:id/start', async (req, res, next) => {
    try {
      const tripId = Number(req.params.id);
      const { current_lat, current_lng, reoptimize = false } = req.body || {};

      const existing = await fetchFullSmartTrip(db, tripId);
      if (!existing) return res.status(404).json({ error: 'Trip not found' });
      const { trip, members } = existing;

      if (members.length === 0) {
        return res.status(400).json({ error: 'Cannot start a trip with no delivery stops.' });
      }
      const pendingStops = members.filter((m) => m.delivery_status === 'Pending');
      if (pendingStops.length === 0) {
        return res.status(400).json({ error: 'All stops on this trip are already completed.' });
      }

      const gpsValid = hasValidCoords({ latitude: current_lat, longitude: current_lng });
      const nextLat = gpsValid ? Number(current_lat) : trip.current_lat ?? trip.start_lat ?? DEFAULT_ORIGIN.latitude;
      const nextLng = gpsValid ? Number(current_lng) : trip.current_lng ?? trip.start_lng ?? DEFAULT_ORIGIN.longitude;

      await db.query(
        `UPDATE smart_delivery_trips
            SET status = 'In Progress',
                started_at = COALESCE(started_at, NOW()),
                current_lat = $1,
                current_lng = $2,
                updated_at = NOW()
          WHERE id = $3`,
        [nextLat, nextLng, tripId]
      );

      const movedSignificantly =
        gpsValid &&
        hasValidCoords({ latitude: trip.start_lat, longitude: trip.start_lng }) &&
        haversineMeters(
          { lat: Number(nextLat), lng: Number(nextLng) },
          { lat: Number(trip.start_lat), lng: Number(trip.start_lng) }
        ) > 250;

      const full = await recalculateSmartTripRoute(db, tripId, {
        preserveOrder: !(Boolean(reoptimize) || movedSignificantly),
        onlyPendingAfterStart: true,
        originOverride: { latitude: nextLat, longitude: nextLng, label: gpsValid ? 'Live GPS Start' : trip.start_label },
        baseTimestamp: Date.now(),
      });

      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Recalculate remaining Pending route from current GPS or last delivered location
  router.post('/trips/:id/recalculate', async (req, res, next) => {
    try {
      const tripId = Number(req.params.id);
      const { current_lat, current_lng, preserve_order = false } = req.body || {};

      const curRes = await db.query('SELECT * FROM smart_delivery_trips WHERE id = $1', [tripId]);
      const trip = curRes.rows[0];
      if (!trip) return res.status(404).json({ error: 'Trip not found' });

      const gpsValid = hasValidCoords({ latitude: current_lat, longitude: current_lng });
      if (gpsValid) {
        await db.query(
          'UPDATE smart_delivery_trips SET current_lat = $1, current_lng = $2, updated_at = NOW() WHERE id = $3',
          [Number(current_lat), Number(current_lng), tripId]
        );
      }

      const full = await recalculateSmartTripRoute(db, tripId, {
        preserveOrder: Boolean(preserve_order),
        onlyPendingAfterStart: trip.status === 'In Progress',
        originOverride: gpsValid
          ? { latitude: Number(current_lat), longitude: Number(current_lng), label: 'Current GPS' }
          : null,
        baseTimestamp: trip.status === 'In Progress' ? Date.now() : null,
      });

      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Mark a stop Delivered or Not Delivered and automatically recalculate remaining route & advance
  router.post('/trips/:id/devotees/:memberId/deliver', async (req, res, next) => {
    try {
      const tripId = Number(req.params.id);
      const memberId = Number(req.params.memberId);
      const {
        delivery_status = 'Delivered',
        delivery_notes,
        current_lat,
        current_lng,
        preserve_order = false,
      } = req.body || {};

      const nextStatus = ['Delivered', 'Not Delivered'].includes(delivery_status)
        ? delivery_status
        : 'Delivered';

      const txOutcome = await runInTransaction(async (client) => {
        const curRes = await client.query(
          'SELECT * FROM smart_delivery_trip_devotees WHERE id = $1 AND trip_id = $2',
          [memberId, tripId]
        );
        const cur = curRes.rows[0];
        if (!cur) return { errorStatus: 404, error: 'Trip devotee not found' };

        if (cur.delivery_status === 'Delivered' && nextStatus === 'Delivered') {
          return {
            errorStatus: 409,
            error: 'This delivery stop has already been marked as Delivered.',
            code: 'ALREADY_DELIVERED',
          };
        }

        await client.query(
          `UPDATE smart_delivery_trip_devotees
              SET delivery_status = $1,
                  delivery_notes = COALESCE($2, delivery_notes),
                  delivered_at = CASE WHEN $1 = 'Delivered' THEN COALESCE(delivered_at, NOW()) ELSE NULL END,
                  updated_at = NOW()
            WHERE id = $3`,
          [
            nextStatus,
            delivery_notes !== undefined ? String(delivery_notes).trim() : null,
            memberId,
          ]
        );

        if (cur.transfer_id) {
          await client.query(
            `UPDATE smart_delivery_transfers
                SET delivery_status = $1,
                    delivery_notes = COALESCE($2, delivery_notes),
                    updated_at = NOW()
              WHERE id = $3`,
            [
              nextStatus,
              delivery_notes !== undefined ? String(delivery_notes).trim() : null,
              cur.transfer_id,
            ]
          );
        }

        if (cur.parcel_id) {
          const wfStatus = nextStatus === 'Delivered' ? 'Delivered' : 'Failed';
          const giftStatus = nextStatus === 'Delivered' ? 'delivered' : 'packed';
          await client
            .query(
              `UPDATE parcels
                  SET workflow_status = $1,
                      gift_status = $2,
                      delivery_date = CASE WHEN $1 = 'Delivered' THEN COALESCE(delivery_date, CURRENT_DATE) ELSE delivery_date END,
                      updated_by = $3,
                      updated_by_name = $4,
                      updated_at = NOW()
                WHERE id = $5`,
              [wfStatus, giftStatus, req.user.id, req.user.name || req.user.username, cur.parcel_id]
            )
            .catch(() => {});
          invalidateDevoteeCache();
        }

        const gpsValid = hasValidCoords({ latitude: current_lat, longitude: current_lng });
        const anchorLat = gpsValid ? Number(current_lat) : cur.latitude;
        const anchorLng = gpsValid ? Number(current_lng) : cur.longitude;
        const coveredAdd = nextStatus === 'Delivered' ? Number(cur.distance_from_prev_m) || 0 : 0;

        await client.query(
          `UPDATE smart_delivery_trips
              SET covered_distance_m = COALESCE(covered_distance_m, 0) + $1,
                  last_delivered_lat = COALESCE($2, last_delivered_lat),
                  last_delivered_lng = COALESCE($3, last_delivered_lng),
                  current_lat = COALESCE($4, current_lat),
                  current_lng = COALESCE($5, current_lng),
                  updated_at = NOW()
            WHERE id = $6`,
          [
            coveredAdd,
            nextStatus === 'Delivered' ? cur.latitude : null,
            nextStatus === 'Delivered' ? cur.longitude : null,
            anchorLat,
            anchorLng,
            tripId,
          ]
        );

        const countsRes = await client.query(
          `SELECT COUNT(*) FILTER (WHERE delivery_status = 'Pending')::int AS pending_count,
                  COUNT(*) FILTER (WHERE delivery_status = 'Not Delivered')::int AS failed_count
             FROM smart_delivery_trip_devotees
            WHERE trip_id = $1`,
          [tripId]
        );
        const pendingCount = countsRes.rows[0]?.pending_count ?? 0;
        const failedCount = countsRes.rows[0]?.failed_count ?? 0;

        if (pendingCount === 0 && failedCount === 0) {
          await client.query(
            `UPDATE smart_delivery_trips
                SET status = 'Completed',
                    completed_at = COALESCE(completed_at, NOW()),
                    remaining_distance_m = 0,
                    remaining_duration_s = 0,
                    updated_at = NOW()
              WHERE id = $1`,
            [tripId]
          );
        }

        await logAudit(
          client,
          req.user,
          nextStatus === 'Delivered' ? 'SMART_DELIVERY_STOP_DELIVERED' : 'SMART_DELIVERY_STOP_FAILED',
          'smart_delivery_trip_devotees',
          memberId,
          `Marked ${cur.devotee_name} as ${nextStatus} on trip #${tripId}`
        );

        return { ok: true, anchorLat, anchorLng, pendingCount };
      });

      if (txOutcome?.errorStatus) {
        return res.status(txOutcome.errorStatus).json({
          error: txOutcome.error,
          code: txOutcome.code,
        });
      }

      const full = await recalculateSmartTripRoute(db, tripId, {
        preserveOrder: Boolean(preserve_order),
        onlyPendingAfterStart: true,
        originOverride: hasValidCoords({
          latitude: txOutcome.anchorLat,
          longitude: txOutcome.anchorLng,
        })
          ? {
              latitude: txOutcome.anchorLat,
              longitude: txOutcome.anchorLng,
              label: 'Current Location',
            }
          : null,
        baseTimestamp: Date.now(),
      });

      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Get single trip details
  router.get('/trips/:id', async (req, res, next) => {
    try {
      const full = await fetchFullSmartTrip(db, Number(req.params.id));
      if (!full) return res.status(404).json({ error: 'Trip not found' });
      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Update trip metadata or Start Trip / Complete Trip status
  router.patch('/trips/:id', async (req, res, next) => {
    try {
      const tripId = Number(req.params.id);
      const { trip_name, trip_date, status, notes } = req.body || {};
      const curRes = await db.query(
        'SELECT * FROM smart_delivery_trips WHERE id = $1',
        [tripId]
      );
      const cur = curRes.rows[0];
      if (!cur) return res.status(404).json({ error: 'Trip not found' });

      const nextStatus = ['Planned', 'In Progress', 'Completed'].includes(status)
        ? status
        : cur.status;

      await db.query(
        `UPDATE smart_delivery_trips
            SET trip_name = COALESCE($1, trip_name),
                trip_date = COALESCE($2, trip_date),
                status = $3,
                notes = COALESCE($4, notes),
                started_at = CASE WHEN $3 = 'In Progress' THEN COALESCE(started_at, NOW()) ELSE started_at END,
                completed_at = CASE WHEN $3 = 'Completed' THEN COALESCE(completed_at, NOW()) ELSE completed_at END,
                updated_at = NOW()
          WHERE id = $5`,
        [
          trip_name ? String(trip_name).trim() : null,
          trip_date || null,
          nextStatus,
          notes !== undefined ? String(notes).trim() : null,
          tripId,
        ]
      );

      const full = await fetchFullSmartTrip(db, tripId);
      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Re-optimize a trip's visiting sequence
  router.post('/trips/:id/optimize', async (req, res, next) => {
    try {
      const full = await recalculateSmartTripRoute(db, Number(req.params.id), {
        preserveOrder: false,
      });
      if (!full) return res.status(404).json({ error: 'Trip not found' });
      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Manual reordering of trip devotees
  router.post('/trips/:id/reorder', async (req, res, next) => {
    try {
      const tripId = Number(req.params.id);
      const orderedMemberIds = Array.isArray(req.body?.orderedMemberIds)
        ? req.body.orderedMemberIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
        : [];
      if (orderedMemberIds.length === 0) {
        return res.status(400).json({ error: 'Provide orderedMemberIds array' });
      }

      let seq = 1;
      for (const memberId of orderedMemberIds) {
        await db.query(
          'UPDATE smart_delivery_trip_devotees SET sequence_order = $1, updated_at = NOW() WHERE id = $2 AND trip_id = $3',
          [seq++, memberId, tripId]
        );
      }

      const full = await recalculateSmartTripRoute(db, tripId, { preserveOrder: true });
      if (!full) return res.status(404).json({ error: 'Trip not found' });
      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Update delivery status or manual coordinates for a devotee inside a trip
  router.patch('/trips/:id/devotees/:memberId', async (req, res, next) => {
    try {
      const tripId = Number(req.params.id);
      const memberId = Number(req.params.memberId);
      const curRes = await db.query(
        'SELECT * FROM smart_delivery_trip_devotees WHERE id = $1 AND trip_id = $2',
        [memberId, tripId]
      );
      const cur = curRes.rows[0];
      if (!cur) return res.status(404).json({ error: 'Trip devotee not found' });

      const {
        delivery_status,
        delivery_notes,
        address,
        city,
        latitude,
        longitude,
      } = req.body || {};

      const nextStatus = ['Pending', 'Delivered', 'Not Delivered'].includes(delivery_status)
        ? delivery_status
        : cur.delivery_status;
      const nextAddress = address !== undefined ? String(address).trim() : cur.address;
      const nextCity = city !== undefined ? String(city).trim() : cur.city || '';
      const coordsChanged = hasValidCoords({ latitude, longitude });
      const nextLat = coordsChanged ? Number(latitude) : cur.latitude;
      const nextLng = coordsChanged ? Number(longitude) : cur.longitude;
      const nextGeoStatus = coordsChanged ? 'manual' : cur.geocode_status;

      await db.query(
        `UPDATE smart_delivery_trip_devotees
            SET delivery_status = $1,
                delivery_notes = COALESCE($2, delivery_notes),
                address = $3,
                city = $4,
                latitude = $5,
                longitude = $6,
                geocode_status = $7,
                delivered_at = CASE WHEN $1 = 'Delivered' THEN COALESCE(delivered_at, NOW()) ELSE NULL END,
                updated_at = NOW()
          WHERE id = $8`,
        [
          nextStatus,
          delivery_notes !== undefined ? String(delivery_notes).trim() : null,
          nextAddress,
          nextCity || null,
          nextLat,
          nextLng,
          nextGeoStatus,
          memberId,
        ]
      );

      // Sync back to transferred pool
      if (cur.transfer_id) {
        await db.query(
          `UPDATE smart_delivery_transfers
              SET delivery_status = $1,
                  address = $2,
                  city = $3,
                  latitude = $4,
                  longitude = $5,
                  geocode_status = $6,
                  updated_at = NOW()
            WHERE id = $7`,
          [nextStatus, nextAddress, nextCity || null, nextLat, nextLng, nextGeoStatus, cur.transfer_id]
        );
      }

      // Persist manual location fix into devotee_locations if devotee_id exists
      if (cur.devotee_id && coordsChanged) {
        await db
          .query(
            `INSERT INTO devotee_locations (devotee_id, latitude, longitude, display_name, failed, source_address, geocoded_at)
             VALUES ($1, $2, $3, $4, FALSE, $5, NOW())
             ON CONFLICT (devotee_id) DO UPDATE SET
               latitude = EXCLUDED.latitude,
               longitude = EXCLUDED.longitude,
               display_name = EXCLUDED.display_name,
               failed = FALSE,
               geocoded_at = NOW()`,
            [cur.devotee_id, nextLat, nextLng, nextAddress, `${nextAddress}||${nextCity}`]
          )
          .catch(() => {});
      }

      // Sync parcel delivery status when marked Delivered or Not Delivered
      if (cur.parcel_id && (nextStatus === 'Delivered' || nextStatus === 'Not Delivered')) {
        const wfStatus = nextStatus === 'Delivered' ? 'Delivered' : 'Failed';
        const giftStatus = nextStatus === 'Delivered' ? 'delivered' : 'packed';
        await db
          .query(
            `UPDATE parcels
                SET workflow_status = $1,
                    gift_status = $2,
                    delivery_date = CASE WHEN $1 = 'Delivered' THEN COALESCE(delivery_date, CURRENT_DATE) ELSE delivery_date END,
                    updated_by = $3,
                    updated_by_name = $4,
                    updated_at = NOW()
              WHERE id = $5`,
            [wfStatus, giftStatus, req.user.id, req.user.name || req.user.username, cur.parcel_id]
          )
          .catch(() => {});
        invalidateDevoteeCache();
      }

      const full = coordsChanged
        ? await recalculateSmartTripRoute(db, tripId, { preserveOrder: true })
        : await fetchFullSmartTrip(db, tripId);
      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Remove a devotee from a trip (never deletes original Local Seva or Devotee Directory records)
  router.delete('/trips/:id/devotees/:memberId', async (req, res, next) => {
    try {
      const tripId = Number(req.params.id);
      const memberId = Number(req.params.memberId);
      const del = await db.query(
        'DELETE FROM smart_delivery_trip_devotees WHERE id = $1 AND trip_id = $2 RETURNING id, devotee_name',
        [memberId, tripId]
      );
      if (del.rows.length === 0) {
        return res.status(404).json({ error: 'Trip devotee not found' });
      }
      const full = await recalculateSmartTripRoute(db, tripId, { preserveOrder: true });
      res.json(full);
    } catch (err) {
      next(err);
    }
  });

  // Delete an entire trip (never deletes original Local Seva, Devotee Directory, or transfer records)
  router.delete('/trips/:id', async (req, res, next) => {
    try {
      const tripId = Number(req.params.id);
      const del = await db.query(
        'DELETE FROM smart_delivery_trips WHERE id = $1 RETURNING id, trip_code, trip_name',
        [tripId]
      );
      if (del.rows.length === 0) {
        return res.status(404).json({ error: 'Trip not found' });
      }
      await logAudit(
        db,
        req.user,
        'SMART_DELIVERY_TRIP_DELETE',
        'smart_delivery_trips',
        tripId,
        `Deleted trip ${del.rows[0].trip_code || tripId} (${del.rows[0].trip_name})`
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createSmartDeliveryRoutes;
