async function ensureCallingSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS devotee_calling_assignments (
      id SERIAL PRIMARY KEY,
      devotee_id INTEGER NOT NULL REFERENCES devotee_data(id) ON DELETE CASCADE,
      assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
      assigned_by INTEGER REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'Not Called'
        CHECK (status IN ('Not Called', 'Called', 'Follow-up Pending')),
      follow_up_date DATE,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
    CREATE TABLE IF NOT EXISTS parcel_calling_entries (
      id SERIAL PRIMARY KEY,
      parcel_id INTEGER NOT NULL REFERENCES parcels(id) ON DELETE CASCADE,
      source_module TEXT NOT NULL DEFAULT 'Parcels',
      source_record_id INTEGER NOT NULL,
      calling_type TEXT NOT NULL CHECK (calling_type IN ('Pre-Calling', 'Post-Calling')),
      assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'Not Called',
      is_completed BOOLEAN NOT NULL DEFAULT FALSE,
      completed_at TIMESTAMPTZ,
      completed_by INTEGER REFERENCES users(id),
      source TEXT NOT NULL DEFAULT 'Manual',
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (parcel_id, calling_type),
      UNIQUE (source_module, source_record_id, calling_type)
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

  await db.query(`ALTER TABLE devotee_calling_assignments ALTER COLUMN assigned_to DROP NOT NULL`).catch(() => {});
  await db.query(`ALTER TABLE devotee_calling_assignments ALTER COLUMN assigned_by DROP NOT NULL`).catch(() => {});
  await db.query(
    `ALTER TABLE devotee_calling_assignments DROP CONSTRAINT IF EXISTS devotee_calling_assignments_devotee_id_assigned_to_key`
  ).catch(() => {});

  await db.query(`
    ALTER TABLE devotee_calling_assignments
      ADD COLUMN IF NOT EXISTS source_module TEXT,
      ADD COLUMN IF NOT EXISTS source_ref TEXT,
      ADD COLUMN IF NOT EXISTS source_record_id INTEGER,
      ADD COLUMN IF NOT EXISTS calling_type TEXT NOT NULL DEFAULT 'devotee_calling',
      ADD COLUMN IF NOT EXISTS birthday_month INTEGER,
      ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id),
      ADD COLUMN IF NOT EXISTS is_completed BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS completed_by INTEGER REFERENCES users(id)
  `);

  await db.query(`
    UPDATE devotee_calling_assignments
       SET source_record_id = COALESCE(source_record_id, devotee_id),
           source_module = COALESCE(NULLIF(TRIM(source_module), ''), 'Manual')
     WHERE source_record_id IS NULL OR source_module IS NULL OR TRIM(source_module) = ''
  `);

  await db.query(
    `DROP INDEX IF EXISTS idx_devotee_calling_assignments_birthday_source`
  ).catch(() => {});

  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_devotee_calling_active_unique
      ON devotee_calling_assignments (source_module, source_record_id, calling_type)
      WHERE is_completed = FALSE
  `);

  await db.query(`
    ALTER TABLE parcel_call_logs
      ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'Manual',
      ADD COLUMN IF NOT EXISTS auto_created BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS entry_id INTEGER REFERENCES parcel_calling_entries(id) ON DELETE SET NULL
  `);

  // Address verification captured from the Address Correction Seva call log.
  await db.query(
    `ALTER TABLE devotee_call_logs ADD COLUMN IF NOT EXISTS address_confirmed BOOLEAN`
  );

  // Backfill any existing parcel_call_logs into parcel_calling_entries without duplicating
  await db.query(`
    INSERT INTO parcel_calling_entries (
      parcel_id, source_module, source_record_id, calling_type, created_by,
      status, is_completed, source, created_at, updated_at
    )
    SELECT DISTINCT ON (l.parcel_id, l.call_type)
      l.parcel_id,
      'Parcels',
      l.parcel_id,
      l.call_type,
      l.caller_id,
      CASE WHEN l.outcome IN ('Pending', 'Not Called') THEN 'Not Called' ELSE l.outcome END,
      FALSE,
      COALESCE(l.source, CASE WHEN l.auto_created THEN 'Auto' ELSE 'Manual' END),
      l.created_at,
      l.called_at
    FROM parcel_call_logs l
    JOIN parcels p ON p.id = l.parcel_id
    WHERE l.call_type = 'Pre-Calling'
       OR (
         l.call_type = 'Post-Calling'
         AND (COALESCE(p.gift_status, '') = 'delivered' OR COALESCE(p.workflow_status, '') ILIKE '%Delivered%')
       )
    ORDER BY l.parcel_id, l.call_type, l.id DESC
    ON CONFLICT (parcel_id, calling_type) DO NOTHING
  `);

  await db.query(`
    UPDATE parcel_call_logs l
       SET entry_id = e.id
      FROM parcel_calling_entries e
     WHERE l.entry_id IS NULL
       AND e.parcel_id = l.parcel_id
       AND e.calling_type = l.call_type
  `);

  // Courier-only workflow backfills & cleanup (idempotent):
  // 1. Remove stale auto Pre-Calling rows that have not been called and whose parcel is not yet Dispatched/Delivered.
  // 2. Remove stale auto-transferred Post-Calling rows that have not been called and whose parcel is not yet Delivered.
  // 3. Every delivered courier parcel belongs to Prasadam Prapti Seva (Post-Calling).
  // 4. Every dispatched/in-transit courier parcel belongs to Prasadam Prasthana Seva (Pre-Calling).
  // Local Durgapur (self_delivery) parcels are intentionally excluded.
  await db.query(`
    DELETE FROM parcel_calling_entries e
     USING parcels p
     WHERE e.parcel_id = p.id
       AND e.calling_type = 'Pre-Calling'
       AND e.source = 'Auto'
       AND e.is_completed = FALSE
       AND COALESCE(p.workflow_status, '') IN ('Registered', 'Ready for Dispatch', 'Ready for Delivery', '')
       AND NOT EXISTS (
         SELECT 1 FROM parcel_call_logs l
          WHERE l.parcel_id = p.id AND l.call_type = 'Pre-Calling'
       )
  `);

  await db.query(`
    DELETE FROM parcel_calling_entries e
     USING parcels p
     WHERE e.parcel_id = p.id
       AND e.calling_type = 'Post-Calling'
       AND e.source = 'Auto-PreCalling'
       AND e.is_completed = FALSE
       AND COALESCE(p.workflow_status, '') <> 'Delivered'
       AND COALESCE(p.gift_status, '') <> 'delivered'
       AND NOT EXISTS (
         SELECT 1 FROM parcel_call_logs l
          WHERE l.parcel_id = p.id AND l.call_type = 'Post-Calling'
       )
  `);

  await db.query(`
    INSERT INTO parcel_calling_entries (
      parcel_id, source_module, source_record_id, calling_type, created_by,
      status, is_completed, source, created_at, updated_at
    )
    SELECT p.id, 'Parcels', p.id, 'Post-Calling', NULL,
           'Not Called', FALSE, 'Auto', NOW(), NOW()
      FROM parcels p
     WHERE p.delivery_method = 'delhivery'
       AND COALESCE(p.is_archived, FALSE) = FALSE
       AND (
         COALESCE(p.workflow_status, '') = 'Delivered'
         OR COALESCE(p.gift_status, '') = 'delivered'
       )
    ON CONFLICT (parcel_id, calling_type) DO NOTHING
  `);

  await db.query(`
    INSERT INTO parcel_calling_entries (
      parcel_id, source_module, source_record_id, calling_type, created_by,
      status, is_completed, source, created_at, updated_at
    )
    SELECT p.id, 'Parcels', p.id, 'Pre-Calling', NULL,
           'Not Called', FALSE, 'Auto', NOW(), NOW()
      FROM parcels p
     WHERE p.delivery_method = 'delhivery'
       AND COALESCE(p.is_archived, FALSE) = FALSE
       AND COALESCE(p.workflow_status, '') IN ('Dispatched', 'Handed Over', 'In Transit', 'Out for Delivery')
    ON CONFLICT (parcel_id, calling_type) DO NOTHING
  `);

  await db.query(`CREATE INDEX IF NOT EXISTS idx_devotee_calling_assignments_devotee ON devotee_calling_assignments (devotee_id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_devotee_calling_assignments_caller ON devotee_calling_assignments (assigned_to)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_devotee_calling_assignments_active ON devotee_calling_assignments (is_completed, source_module)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_devotee_call_logs_devotee ON devotee_call_logs (devotee_id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_devotee_call_logs_caller ON devotee_call_logs (caller_id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_parcel_calling_entries_type ON parcel_calling_entries (calling_type, is_completed)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_parcel_call_logs_parcel ON parcel_call_logs (parcel_id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_parcel_call_logs_type ON parcel_call_logs (call_type)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_parcel_call_logs_entry ON parcel_call_logs (entry_id)`);

  await db.query(`
    DO $$
    BEGIN
      ALTER TABLE devotee_calling_assignments ENABLE ROW LEVEL SECURITY;
      ALTER TABLE devotee_call_logs ENABLE ROW LEVEL SECURITY;
      ALTER TABLE parcel_calling_entries ENABLE ROW LEVEL SECURITY;
      ALTER TABLE parcel_call_logs ENABLE ROW LEVEL SECURITY;
    EXCEPTION WHEN OTHERS THEN NULL;
    END $$;
  `).catch(() => {});

  // Upgrade existing users so the two new calling permissions are visible
  // without manually editing every account. Additive only.
  const usersRes = await db.query('SELECT id, permissions FROM users');
  for (const u of usersRes.rows) {
    if (!u.permissions) continue;
    let parsed;
    try { parsed = JSON.parse(u.permissions); } catch { parsed = null; }
    if (!Array.isArray(parsed)) continue;
    const set = new Set(parsed);
    const shouldGrant =
      set.has('calling_access') ||
      set.has('devotee_calling') ||
      set.has('parcels') ||
      set.has('devotee_greetings');
    if (!shouldGrant) continue;
    let changed = false;
    if (!set.has('devotee_calling')) { set.add('devotee_calling'); changed = true; }
    if (!set.has('parcel_calling')) { set.add('parcel_calling'); changed = true; }
    if (changed) {
      await db.query('UPDATE users SET permissions = $1, updated_at = NOW() WHERE id = $2', [JSON.stringify(Array.from(set)), u.id]);
    }
  }

  return { ok: true };
}

const DISPATCHED_CALLING_STATUSES = new Set([
  'Dispatched',
  'Handed Over',
  'In Transit',
  'Out for Delivery',
]);

let callingSchemaPromise = null;
function ensureCallingSchemaOnce(db) {
  if (!callingSchemaPromise) {
    callingSchemaPromise = ensureCallingSchema(db).catch((err) => {
      callingSchemaPromise = null;
      throw err;
    });
  }
  return callingSchemaPromise;
}

async function syncParcelCallingForStatus(
  db,
  { parcelId, deliveryMethod, workflowStatus, giftStatus = '', userId = null }
) {
  if (!parcelId || deliveryMethod !== 'delhivery') return;
  const status = String(workflowStatus || '').trim();
  const isDelivered =
    status === 'Delivered' || String(giftStatus || '').trim().toLowerCase() === 'delivered';
  const isDispatched = DISPATCHED_CALLING_STATUSES.has(status);
  if (!isDelivered && !isDispatched) return;

  try {
    await ensureCallingSchemaOnce(db);
    if (isDispatched) {
      await db.query(
        `INSERT INTO parcel_calling_entries
           (parcel_id, source_module, source_record_id, calling_type, created_by, status, is_completed, source)
         VALUES ($1, 'Parcels', $1, 'Pre-Calling', $2, 'Not Called', FALSE, 'Auto')
         ON CONFLICT (parcel_id, calling_type) DO NOTHING`,
        [parcelId, userId]
      );
    }
    if (isDelivered) {
      await db.query(
        `INSERT INTO parcel_calling_entries
           (parcel_id, source_module, source_record_id, calling_type, created_by, status, is_completed, source)
         VALUES ($1, 'Parcels', $1, 'Post-Calling', $2, 'Not Called', FALSE, 'Auto')
         ON CONFLICT (parcel_id, calling_type) DO NOTHING`,
        [parcelId, userId]
      );
    }
  } catch (err) {
    console.error('Auto parcel calling sync warning:', err?.message);
  }
}

module.exports = {
  ensureCallingSchema,
  ensureCallingSchemaOnce,
  syncParcelCallingForStatus,
};
