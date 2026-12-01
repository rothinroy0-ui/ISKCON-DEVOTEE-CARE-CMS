// Additive migration: store a devotee's marital status so widows can be
// identified separately. Existing records are left untouched (NULL = Not
// Specified) and nothing is deleted.
async function ensureMaritalStatusSchema(db) {
  await db.query(`
    ALTER TABLE devotee_data
      ADD COLUMN IF NOT EXISTS marital_status TEXT
  `);

  // Normalise the few spellings that may already exist in imported data.
  await db.query(`
    UPDATE devotee_data
       SET marital_status = CASE
             WHEN lower(trim(marital_status)) IN ('m', 'married', 'marriage') THEN 'Married'
             WHEN lower(trim(marital_status)) IN ('u', 'unmarried', 'single') THEN 'Unmarried'
             WHEN lower(trim(marital_status)) IN ('w', 'widow', 'widowed') THEN 'Widow'
             ELSE 'Not Specified'
           END
     WHERE marital_status IS NOT NULL
       AND marital_status NOT IN ('Married', 'Unmarried', 'Widow', 'Not Specified')
  `);

  return { ok: true };
}

module.exports = { ensureMaritalStatusSchema };
