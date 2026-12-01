/**
 * Additive, idempotent migration for the Seva assignment workflow.
 *
 * Creates the assignment, notification and activity log tables used by the
 * Seva module. Existing tables and data are never dropped or rewritten.
 * Every foreign key references users(id), which is an INTEGER SERIAL in this
 * application (not a UUID).
 */
async function ensureSevaSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS seva_assignments (
      id SERIAL PRIMARY KEY,
      seva_code TEXT UNIQUE,
      seva_title TEXT NOT NULL,
      description TEXT,
      instructions TEXT,
      assigned_to INTEGER NOT NULL REFERENCES users(id),
      assigned_by INTEGER NOT NULL REFERENCES users(id),
      department TEXT,
      priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')),
      status TEXT NOT NULL DEFAULT 'Assigned' CHECK (status IN ('Assigned', 'Accepted', 'In Progress', 'Completed', 'Rejected', 'Cancelled')),
      start_date DATE,
      due_date DATE,
      attachment_url TEXT,
      assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      accepted_at TIMESTAMPTZ,
      started_at TIMESTAMPTZ,
      completed_at TIMESTAMPTZ,
      completion_note TEXT,
      completed_by INTEGER REFERENCES users(id),
      rejected_at TIMESTAMPTZ,
      rejection_reason TEXT,
      cancelled_at TIMESTAMPTZ,
      cancellation_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS seva_notifications (
      id SERIAL PRIMARY KEY,
      recipient_user_id INTEGER NOT NULL REFERENCES users(id),
      assignment_id INTEGER NOT NULL REFERENCES seva_assignments(id) ON DELETE CASCADE,
      notification_title TEXT NOT NULL,
      notification_message TEXT NOT NULL,
      is_read BOOLEAN NOT NULL DEFAULT FALSE,
      read_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS seva_activity_logs (
      id SERIAL PRIMARY KEY,
      assignment_id INTEGER NOT NULL REFERENCES seva_assignments(id) ON DELETE CASCADE,
      performed_by INTEGER REFERENCES users(id),
      action TEXT NOT NULL,
      old_status TEXT,
      new_status TEXT,
      remarks TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // Upgrade path for a database created by an earlier build of this migration.
  // Additive only: existing rows and columns are never modified.
  await db.query(`
    ALTER TABLE seva_assignments
      ADD COLUMN IF NOT EXISTS seva_code TEXT,
      ADD COLUMN IF NOT EXISTS seva_title TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS description TEXT,
      ADD COLUMN IF NOT EXISTS instructions TEXT,
      ADD COLUMN IF NOT EXISTS assigned_to INTEGER,
      ADD COLUMN IF NOT EXISTS assigned_by INTEGER,
      ADD COLUMN IF NOT EXISTS department TEXT,
      ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'Medium',
      ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Assigned',
      ADD COLUMN IF NOT EXISTS start_date DATE,
      ADD COLUMN IF NOT EXISTS due_date DATE,
      ADD COLUMN IF NOT EXISTS attachment_url TEXT,
      ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS completion_note TEXT,
      ADD COLUMN IF NOT EXISTS completed_by INTEGER,
      ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
      ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  `);

  await db.query(`
    ALTER TABLE seva_notifications
      ADD COLUMN IF NOT EXISTS recipient_user_id INTEGER,
      ADD COLUMN IF NOT EXISTS assignment_id INTEGER,
      ADD COLUMN IF NOT EXISTS notification_title TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS notification_message TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  `);

  await db.query(`
    ALTER TABLE seva_activity_logs
      ADD COLUMN IF NOT EXISTS assignment_id INTEGER,
      ADD COLUMN IF NOT EXISTS performed_by INTEGER,
      ADD COLUMN IF NOT EXISTS action TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS old_status TEXT,
      ADD COLUMN IF NOT EXISTS new_status TEXT,
      ADD COLUMN IF NOT EXISTS remarks TEXT,
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  `);

  await db.query(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_seva_assignments_code ON seva_assignments (seva_code) WHERE seva_code IS NOT NULL'
  );
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_seva_assignments_assigned_to ON seva_assignments (assigned_to)'
  );
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_seva_assignments_status ON seva_assignments (status)'
  );
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_seva_assignments_due_date ON seva_assignments (due_date)'
  );
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_seva_notifications_recipient_read ON seva_notifications (recipient_user_id, is_read)'
  );
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_seva_activity_logs_assignment ON seva_activity_logs (assignment_id)'
  );

  // Row Level Security is enabled but NO permissive policy is created, so a
  // direct Supabase client cannot read these tables. The server uses a
  // privileged pg Pool which bypasses RLS. Failure is non-fatal.
  await db
    .query(`
      DO $$
      BEGIN
        ALTER TABLE seva_assignments ENABLE ROW LEVEL SECURITY;
        ALTER TABLE seva_notifications ENABLE ROW LEVEL SECURITY;
        ALTER TABLE seva_activity_logs ENABLE ROW LEVEL SECURITY;
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END $$;
    `)
    .catch(() => {});

  return { ok: true };
}

/**
 * A seva whose due date has passed is displayed as "Overdue" until it reaches
 * a terminal state. Due dates are plain DATEs, so a server-side ISO date
 * comparison is sufficient.
 */
function computeSevaStatus(row) {
  if (!row) return row;
  const status = row.status;
  if (
    !['Completed', 'Rejected', 'Cancelled'].includes(status) &&
    row.due_date
  ) {
    const dueDate =
      row.due_date instanceof Date
        ? row.due_date.toISOString().slice(0, 10)
        : String(row.due_date).slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    if (dueDate < today) return 'Overdue';
  }
  return status;
}

module.exports = { ensureSevaSchema, computeSevaStatus };
