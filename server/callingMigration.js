async function ensureCallingSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS devotee_calling_assignments (
      id SERIAL PRIMARY KEY,
      devotee_id INTEGER NOT NULL REFERENCES devotee_data(id) ON DELETE CASCADE,
      assigned_to INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      assigned_by INTEGER NOT NULL REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'Not Called'
        CHECK (status IN ('Not Called', 'Called', 'Follow-up Pending')),
      follow_up_date DATE,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (devotee_id, assigned_to)
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS devotee_call_logs (
      id SERIAL PRIMARY KEY,
      assignment_id INTEGER REFERENCES devotee_calling_assignments(id) ON DELETE SET NULL,
      devotee_id INTEGER NOT NULL REFERENCES devotee_data(id) ON DELETE CASCADE,
      caller_id INTEGER NOT NULL REFERENCES users(id),
      outcome TEXT NOT NULL
        CHECK (outcome IN ('Not Called', 'Call Completed', 'Not Reachable', 'Switched Off', 'Busy', 'Call Back Required', 'Wrong Number')),
      remarks TEXT,
      follow_up_date DATE,
      called_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS parcel_call_logs (
      id SERIAL PRIMARY KEY,
      parcel_id INTEGER NOT NULL REFERENCES parcels(id) ON DELETE CASCADE,
      call_type TEXT NOT NULL CHECK (call_type IN ('Pre-Calling', 'Post-Calling')),
      caller_id INTEGER NOT NULL REFERENCES users(id),
      outcome TEXT NOT NULL,
      remarks TEXT,
      address_confirmed BOOLEAN,
      recipient_available BOOLEAN,
      delivery_convenient BOOLEAN,
      parcel_received BOOLEAN,
      mahaprasad_feedback TEXT,
      complaint TEXT,
      called_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`CREATE INDEX IF NOT EXISTS idx_devotee_calling_assignments_devotee ON devotee_calling_assignments (devotee_id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_devotee_calling_assignments_caller ON devotee_calling_assignments (assigned_to)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_devotee_call_logs_devotee ON devotee_call_logs (devotee_id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_devotee_call_logs_caller ON devotee_call_logs (caller_id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_parcel_call_logs_parcel ON parcel_call_logs (parcel_id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_parcel_call_logs_type ON parcel_call_logs (call_type)`);

  await db.query(`
    DO $$
    BEGIN
      ALTER TABLE devotee_calling_assignments ENABLE ROW LEVEL SECURITY;
      ALTER TABLE devotee_call_logs ENABLE ROW LEVEL SECURITY;
      ALTER TABLE parcel_call_logs ENABLE ROW LEVEL SECURITY;
    EXCEPTION WHEN OTHERS THEN NULL;
    END $$;
  `).catch(() => {});

  // Automation support: nullable caller, source tracking, idempotent birthday
  // transfers and automatic parcel post-calling entries.
  await db.query(`ALTER TABLE devotee_calling_assignments ALTER COLUMN assigned_to DROP NOT NULL`).catch(() => {});
  await db.query(`
    ALTER TABLE devotee_calling_assignments
      ADD COLUMN IF NOT EXISTS source_module TEXT,
      ADD COLUMN IF NOT EXISTS source_ref TEXT,
      ADD COLUMN IF NOT EXISTS birthday_month INTEGER,
      ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id)
  `);
  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_devotee_calling_assignments_birthday_source
      ON devotee_calling_assignments (devotee_id, source_module, birthday_month)
      WHERE source_module = 'Birthday Management'
  `);
  await db.query(`
    ALTER TABLE parcel_call_logs
      ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'Manual',
      ADD COLUMN IF NOT EXISTS auto_created BOOLEAN NOT NULL DEFAULT FALSE
  `);

  return { ok: true };
}

module.exports = { ensureCallingSchema };
