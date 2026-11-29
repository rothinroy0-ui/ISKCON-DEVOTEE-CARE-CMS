const MENTORS = require('./mentorsSeed');

// Additive migration: store the mentor/teacher list supplied by the user and
// use it for autocomplete in devotee forms. Existing rows are never removed.
async function ensureMentorsSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS mentors (
      id UUID PRIMARY KEY,
      mentor_name TEXT NOT NULL UNIQUE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      phone TEXT,
      email TEXT,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  let inserted = 0;
  for (const m of MENTORS) {
    const res = await db.query(
      `INSERT INTO mentors (id, mentor_name, is_active, phone, email, notes, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO NOTHING`,
      [
        m.id,
        m.mentor_name,
        m.is_active,
        m.phone,
        m.email,
        m.notes,
        m.created_at,
        m.updated_at,
      ]
    );
    inserted += res.rowCount || 0;
  }

  return { seeded: inserted, total: MENTORS.length };
}

module.exports = { ensureMentorsSchema };
