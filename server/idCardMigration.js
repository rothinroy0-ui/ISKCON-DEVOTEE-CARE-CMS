// Additive, idempotent migration: track ID card issuance status, date, issuer,
// and remarks on devotee_data without modifying existing records.
async function ensureIdCardSchema(db) {
  await db.query(`
    ALTER TABLE devotee_data
      ADD COLUMN IF NOT EXISTS id_card_issued BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS id_card_issued_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS id_card_issued_by INTEGER,
      ADD COLUMN IF NOT EXISTS id_card_issued_by_name TEXT,
      ADD COLUMN IF NOT EXISTS id_card_remarks TEXT
  `);

  await db
    .query(
      'CREATE INDEX IF NOT EXISTS idx_devotee_data_id_card_issued ON devotee_data (id_card_issued) WHERE deleted_at IS NULL'
    )
    .catch(() => {});

  return { ok: true };
}

module.exports = { ensureIdCardSchema };
