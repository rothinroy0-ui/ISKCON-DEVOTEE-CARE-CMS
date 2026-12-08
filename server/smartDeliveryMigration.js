/**
 * Additive, idempotent PostgreSQL migration for the Devotee Care Smart Route
 * Optimization & Parcel Delivery Management System.
 *
 * Safe to run multiple times; preserves all existing CMS Portal tables.
 */
async function ensureSmartDeliverySchema(db) {
  const check = await db
    .query(
      `SELECT
         to_regclass('public.delivery_sessions') AS has_sessions,
         to_regclass('public.delivery_stops') AS has_stops,
         to_regclass('public.delivery_history_logs') AS has_logs,
         to_regclass('public.smart_delivery_transfers') AS has_transfers,
         to_regclass('public.smart_delivery_trips') AS has_trips,
         to_regclass('public.smart_delivery_trip_devotees') AS has_trip_devotees,
         EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'smart_delivery_trips' AND column_name = 'session_id'
         ) AS has_trip_v3`
    )
    .catch(() => ({
      rows: [
        {
          has_sessions: null,
          has_stops: null,
          has_logs: null,
          has_transfers: null,
          has_trips: null,
          has_trip_devotees: null,
          has_trip_v3: false,
        },
      ],
    }));

  const row = check.rows[0] || {};
  if (
    row.has_sessions &&
    row.has_stops &&
    row.has_logs &&
    row.has_transfers &&
    row.has_trips &&
    row.has_trip_devotees &&
    row.has_trip_v3
  ) {
    return;
  }

  await db.query(`
    CREATE TABLE IF NOT EXISTS delivery_sessions (
      id SERIAL PRIMARY KEY,
      session_code TEXT UNIQUE,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'completed')),
      volunteer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      volunteer_name TEXT,
      start_lat DOUBLE PRECISION NOT NULL DEFAULT 23.5784335,
      start_lng DOUBLE PRECISION NOT NULL DEFAULT 87.296964,
      start_label TEXT DEFAULT 'ISKCON Durgapur Temple',
      current_lat DOUBLE PRECISION,
      current_lng DOUBLE PRECISION,
      last_delivered_lat DOUBLE PRECISION,
      last_delivered_lng DOUBLE PRECISION,
      total_distance_m INTEGER NOT NULL DEFAULT 0,
      covered_distance_m INTEGER NOT NULL DEFAULT 0,
      remaining_distance_m INTEGER NOT NULL DEFAULT 0,
      remaining_duration_s INTEGER NOT NULL DEFAULT 0,
      routing_provider TEXT DEFAULT 'osrm',
      optimization_algorithm TEXT DEFAULT 'held-karp',
      route_geometry JSONB DEFAULT '[]'::jsonb,
      started_at TIMESTAMPTZ,
      completed_at TIMESTAMPTZ,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS delivery_stops (
      id SERIAL PRIMARY KEY,
      session_id INTEGER NOT NULL REFERENCES delivery_sessions(id) ON DELETE CASCADE,
      devotee_id INTEGER REFERENCES devotee_data(id) ON DELETE SET NULL,
      parcel_id INTEGER REFERENCES parcels(id) ON DELETE SET NULL,
      devotee_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      address TEXT NOT NULL,
      city TEXT,
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      geocode_status TEXT NOT NULL DEFAULT 'pending' CHECK (geocode_status IN ('pending', 'geocoded', 'manual', 'failed')),
      formatted_address TEXT,
      parcel_details TEXT NOT NULL DEFAULT 'Prasadam & Spiritual Books',
      parcel_count INTEGER NOT NULL DEFAULT 1,
      special_instructions TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'current', 'delivered', 'skipped')),
      sequence_order INTEGER NOT NULL DEFAULT 1,
      is_manual_order BOOLEAN NOT NULL DEFAULT FALSE,
      distance_from_prev_m INTEGER DEFAULT 0,
      duration_from_prev_s INTEGER DEFAULT 0,
      delivered_at TIMESTAMPTZ,
      delivered_lat DOUBLE PRECISION,
      delivered_lng DOUBLE PRECISION,
      delivery_notes TEXT,
      skipped_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS delivery_history_logs (
      id SERIAL PRIMARY KEY,
      session_id INTEGER NOT NULL REFERENCES delivery_sessions(id) ON DELETE CASCADE,
      stop_id INTEGER REFERENCES delivery_stops(id) ON DELETE SET NULL,
      devotee_name TEXT NOT NULL,
      address TEXT NOT NULL,
      parcel_details TEXT,
      status TEXT NOT NULL,
      sequence_number INTEGER,
      distance_covered_m INTEGER DEFAULT 0,
      notes TEXT,
      actor_name TEXT,
      event_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // Transferred devotees pool (from Local Seva -> Smart Delivery)
  await db.query(`
    CREATE TABLE IF NOT EXISTS smart_delivery_transfers (
      id SERIAL PRIMARY KEY,
      devotee_id INTEGER REFERENCES devotee_data(id) ON DELETE SET NULL,
      parcel_id INTEGER REFERENCES parcels(id) ON DELETE SET NULL,
      parcel_code TEXT,
      devotee_code TEXT,
      devotee_name TEXT NOT NULL,
      phone TEXT,
      whatsapp_no TEXT,
      address TEXT NOT NULL,
      city TEXT,
      area TEXT,
      sub_area TEXT,
      pin_code TEXT,
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      geocode_status TEXT NOT NULL DEFAULT 'pending' CHECK (geocode_status IN ('pending', 'geocoded', 'manual', 'failed')),
      parcel_category TEXT,
      occasion TEXT,
      delivery_notes TEXT,
      delivery_status TEXT NOT NULL DEFAULT 'Pending' CHECK (delivery_status IN ('Pending', 'Delivered', 'Not Delivered')),
      transferred_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      transferred_by_name TEXT,
      transferred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // Automated Trips created from selected transferred devotees
  await db.query(`
    CREATE TABLE IF NOT EXISTS smart_delivery_trips (
      id SERIAL PRIMARY KEY,
      trip_code TEXT UNIQUE,
      trip_name TEXT NOT NULL,
      trip_date DATE NOT NULL DEFAULT CURRENT_DATE,
      status TEXT NOT NULL DEFAULT 'Planned' CHECK (status IN ('Planned', 'In Progress', 'Completed')),
      total_devotees INTEGER NOT NULL DEFAULT 0,
      total_distance_m INTEGER NOT NULL DEFAULT 0,
      total_duration_s INTEGER NOT NULL DEFAULT 0,
      routing_provider TEXT DEFAULT 'osrm',
      optimization_algorithm TEXT DEFAULT 'held-karp',
      route_geometry JSONB DEFAULT '[]'::jsonb,
      notes TEXT,
      started_at TIMESTAMPTZ,
      completed_at TIMESTAMPTZ,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // Trip <-> Devotee relationship table
  await db.query(`
    CREATE TABLE IF NOT EXISTS smart_delivery_trip_devotees (
      id SERIAL PRIMARY KEY,
      trip_id INTEGER NOT NULL REFERENCES smart_delivery_trips(id) ON DELETE CASCADE,
      transfer_id INTEGER REFERENCES smart_delivery_transfers(id) ON DELETE SET NULL,
      devotee_id INTEGER REFERENCES devotee_data(id) ON DELETE SET NULL,
      parcel_id INTEGER REFERENCES parcels(id) ON DELETE SET NULL,
      devotee_name TEXT NOT NULL,
      phone TEXT,
      address TEXT NOT NULL,
      city TEXT,
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      geocode_status TEXT NOT NULL DEFAULT 'pending' CHECK (geocode_status IN ('pending', 'geocoded', 'manual', 'failed')),
      sequence_order INTEGER NOT NULL DEFAULT 1,
      delivery_status TEXT NOT NULL DEFAULT 'Pending' CHECK (delivery_status IN ('Pending', 'Delivered', 'Not Delivered')),
      distance_from_prev_m INTEGER DEFAULT 0,
      duration_from_prev_s INTEGER DEFAULT 0,
      delivery_notes TEXT,
      delivered_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_delivery_stops_session_seq ON delivery_stops (session_id, sequence_order)'
  );
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_delivery_stops_status ON delivery_stops (session_id, status)'
  );
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_delivery_history_session ON delivery_history_logs (session_id, event_at DESC)'
  );
  await db
    .query(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_sd_transfers_parcel_unique ON smart_delivery_transfers (parcel_id) WHERE parcel_id IS NOT NULL'
    )
    .catch(() => {});
  await db
    .query(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_sd_transfers_devotee_unique ON smart_delivery_transfers (devotee_id) WHERE parcel_id IS NULL AND devotee_id IS NOT NULL'
    )
    .catch(() => {});
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_sd_transfers_status ON smart_delivery_transfers (delivery_status, transferred_at DESC)'
  );
  await db
    .query(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_sd_trip_devotees_unique ON smart_delivery_trip_devotees (trip_id, transfer_id) WHERE transfer_id IS NOT NULL'
    )
    .catch(() => {});
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_sd_trip_devotees_seq ON smart_delivery_trip_devotees (trip_id, sequence_order)'
  );

  // Additive v2 columns for scheduled starting locations, live trip progress,
  // ETA tracking, idempotency protection, and parcel trip association.
  await db.query(`
    ALTER TABLE smart_delivery_trips
      ADD COLUMN IF NOT EXISTS scheduled_time TEXT,
      ADD COLUMN IF NOT EXISTS start_lat DOUBLE PRECISION NOT NULL DEFAULT 23.5784335,
      ADD COLUMN IF NOT EXISTS start_lng DOUBLE PRECISION NOT NULL DEFAULT 87.296964,
      ADD COLUMN IF NOT EXISTS start_label TEXT DEFAULT 'ISKCON Durgapur Temple',
      ADD COLUMN IF NOT EXISTS current_lat DOUBLE PRECISION,
      ADD COLUMN IF NOT EXISTS current_lng DOUBLE PRECISION,
      ADD COLUMN IF NOT EXISTS last_delivered_lat DOUBLE PRECISION,
      ADD COLUMN IF NOT EXISTS last_delivered_lng DOUBLE PRECISION,
      ADD COLUMN IF NOT EXISTS covered_distance_m INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS remaining_distance_m INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS remaining_duration_s INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
      ADD COLUMN IF NOT EXISTS session_id INTEGER REFERENCES delivery_sessions(id) ON DELETE SET NULL;

    ALTER TABLE smart_delivery_trip_devotees
      ADD COLUMN IF NOT EXISTS estimated_arrival_at TIMESTAMPTZ;

    ALTER TABLE parcels
      ADD COLUMN IF NOT EXISTS smart_trip_id INTEGER REFERENCES smart_delivery_trips(id) ON DELETE SET NULL;
  `);

  await db
    .query(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_sd_trips_idempotency ON smart_delivery_trips (idempotency_key) WHERE idempotency_key IS NOT NULL'
    )
    .catch(() => {});

  await db
    .query(`
      DO $$
      BEGIN
        ALTER TABLE delivery_sessions ENABLE ROW LEVEL SECURITY;
        ALTER TABLE delivery_stops ENABLE ROW LEVEL SECURITY;
        ALTER TABLE delivery_history_logs ENABLE ROW LEVEL SECURITY;
        ALTER TABLE smart_delivery_transfers ENABLE ROW LEVEL SECURITY;
        ALTER TABLE smart_delivery_trips ENABLE ROW LEVEL SECURITY;
        ALTER TABLE smart_delivery_trip_devotees ENABLE ROW LEVEL SECURITY;

        IF NOT EXISTS (
          SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'delivery_sessions' AND policyname = 'delivery_sessions_staff_access'
        ) THEN
          CREATE POLICY delivery_sessions_staff_access ON delivery_sessions FOR ALL TO authenticated USING (true) WITH CHECK (true);
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'delivery_stops' AND policyname = 'delivery_stops_staff_access'
        ) THEN
          CREATE POLICY delivery_stops_staff_access ON delivery_stops FOR ALL TO authenticated USING (true) WITH CHECK (true);
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'delivery_history_logs' AND policyname = 'delivery_history_logs_staff_access'
        ) THEN
          CREATE POLICY delivery_history_logs_staff_access ON delivery_history_logs FOR ALL TO authenticated USING (true) WITH CHECK (true);
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'smart_delivery_transfers' AND policyname = 'sd_transfers_staff_access'
        ) THEN
          CREATE POLICY sd_transfers_staff_access ON smart_delivery_transfers FOR ALL TO authenticated USING (true) WITH CHECK (true);
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'smart_delivery_trips' AND policyname = 'sd_trips_staff_access'
        ) THEN
          CREATE POLICY sd_trips_staff_access ON smart_delivery_trips FOR ALL TO authenticated USING (true) WITH CHECK (true);
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'smart_delivery_trip_devotees' AND policyname = 'sd_trip_devotees_staff_access'
        ) THEN
          CREATE POLICY sd_trip_devotees_staff_access ON smart_delivery_trip_devotees FOR ALL TO authenticated USING (true) WITH CHECK (true);
        END IF;
      END $$;
    `)
    .catch((err) => console.error('SmartDelivery RLS policy warning:', err?.message));
}

module.exports = { ensureSmartDeliverySchema };
