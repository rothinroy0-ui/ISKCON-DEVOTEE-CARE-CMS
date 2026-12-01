// Additive migration: store a spouse's photo so it can be shown next to the
// devotee's photo in the Anniversary tab. Existing data is untouched.
async function ensureSpousePhotoSchema(db) {
  await db.query(`
    ALTER TABLE devotee_data
      ADD COLUMN IF NOT EXISTS spouse_photo TEXT
  `);
  return { ok: true };
}

module.exports = { ensureSpousePhotoSchema };
