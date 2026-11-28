/**
 * Non-destructive, idempotent migration for the ISKCON Radhapur Parcel Management Module.
 * Preserves all existing tables and data in `parcels`, `devotee_data`, and `audit_logs`.
 */
async function ensureParcelManagementSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS parcel_trips (
      id SERIAL PRIMARY KEY,
      trip_code TEXT UNIQUE,
      trip_name TEXT NOT NULL,
      trip_date DATE NOT NULL DEFAULT CURRENT_DATE,
      volunteer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      volunteer_name TEXT,
      status TEXT NOT NULL DEFAULT 'Planned' CHECK (status IN ('Planned', 'In Progress', 'Completed')),
      total_stops INTEGER NOT NULL DEFAULT 0,
      total_distance_km NUMERIC(6, 1),
      notes TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const parcelColumns = [
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS parcel_code TEXT',
    "ALTER TABLE parcels ADD COLUMN IF NOT EXISTS delivery_method TEXT NOT NULL DEFAULT 'self_delivery'",
    "ALTER TABLE parcels ADD COLUMN IF NOT EXISTS parcel_category TEXT NOT NULL DEFAULT 'Regular Devotee Parcel'",
    "ALTER TABLE parcels ADD COLUMN IF NOT EXISTS workflow_status TEXT NOT NULL DEFAULT 'Registered'",
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS occasion TEXT',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS distance_km NUMERIC(6, 1)',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS suggested_method TEXT',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS awb_number TEXT',
    "ALTER TABLE parcels ADD COLUMN IF NOT EXISTS courier_partner TEXT DEFAULT 'Delhivery'",
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS tracking_url TEXT',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS dispatch_date DATE',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS receipt_url TEXT',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS delivery_proof_url TEXT',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS assigned_volunteer_id INTEGER REFERENCES users(id) ON DELETE SET NULL',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS assigned_volunteer_name TEXT',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS delivery_date DATE',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS trip_id INTEGER REFERENCES parcel_trips(id) ON DELETE SET NULL',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS route_order INTEGER',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS recipient_confirmation TEXT',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS remarks TEXT',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS pod_url TEXT',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS created_by_name TEXT',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    'ALTER TABLE parcels ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE',
  ];

  for (const sql of parcelColumns) {
    await db.query(sql);
  }

  // Allow multiple parcels per devotee across different categories/occasions while preventing
  // duplicate active parcels for the same devotee + year + category + occasion.
  await db.query(
    'ALTER TABLE parcels DROP CONSTRAINT IF EXISTS parcels_devotee_id_parcel_year_key'
  );
  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_parcels_active_dedup
    ON parcels (devotee_id, parcel_year, parcel_category, COALESCE(occasion, ''))
    WHERE is_archived = FALSE
      AND gift_status <> 'none'
      AND workflow_status NOT IN ('Delivered', 'Returned', 'Failed')
  `);
  await db.query(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_parcels_code_unique ON parcels (parcel_code) WHERE parcel_code IS NOT NULL'
  );
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_parcels_method_status ON parcels (delivery_method, workflow_status)'
  );
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_parcels_trip_id ON parcels (trip_id)'
  );

  // Backfill existing legacy parcel rows non-destructively.
  await db.query(`
    UPDATE parcels
       SET parcel_code = 'PCL-' || parcel_year || '-' || LPAD(id::text, 4, '0'),
           workflow_status = CASE gift_status
             WHEN 'delivered' THEN 'Delivered'
             WHEN 'in_transit' THEN 'In Transit'
             WHEN 'packed' THEN 'Ready for Dispatch'
             ELSE 'Registered'
           END,
           is_archived = CASE WHEN gift_status = 'none' THEN TRUE ELSE FALSE END
     WHERE parcel_code IS NULL
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS parcel_history (
      id SERIAL PRIMARY KEY,
      parcel_id INTEGER NOT NULL REFERENCES parcels(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      delivery_method TEXT,
      details TEXT,
      changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      changed_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_parcel_history_parcel_id ON parcel_history (parcel_id, created_at DESC)'
  );

  // Enable Supabase Row Level Security safely (idempotent).
  await db.query(`
    DO $$
    BEGIN
      ALTER TABLE parcels ENABLE ROW LEVEL SECURITY;
      ALTER TABLE parcel_trips ENABLE ROW LEVEL SECURITY;
      ALTER TABLE parcel_history ENABLE ROW LEVEL SECURITY;

      IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'parcels' AND policyname = 'parcels_staff_access'
      ) THEN
        CREATE POLICY parcels_staff_access ON parcels FOR ALL TO authenticated USING (true) WITH CHECK (true);
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'parcel_trips' AND policyname = 'parcel_trips_staff_access'
      ) THEN
        CREATE POLICY parcel_trips_staff_access ON parcel_trips FOR ALL TO authenticated USING (true) WITH CHECK (true);
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'parcel_history' AND policyname = 'parcel_history_staff_access'
      ) THEN
        CREATE POLICY parcel_history_staff_access ON parcel_history FOR ALL TO authenticated USING (true) WITH CHECK (true);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END $$;
  `);
}

module.exports = { ensureParcelManagementSchema };
