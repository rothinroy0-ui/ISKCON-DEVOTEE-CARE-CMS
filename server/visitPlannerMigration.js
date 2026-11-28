/**
 * Additive schema for the Visit Planner.
 *
 * - devotee_locations caches geocoded coordinates so addresses only need to be
 *   looked up once.
 * - devotee_visits stores the per-devotee visit status (pending / visited /
 *   delivered).
 *
 * The migration is idempotent and never drops or rewrites existing data.
 */
async function ensureVisitPlannerSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS devotee_locations (
      devotee_id INTEGER PRIMARY KEY REFERENCES devotee_data(id) ON DELETE CASCADE,
      latitude DOUBLE PRECISION NOT NULL,
      longitude DOUBLE PRECISION NOT NULL,
      display_name TEXT,
      geocoded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS devotee_visits (
      devotee_id INTEGER PRIMARY KEY REFERENCES devotee_data(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by_name TEXT
    )
  `);

  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_devotee_visits_status ON devotee_visits(status)'
  );
}

module.exports = { ensureVisitPlannerSchema };
