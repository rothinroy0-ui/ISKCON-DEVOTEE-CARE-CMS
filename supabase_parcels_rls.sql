-- ISKCON Radhapur CMS — Parcel Management Additive Supabase Migration & RLS
-- Safe to run multiple times; preserves all existing devotee_data and parcels records.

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
);

ALTER TABLE parcels ADD COLUMN IF NOT EXISTS parcel_code TEXT;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS delivery_method TEXT NOT NULL DEFAULT 'self_delivery';
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS parcel_category TEXT NOT NULL DEFAULT 'Regular Devotee Parcel';
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS workflow_status TEXT NOT NULL DEFAULT 'Registered';
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS occasion TEXT;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS distance_km NUMERIC(6, 1);
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS suggested_method TEXT;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS awb_number TEXT;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS courier_partner TEXT DEFAULT 'Delhivery';
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS tracking_url TEXT;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS dispatch_date DATE;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS receipt_url TEXT;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS delivery_proof_url TEXT;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS assigned_volunteer_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS assigned_volunteer_name TEXT;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS delivery_date DATE;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS trip_id INTEGER REFERENCES parcel_trips(id) ON DELETE SET NULL;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS route_order INTEGER;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS recipient_confirmation TEXT;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS remarks TEXT;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS pod_url TEXT;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS created_by_name TEXT;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;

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
);

ALTER TABLE parcels ENABLE ROW LEVEL SECURITY;
ALTER TABLE parcel_trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE parcel_history ENABLE ROW LEVEL SECURITY;
