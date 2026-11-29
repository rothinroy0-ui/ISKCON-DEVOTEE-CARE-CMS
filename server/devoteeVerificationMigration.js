// Additive migration: track which devotees have had their data verified/updated.
// Existing data is preserved; a one-time backfill uses UPDATE_DEVOTEE audit logs.
async function ensureDevoteeVerificationSchema(db) {
  const existing = await db.query(`
    SELECT column_name
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'devotee_data'
       AND column_name = 'is_verified'
  `);
  const alreadyPresent = existing.rows.length > 0;

  await db.query(`
    ALTER TABLE devotee_data
      ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS verified_by INTEGER,
      ADD COLUMN IF NOT EXISTS verified_by_name TEXT
  `);

  if (!alreadyPresent) {
    await db.query(`
      WITH matched AS (
        SELECT DISTINCT ON (d.id)
               d.id,
               a.created_at,
               a.user_id,
               a.user_name
          FROM audit_logs a
          JOIN devotee_data d
            ON position('(' || d.devotee_id || ')' IN a.details) > 0
         WHERE a.action = 'UPDATE_DEVOTEE'
         ORDER BY d.id, a.created_at DESC
      )
      UPDATE devotee_data d
         SET is_verified = TRUE,
             verified_at = COALESCE(d.verified_at, matched.created_at),
             verified_by = COALESCE(d.verified_by, matched.user_id),
             verified_by_name = COALESCE(d.verified_by_name, matched.user_name)
        FROM matched
       WHERE d.id = matched.id
         AND d.is_verified = FALSE
    `);
  }

  return { added: !alreadyPresent };
}

module.exports = { ensureDevoteeVerificationSchema };
