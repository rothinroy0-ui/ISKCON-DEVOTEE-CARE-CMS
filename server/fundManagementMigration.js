// Additive migrations for the Parcel Department Financial & Inventory module.
// Nothing here deletes or rewrites existing devotee / parcel / audit data.
async function ensureFundManagementSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS finance_accounts (
      id SERIAL PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      account_type TEXT NOT NULL CHECK (account_type IN ('cash', 'bank_upi')),
      opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS finance_funds (
      id SERIAL PRIMARY KEY,
      receipt_no TEXT NOT NULL UNIQUE,
      txn_date DATE NOT NULL,
      month DATE NOT NULL,
      source TEXT NOT NULL CHECK (source IN ('temple_allocation', 'devotee_donation')),
      donor_name TEXT,
      amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
      payment_mode TEXT NOT NULL CHECK (payment_mode IN ('cash', 'upi', 'bank')),
      received_by TEXT,
      receipt_proof TEXT,
      purpose_restriction TEXT,
      remarks TEXT,
      approval_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (approval_status IN ('pending', 'approved', 'rejected')),
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approved_by_name TEXT,
      approved_at TIMESTAMPTZ,
      reversal_of INTEGER REFERENCES finance_funds(id) ON DELETE RESTRICT,
      is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS finance_expenses (
      id SERIAL PRIMARY KEY,
      expense_no TEXT NOT NULL UNIQUE,
      txn_date DATE NOT NULL,
      month DATE NOT NULL,
      category TEXT NOT NULL CHECK (category IN (
        'Box Expenses', 'Prasadam Expenses', 'Packaging Expenses',
        'Courier Expenses', 'Fuel Expenses', 'Miscellaneous Expenses'
      )),
      description TEXT,
      quantity INTEGER NOT NULL DEFAULT 1,
      amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
      payment_mode TEXT NOT NULL CHECK (payment_mode IN ('cash', 'upi', 'bank')),
      paid_by TEXT,
      vendor TEXT,
      bill_number TEXT,
      receipt_image TEXT,
      remarks TEXT,
      approval_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (approval_status IN ('pending', 'approved', 'rejected')),
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approved_by_name TEXT,
      approved_at TIMESTAMPTZ,
      trip_id INTEGER REFERENCES parcel_trips(id) ON DELETE RESTRICT,
      devotees_served INTEGER,
      areas_covered TEXT,
      reversal_of INTEGER REFERENCES finance_expenses(id) ON DELETE RESTRICT,
      is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_fuel_trip_expense
      ON finance_expenses (trip_id) WHERE trip_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS finance_inventory_items (
      id SERIAL PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'pcs',
      min_stock_level NUMERIC(12,2) NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS finance_inventory_movements (
      id SERIAL PRIMARY KEY,
      movement_no TEXT NOT NULL UNIQUE,
      movement_date DATE NOT NULL,
      month DATE NOT NULL,
      item_id INTEGER NOT NULL REFERENCES finance_inventory_items(id) ON DELETE RESTRICT,
      movement_type TEXT NOT NULL CHECK (movement_type IN
        ('opening', 'purchase', 'usage', 'damage', 'adjustment')),
      quantity NUMERIC(12,2) NOT NULL CHECK (quantity > 0),
      adjustment_sign SMALLINT NOT NULL DEFAULT 1 CHECK (adjustment_sign IN (-1, 1)),
      unit_cost NUMERIC(14,2),
      amount NUMERIC(14,2),
      payment_mode TEXT CHECK (payment_mode IN ('cash', 'upi', 'bank')),
      parcel_id INTEGER REFERENCES parcels(id) ON DELETE SET NULL,
      vendor TEXT,
      receipt_no TEXT,
      receipt_image TEXT,
      remarks TEXT,
      reversal_of INTEGER REFERENCES finance_inventory_movements(id) ON DELETE RESTRICT,
      is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS finance_account_transactions (
      id SERIAL PRIMARY KEY,
      txn_no TEXT NOT NULL UNIQUE,
      txn_date DATE NOT NULL,
      month DATE NOT NULL,
      account_id INTEGER NOT NULL REFERENCES finance_accounts(id) ON DELETE RESTRICT,
      txn_type TEXT NOT NULL CHECK (txn_type IN (
        'opening_balance', 'fund_receipt', 'expense_payment', 'cash_deposit',
        'cash_withdrawal', 'account_transfer', 'reimbursement', 'adjustment'
      )),
      amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
      direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
      counterpart_account_id INTEGER REFERENCES finance_accounts(id) ON DELETE RESTRICT,
      transfer_group UUID,
      is_internal_transfer BOOLEAN NOT NULL DEFAULT FALSE,
      reference_type TEXT,
      reference_id INTEGER,
      description TEXT,
      reversal_of INTEGER REFERENCES finance_account_transactions(id) ON DELETE RESTRICT,
      is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS finance_monthly_closings (
      id SERIAL PRIMARY KEY,
      month DATE NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
      opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
      total_income NUMERIC(14,2) NOT NULL DEFAULT 0,
      total_expense NUMERIC(14,2) NOT NULL DEFAULT 0,
      closing_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
      report_snapshot JSONB,
      prepared_by TEXT,
      verified_by TEXT,
      approved_by TEXT,
      notes TEXT,
      closed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      closed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS finance_budgets (
      id SERIAL PRIMARY KEY,
      month DATE NOT NULL,
      category TEXT NOT NULL,
      budget_amount NUMERIC(14,2) NOT NULL CHECK (budget_amount >= 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (month, category)
    );

    CREATE TABLE IF NOT EXISTS finance_adjustments (
      id SERIAL PRIMARY KEY,
      adjustment_no TEXT NOT NULL UNIQUE,
      txn_date DATE NOT NULL,
      month DATE NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER NOT NULL,
      reason TEXT NOT NULL,
      amount_delta NUMERIC(14,2) NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_finance_funds_month ON finance_funds (month);
    CREATE INDEX IF NOT EXISTS idx_finance_funds_status ON finance_funds (approval_status);
    CREATE INDEX IF NOT EXISTS idx_finance_expenses_month ON finance_expenses (month);
    CREATE INDEX IF NOT EXISTS idx_finance_expenses_status ON finance_expenses (approval_status);
    CREATE INDEX IF NOT EXISTS idx_finance_expenses_category ON finance_expenses (category);
    CREATE INDEX IF NOT EXISTS idx_finance_inv_movements_item ON finance_inventory_movements (item_id);
    CREATE INDEX IF NOT EXISTS idx_finance_inv_movements_month ON finance_inventory_movements (month);
    CREATE INDEX IF NOT EXISTS idx_finance_account_txns_month ON finance_account_transactions (month);
    CREATE INDEX IF NOT EXISTS idx_finance_account_txns_account ON finance_account_transactions (account_id);
  `);

  // Maintain the requested role vocabulary without touching any user rows.
  await db.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'users_role_check'
      ) THEN
        ALTER TABLE users DROP CONSTRAINT users_role_check;
      END IF;
      ALTER TABLE users ADD CONSTRAINT users_role_check
        CHECK (role IN ('admin', 'staff', 'editor', 'data_operator', 'viewer'));
    EXCEPTION WHEN OTHERS THEN NULL;
    END $$;
  `);

  // Chart of accounts and inventory catalogue are configuration, not dummy data.
  await db.query(`
    INSERT INTO finance_accounts (code, name, account_type, opening_balance)
    VALUES ('DEPT_CASH', 'Department Cash', 'cash', 0),
           ('BANK_UPI', 'Bank / UPI', 'bank_upi', 0)
    ON CONFLICT (code) DO NOTHING;

    INSERT INTO finance_inventory_items (code, name, unit, min_stock_level)
    VALUES
      ('SMALL_BOX', 'Small Boxes', 'pcs', 20),
      ('MEDIUM_BOX', 'Medium Boxes', 'pcs', 20),
      ('LARGE_BOX', 'Large Boxes', 'pcs', 10),
      ('MAHAPRASAD_BOX', 'Special Mahaprasad Gift Boxes', 'pcs', 10),
      ('PACKING_TAPE', 'Packaging Tape', 'rolls', 10),
      ('BUBBLE_WRAP', 'Bubble Wrap', 'meters', 20),
      ('LABELS', 'Labels', 'pcs', 100),
      ('OTHER_PACKING', 'Other Packing Materials', 'units', 5)
    ON CONFLICT (code) DO NOTHING;
  `);

  return { ok: true };
}

module.exports = { ensureFundManagementSchema };
