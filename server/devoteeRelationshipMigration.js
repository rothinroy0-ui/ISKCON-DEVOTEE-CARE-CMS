/**
 * Additive, idempotent migration for the Devotee Care member-relationship and
 * removal-history module.
 *
 * Nothing is deleted or rewritten. Existing `devotee_removals` rows keep their
 * data and simply gain reason/status/relationship columns (legacy rows read as
 * "Removed"). Devotee profiles, birthday records, anniversary records and
 * parcel history all stay in their original tables.
 */
async function ensureDevoteeRelationshipSchema(db) {
  // Fast-path check so long-running servers and serverless cold starts do not
  // re-run DDL on every request.
  const check = await db
    .query(
      `SELECT
         to_regclass('public.devotee_couples') AS couples,
         to_regclass('public.devotee_removal_history') AS history,
         EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'devotee_removals'
             AND column_name = 'reason_code'
         ) AS has_reason_code`
    )
    .catch(() => ({ rows: [{ couples: null, history: null, has_reason_code: false }] }));

  if (
    check.rows[0]?.couples &&
    check.rows[0]?.history &&
    check.rows[0]?.has_reason_code
  ) {
    return { ok: true, skipped: true };
  }

  await db.query(`
    -- One active relationship row per married couple. Member A (primary) is the
    -- anniversary parcel recipient; Member B is linked as the spouse. Both keep
    -- their own devotee_data profiles.
    CREATE TABLE IF NOT EXISTS devotee_couples (
      id SERIAL PRIMARY KEY,
      primary_devotee_id INTEGER NOT NULL REFERENCES devotee_data(id) ON DELETE CASCADE,
      spouse_devotee_id INTEGER NOT NULL REFERENCES devotee_data(id) ON DELETE CASCADE,
      anniversary_date TEXT,
      anniversary_date_iso DATE,
      status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Archived')),
      primary_name TEXT,
      spouse_name TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_name TEXT,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT devotee_couples_distinct_members CHECK (primary_devotee_id <> spouse_devotee_id)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_devotee_couples_pair
      ON devotee_couples (primary_devotee_id, spouse_devotee_id);

    -- A devotee can only be in one active couple position at a time.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_devotee_couples_active_primary
      ON devotee_couples (primary_devotee_id) WHERE status = 'Active';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_devotee_couples_active_spouse
      ON devotee_couples (spouse_devotee_id) WHERE status = 'Active';
  `);

  await db.query(`
    ALTER TABLE devotee_removals
      ADD COLUMN IF NOT EXISTS reason_code TEXT,
      ADD COLUMN IF NOT EXISTS notes TEXT,
      ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Removed',
      ADD COLUMN IF NOT EXISTS merged_devotee_id INTEGER REFERENCES devotee_data(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS couple_id INTEGER REFERENCES devotee_couples(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
  `);

  await db.query(`
    -- Append-only log so re-removing / restoring a member never erases the
    -- previous removal event. devotee_id is nullable so an explicit permanent
    -- delete from the Recycle Bin cannot wipe the archive of past removals.
    CREATE TABLE IF NOT EXISTS devotee_removal_history (
      id SERIAL PRIMARY KEY,
      removal_id INTEGER,
      devotee_id INTEGER REFERENCES devotee_data(id) ON DELETE SET NULL,
      devotee_name TEXT,
      devotee_code TEXT,
      category TEXT NOT NULL,
      reason_code TEXT,
      reason TEXT,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'Removed',
      merged_devotee_id INTEGER REFERENCES devotee_data(id) ON DELETE SET NULL,
      merged_devotee_name TEXT,
      merged_devotee_code TEXT,
      couple_id INTEGER,
      action TEXT NOT NULL DEFAULT 'removed',
      removed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      removed_by_name TEXT,
      removed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      metadata JSONB
    );

    CREATE INDEX IF NOT EXISTS idx_devotee_removal_history_devotee
      ON devotee_removal_history (devotee_id, removed_at DESC);
    CREATE INDEX IF NOT EXISTS idx_devotee_removal_history_category
      ON devotee_removal_history (category);
    CREATE INDEX IF NOT EXISTS idx_devotee_removal_history_removed_at
      ON devotee_removal_history (removed_at DESC);
  `);

  // Match the existing parcel tables: the API uses a direct PostgreSQL
  // connection, while Supabase-authenticated dashboards may read these tables.
  await db
    .query(`
      DO $$
      BEGIN
        ALTER TABLE devotee_couples ENABLE ROW LEVEL SECURITY;
        ALTER TABLE devotee_removal_history ENABLE ROW LEVEL SECURITY;

        IF NOT EXISTS (
          SELECT 1 FROM pg_policies
          WHERE schemaname = 'public' AND tablename = 'devotee_couples'
            AND policyname = 'devotee_couples_staff_access'
        ) THEN
          CREATE POLICY devotee_couples_staff_access
            ON devotee_couples FOR ALL TO authenticated
            USING (true) WITH CHECK (true);
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM pg_policies
          WHERE schemaname = 'public' AND tablename = 'devotee_removal_history'
            AND policyname = 'devotee_removal_history_staff_access'
        ) THEN
          CREATE POLICY devotee_removal_history_staff_access
            ON devotee_removal_history FOR ALL TO authenticated
            USING (true) WITH CHECK (true);
        END IF;
      END $$;
    `)
    .catch((err) => {
      // RLS is a dashboard hardening layer; never block the API on it.
      console.error('Devotee relationship RLS warning:', err?.message);
    });

  return { ok: true };
}

module.exports = { ensureDevoteeRelationshipSchema };
