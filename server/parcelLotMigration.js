/**
 * Non-destructive, idempotent migration for Parcel Lot Management.
 *
 * Only creates new tables/indexes/policies. Existing parcels, trips, history,
 * devotees, users and audit logs are never modified or deleted. A parcel is
 * only ever referenced by foreign key; parcel data is not duplicated.
 */
async function ensureParcelLotSchema(db) {
  const check = await db
    .query(
      `SELECT to_regclass('public.parcel_lots') AS lots,
              to_regclass('public.parcel_lot_items') AS items,
              to_regclass('public.parcel_dispatch_rounds') AS rounds,
              to_regclass('public.parcel_dispatch_items') AS dispatch_items`
    )
    .catch(() => ({ rows: [{}] }));

  const c = check.rows[0] || {};
  if (c.lots && c.items && c.rounds && c.dispatch_items) return { ok: true, created: false };

  await db.query(`
    CREATE TABLE IF NOT EXISTS parcel_lots (
      id SERIAL PRIMARY KEY,
      lot_number TEXT NOT NULL UNIQUE,
      lot_name TEXT NOT NULL,
      created_date DATE NOT NULL DEFAULT CURRENT_DATE,
      parcel_type TEXT NOT NULL DEFAULT 'Local Delivery'
        CHECK (parcel_type IN ('Courier', 'Local Delivery', 'Departmental')),
      courier_partner TEXT,
      remarks TEXT,
      status TEXT NOT NULL DEFAULT 'Draft'
        CHECK (status IN ('Draft', 'Open', 'Partially Dispatched', 'Fully Dispatched', 'Completed', 'Cancelled')),
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS parcel_lot_items (
      id SERIAL PRIMARY KEY,
      lot_id INTEGER NOT NULL REFERENCES parcel_lots(id) ON DELETE CASCADE,
      parcel_id INTEGER NOT NULL REFERENCES parcels(id) ON DELETE CASCADE,
      added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      added_by_name TEXT,
      UNIQUE (lot_id, parcel_id)
    );

    CREATE TABLE IF NOT EXISTS parcel_dispatch_rounds (
      id SERIAL PRIMARY KEY,
      lot_id INTEGER NOT NULL REFERENCES parcel_lots(id) ON DELETE CASCADE,
      round_number INTEGER NOT NULL,
      dispatch_date DATE NOT NULL DEFAULT CURRENT_DATE,
      parcel_count INTEGER NOT NULL DEFAULT 0,
      courier_partner TEXT,
      dispatched_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      dispatched_by_name TEXT,
      remarks TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (lot_id, round_number)
    );

    CREATE TABLE IF NOT EXISTS parcel_dispatch_items (
      id SERIAL PRIMARY KEY,
      round_id INTEGER NOT NULL REFERENCES parcel_dispatch_rounds(id) ON DELETE CASCADE,
      lot_item_id INTEGER REFERENCES parcel_lot_items(id) ON DELETE SET NULL,
      parcel_id INTEGER NOT NULL REFERENCES parcels(id) ON DELETE CASCADE,
      awb_number TEXT,
      tracking_url TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (round_id, parcel_id)
    );
  `);

  // One parcel can only be dispatched once across all lots and rounds.
  await db
    .query(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_parcel_dispatch_items_parcel
         ON parcel_dispatch_items (parcel_id)`
    )
    .catch(() => {});
  await db
    .query('CREATE INDEX IF NOT EXISTS idx_parcel_lot_items_lot ON parcel_lot_items (lot_id)')
    .catch(() => {});
  await db
    .query('CREATE INDEX IF NOT EXISTS idx_parcel_lot_items_parcel ON parcel_lot_items (parcel_id)')
    .catch(() => {});
  await db
    .query('CREATE INDEX IF NOT EXISTS idx_parcel_dispatch_rounds_lot ON parcel_dispatch_rounds (lot_id, round_number)')
    .catch(() => {});
  await db
    .query('CREATE INDEX IF NOT EXISTS idx_parcel_dispatch_items_round ON parcel_dispatch_items (round_id)')
    .catch(() => {});
  await db
    .query('CREATE INDEX IF NOT EXISTS idx_parcel_lots_status_type ON parcel_lots (status, parcel_type)')
    .catch(() => {});

  await db
    .query(`
      DO $$
      BEGIN
        ALTER TABLE parcel_lots ENABLE ROW LEVEL SECURITY;
        ALTER TABLE parcel_lot_items ENABLE ROW LEVEL SECURITY;
        ALTER TABLE parcel_dispatch_rounds ENABLE ROW LEVEL SECURITY;
        ALTER TABLE parcel_dispatch_items ENABLE ROW LEVEL SECURITY;

        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='parcel_lots' AND policyname='parcel_lots_staff_access') THEN
          CREATE POLICY parcel_lots_staff_access ON parcel_lots FOR ALL TO authenticated USING (true) WITH CHECK (true);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='parcel_lot_items' AND policyname='parcel_lot_items_staff_access') THEN
          CREATE POLICY parcel_lot_items_staff_access ON parcel_lot_items FOR ALL TO authenticated USING (true) WITH CHECK (true);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='parcel_dispatch_rounds' AND policyname='parcel_dispatch_rounds_staff_access') THEN
          CREATE POLICY parcel_dispatch_rounds_staff_access ON parcel_dispatch_rounds FOR ALL TO authenticated USING (true) WITH CHECK (true);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='parcel_dispatch_items' AND policyname='parcel_dispatch_items_staff_access') THEN
          CREATE POLICY parcel_dispatch_items_staff_access ON parcel_dispatch_items FOR ALL TO authenticated USING (true) WITH CHECK (true);
        END IF;
      EXCEPTION WHEN OTHERS THEN NULL;
      END $$;
    `)
    .catch(() => {});

  return { ok: true, created: true };
}

module.exports = { ensureParcelLotSchema };
