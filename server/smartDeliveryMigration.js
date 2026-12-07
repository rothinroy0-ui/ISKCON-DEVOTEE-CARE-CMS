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
         to_regclass('public.delivery_history_logs') AS has_logs`
    )
    .catch(() => ({ rows: [{ has_sessions: null, has_stops: null, has_logs: null }] }));

  if (
    check.rows[0]?.has_sessions &&
    check.rows[0]?.has_stops &&
    check.rows[0]?.has_logs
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
    .query(`
      DO $$
      BEGIN
        ALTER TABLE delivery_sessions ENABLE ROW LEVEL SECURITY;
        ALTER TABLE delivery_stops ENABLE ROW LEVEL SECURITY;
        ALTER TABLE delivery_history_logs ENABLE ROW LEVEL SECURITY;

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
      END $$;
    `)
    .catch((err) => console.error('SmartDelivery RLS policy warning:', err?.message));
}

module.exports = { ensureSmartDeliverySchema };
