/**
 * Non-destructive, idempotent migration for the Local Delivery location model.
 *
 * PIN Code, Area/Locality and Sub-Area are stored as separate fields instead of
 * being hidden inside one free-text address. An Area can contain many PIN codes
 * and a PIN code can serve many Areas, so `area_pin_codes` is a many-to-many
 * mapping table (Area + Sub-Area + PIN Code).
 *
 * Existing `parcels` and `devotee_data` rows are preserved untouched apart from
 * best-effort backfill of the PIN code from the saved address text.
 */
async function ensureLocationSchema(db) {
  // Fast-path check so serverless cold starts do not re-run DDL every invocation.
  const check = await db
    .query(
      `SELECT
         EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'parcels' AND column_name = 'sub_area'
         ) AS has_cols,
         to_regclass('public.area_pin_codes') AS has_mapping`
    )
    .catch(() => ({ rows: [{ has_cols: false, has_mapping: null }] }));

  if (check.rows[0]?.has_cols && check.rows[0]?.has_mapping) {
    return { ok: true };
  }

  await db.query(`
    ALTER TABLE devotee_data
      ADD COLUMN IF NOT EXISTS pin_code TEXT,
      ADD COLUMN IF NOT EXISTS area TEXT,
      ADD COLUMN IF NOT EXISTS sub_area TEXT;

    ALTER TABLE parcels
      ADD COLUMN IF NOT EXISTS pin_code TEXT,
      ADD COLUMN IF NOT EXISTS area TEXT,
      ADD COLUMN IF NOT EXISTS sub_area TEXT;

    CREATE TABLE IF NOT EXISTS area_pin_codes (
      id SERIAL PRIMARY KEY,
      area TEXT NOT NULL,
      sub_area TEXT NOT NULL DEFAULT '',
      pin_code TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // One row per Area + Sub-Area + PIN combination. The same area can keep
  // several PIN codes and a PIN can belong to several areas without conflict.
  await db
    .query(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_area_pin_codes_unique
         ON area_pin_codes (LOWER(TRIM(area)), LOWER(TRIM(sub_area)), TRIM(pin_code))`
    )
    .catch(() => {});

  await db
    .query('CREATE INDEX IF NOT EXISTS idx_area_pin_codes_pin ON area_pin_codes (pin_code)')
    .catch(() => {});
  await db
    .query('CREATE INDEX IF NOT EXISTS idx_devotee_data_location ON devotee_data (area, sub_area, pin_code)')
    .catch(() => {});
  await db
    .query('CREATE INDEX IF NOT EXISTS idx_parcels_location ON parcels (area, sub_area, pin_code)')
    .catch(() => {});

  // Best-effort, additive backfill: pull the first Indian six-digit PIN out of
  // the existing address only when no explicit PIN has been stored yet.
  await db
    .query(`
      UPDATE devotee_data
         SET pin_code = substring(full_address from '([1-9][0-9]{5})')
       WHERE (pin_code IS NULL OR TRIM(pin_code) = '')
         AND full_address ~ '[1-9][0-9]{5}';

      UPDATE parcels
         SET pin_code = substring(full_address from '([1-9][0-9]{5})')
       WHERE (pin_code IS NULL OR TRIM(pin_code) = '')
         AND full_address ~ '[1-9][0-9]{5}';
    `)
    .catch((err) => {
      console.error('Location pin backfill warning:', err?.message);
    });

  // Seed the mapping table from any parcel/devotee that already has the new
  // fields populated (for example after a future import).
  await db
    .query(`
      INSERT INTO area_pin_codes (area, sub_area, pin_code)
      SELECT DISTINCT
             TRIM(area),
             COALESCE(TRIM(sub_area), ''),
             TRIM(pin_code)
        FROM parcels
       WHERE area IS NOT NULL AND TRIM(area) <> ''
         AND pin_code IS NOT NULL AND TRIM(pin_code) <> ''
      ON CONFLICT DO NOTHING;

      INSERT INTO area_pin_codes (area, sub_area, pin_code)
      SELECT DISTINCT
             TRIM(area),
             COALESCE(TRIM(sub_area), ''),
             TRIM(pin_code)
        FROM devotee_data
       WHERE area IS NOT NULL AND TRIM(area) <> ''
         AND pin_code IS NOT NULL AND TRIM(pin_code) <> ''
      ON CONFLICT DO NOTHING;
    `)
    .catch((err) => {
      console.error('Location mapping seed warning:', err?.message);
    });

  await db
    .query(`
      DO $$
      BEGIN
        ALTER TABLE area_pin_codes ENABLE ROW LEVEL SECURITY;
        IF NOT EXISTS (
          SELECT 1 FROM pg_policies
          WHERE schemaname = 'public' AND tablename = 'area_pin_codes'
            AND policyname = 'area_pin_codes_staff_access'
        ) THEN
          CREATE POLICY area_pin_codes_staff_access ON area_pin_codes
            FOR ALL TO authenticated USING (true) WITH CHECK (true);
        END IF;
      EXCEPTION WHEN OTHERS THEN NULL;
      END $$;
    `)
    .catch(() => {});

  return { ok: true };
}

module.exports = { ensureLocationSchema };
