const express = require('express');
const { logAudit } = require('../db');
const { ensureFundManagementSchema } = require('../fundManagementMigration');

const FUND_SOURCES = ['temple_allocation', 'devotee_donation'];
const PAYMENT_MODES = ['cash', 'upi', 'bank'];
const EXPENSE_CATEGORIES = [
  'Box Expenses', 'Prasadam Expenses', 'Packaging Expenses',
  'Courier Expenses', 'Fuel Expenses', 'Miscellaneous Expenses',
];
const MOVEMENT_TYPES = ['opening', 'purchase', 'usage', 'damage', 'adjustment'];

function monthKey(value) {
  const d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 7) + '-01';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function docNo(prefix) {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${stamp}-${rand}`;
}

function hasPerm(user, perm) {
  return Boolean(user && (user.role === 'admin' || (user.permissions || []).includes(perm)));
}

function createFundRoutes(db, { requireAuth, requirePermission }) {
  const router = express.Router();

  // Lazy, idempotent schema check so Vercel serverless instances are safe too.
  let schemaReady = null;
  router.use(async (_req, _res, next) => {
    try {
      if (!schemaReady) schemaReady = ensureFundManagementSchema(db);
      await schemaReady;
      next();
    } catch (err) {
      next(err);
    }
  });
  router.use(requireAuth);

  async function monthLocked(month, user) {
    const r = await db.query(
      "SELECT status FROM finance_monthly_closings WHERE month = $1 AND status = 'closed'",
      [monthKey(month)]
    );
    return r.rows.length > 0 && !hasPerm(user, 'finance_close');
  }

  async function accountForMode(mode) {
    const code = mode === 'cash' ? 'DEPT_CASH' : 'BANK_UPI';
    const r = await db.query('SELECT * FROM finance_accounts WHERE code = $1', [code]);
    return r.rows[0];
  }

  async function postAccountTxn({ date, account, type, amount, direction, referenceType, referenceId, description, user, internal = false, counterpart = null, transferGroup = null }) {
    if (!account || !Number.isFinite(Number(amount)) || Number(amount) <= 0) return;
    await db.query(
      `INSERT INTO finance_account_transactions
         (txn_no, txn_date, month, account_id, txn_type, amount, direction,
          counterpart_account_id, transfer_group, is_internal_transfer,
          reference_type, reference_id, description, created_by, created_by_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        docNo('AT'), date, monthKey(date), account.id, type, Number(amount), direction,
        counterpart ? counterpart.id : null, transferGroup || null, internal,
        referenceType || null, referenceId || null, description || '',
        user?.id || null, user?.name || user?.username || null,
      ]
    );
  }

  function signedAmountSql(alias) {
    return `SUM(CASE WHEN ${alias}.is_reversal THEN -${alias}.amount ELSE ${alias}.amount END)`;
  }

  async function buildSummary({ month = null, year = null } = {}) {
    const params = [];
    let fundWhere = "WHERE approval_status = 'approved'";
    let expWhere = "WHERE approval_status = 'approved'";
    if (month) {
      params.push(monthKey(month));
      fundWhere += ` AND month = $${params.length}`;
      expWhere += ` AND month = $${params.length}`;
    } else if (year) {
      params.push(String(year));
      fundWhere += ` AND EXTRACT(YEAR FROM txn_date) = $${params.length}`;
      expWhere += ` AND EXTRACT(YEAR FROM txn_date) = $${params.length}`;
    }

    const [accounts, funds, expenses, pending, missing, budgets, items] = await Promise.all([
      db.query(`
        SELECT a.*,
               a.opening_balance + COALESCE(SUM(
                 CASE WHEN t.is_reversal THEN
                   CASE WHEN t.direction = 'in' THEN -t.amount ELSE t.amount END
                 ELSE CASE WHEN t.direction = 'in' THEN t.amount ELSE -t.amount END
                 END), 0) AS balance
          FROM finance_accounts a
          LEFT JOIN finance_account_transactions t ON t.account_id = a.id
         WHERE a.is_active = TRUE
         GROUP BY a.id ORDER BY a.id
      `),
      db.query(`
        SELECT source, ${signedAmountSql('f')} AS total
          FROM finance_funds f ${fundWhere}
         GROUP BY source
      `, params),
      db.query(`
        SELECT category, payment_mode, ${signedAmountSql('e')} AS total
          FROM finance_expenses e ${expWhere}
         GROUP BY category, payment_mode
      `, params),
      db.query(`
        SELECT
          (SELECT COUNT(*)::int FROM finance_funds WHERE approval_status='pending') +
          (SELECT COUNT(*)::int FROM finance_expenses WHERE approval_status='pending') AS pending
      `),
      db.query(`
        SELECT
          (SELECT COUNT(*)::int FROM finance_funds WHERE approval_status='approved' AND receipt_proof IS NULL) +
          (SELECT COUNT(*)::int FROM finance_expenses WHERE approval_status='approved' AND receipt_image IS NULL) AS missing
      `),
      db.query('SELECT category, budget_amount FROM finance_budgets WHERE month = $1', [
        month ? monthKey(month) : monthKey(new Date()),
      ]),
      db.query(`
        SELECT i.*,
               COALESCE(SUM(
                 CASE WHEN m.is_reversal THEN -1 ELSE 1 END *
                 CASE m.movement_type
                   WHEN 'opening' THEN m.quantity
                   WHEN 'purchase' THEN m.quantity
                   WHEN 'usage' THEN -m.quantity
                   WHEN 'damage' THEN -m.quantity
                   WHEN 'adjustment' THEN m.quantity * m.adjustment_sign
                   ELSE 0 END
               ), 0) AS closing_stock
          FROM finance_inventory_items i
          LEFT JOIN finance_inventory_movements m ON m.item_id = i.id
         WHERE i.is_active = TRUE
         GROUP BY i.id ORDER BY i.id
      `),
    ]);

    const templeFunds = Number(funds.rows.find((r) => r.source === 'temple_allocation')?.total || 0);
    const donations = Number(funds.rows.find((r) => r.source === 'devotee_donation')?.total || 0);
    const totalIncome = templeFunds + donations;
    const totalExpense = expenses.rows.reduce((s, r) => s + Number(r.total || 0), 0);
    const cashBalance = Number(accounts.rows.find((a) => a.account_type === 'cash')?.balance || 0);
    const bankBalance = Number(accounts.rows.find((a) => a.account_type === 'bank_upi')?.balance || 0);
    const openingBalance = accounts.rows.reduce((s, a) => s + Number(a.opening_balance || 0), 0);
    const budgetTotal = budgets.rows.reduce((s, b) => s + Number(b.budget_amount || 0), 0);
    const byCategory = expenses.rows.reduce((obj, r) => {
      obj[r.category] = Number(((obj[r.category] || 0) + Number(r.total || 0)).toFixed(2));
      return obj;
    }, {});
    const byMode = expenses.rows.reduce((obj, r) => {
      obj[r.payment_mode] = Number(((obj[r.payment_mode] || 0) + Number(r.total || 0)).toFixed(2));
      return obj;
    }, {});
    const lowStock = items.rows.filter(
      (i) => Number(i.closing_stock) <= Number(i.min_stock_level)
    );

    return {
      openingBalance, templeFunds, donations, totalIncome, totalExpense,
      cashBalance, bankBalance, closingBalance: cashBalance + bankBalance,
      pendingApprovals: pending.rows[0]?.pending || 0,
      missingReceipts: missing.rows[0]?.missing || 0,
      budgetTotal,
      budgetUsed: totalExpense,
      budgetUtilization: budgetTotal > 0 ? Number(((totalExpense / budgetTotal) * 100).toFixed(1)) : 0,
      lowStock,
      accounts: accounts.rows,
      byCategory, byMode,
      inventory: items.rows,
    };
  }

  router.get('/dashboard', requirePermission('finance', 'finance_reports'), async (req, res, next) => {
    try {
      res.json(await buildSummary({ month: req.query.month, year: req.query.year }));
    } catch (err) { next(err); }
  });

  router.get('/bootstrap', requirePermission('finance'), async (_req, res, next) => {
    try {
      const [accounts, items, trips] = await Promise.all([
        db.query('SELECT * FROM finance_accounts ORDER BY id'),
        db.query('SELECT * FROM finance_inventory_items ORDER BY id'),
        db.query(`SELECT id, trip_code, trip_name, trip_date, volunteer_name, total_stops, total_distance_km
                    FROM parcel_trips ORDER BY trip_date DESC, id DESC LIMIT 100`),
      ]);
      res.json({
        accounts: accounts.rows,
        inventoryItems: items.rows,
        trips: trips.rows,
        fundSources: FUND_SOURCES,
        paymentModes: PAYMENT_MODES,
        expenseCategories: EXPENSE_CATEGORIES,
        movementTypes: MOVEMENT_TYPES,
      });
    } catch (err) { next(err); }
  });

  // ── Fund receipts ─────────────────────────────────────────────────────────
  router.get('/funds', requirePermission('finance'), async (req, res, next) => {
    try {
      const limit = Math.min(Number(req.query.limit) || 100, 500);
      const r = await db.query('SELECT * FROM finance_funds ORDER BY txn_date DESC, id DESC LIMIT $1', [limit]);
      res.json({ funds: r.rows });
    } catch (err) { next(err); }
  });

  router.post('/funds', requirePermission('finance'), async (req, res, next) => {
    try {
      const b = req.body || {};
      const date = b.txn_date || new Date().toISOString().slice(0, 10);
      if (await monthLocked(date, req.user)) return res.status(403).json({ error: 'This month is closed.' });
      if (!FUND_SOURCES.includes(b.source)) return res.status(400).json({ error: 'Invalid fund source' });
      if (!PAYMENT_MODES.includes(b.payment_mode)) return res.status(400).json({ error: 'Invalid payment mode' });
      const amount = Number(b.amount);
      if (!(amount > 0)) return res.status(400).json({ error: 'Amount must be greater than zero' });

      const r = await db.query(
        `INSERT INTO finance_funds
           (receipt_no, txn_date, month, source, donor_name, amount, payment_mode,
            received_by, receipt_proof, purpose_restriction, remarks,
            created_by, created_by_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING *`,
        [docNo('FR'), date, monthKey(date), b.source, b.donor_name || null, amount,
         b.payment_mode, b.received_by || null, b.receipt_proof || null,
         b.purpose_restriction || null, b.remarks || null,
         req.user.id, req.user.name || req.user.username]
      );
      await logAudit(db, req.user, 'FINANCE_FUND_CREATE', 'finance_funds', r.rows[0].id,
        `Created fund receipt ${r.rows[0].receipt_no} for ${amount}`);
      res.status(201).json({ fund: r.rows[0] });
    } catch (err) { next(err); }
  });

  router.post('/funds/:id/approve', requirePermission('finance_approve'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const cur = await db.query('SELECT * FROM finance_funds WHERE id=$1', [id]);
      const fund = cur.rows[0];
      if (!fund) return res.status(404).json({ error: 'Fund receipt not found' });
      if (await monthLocked(fund.txn_date, req.user)) return res.status(403).json({ error: 'This month is closed.' });
      if (fund.approval_status !== 'pending') return res.status(400).json({ error: 'Only pending receipts can be approved' });

      const r = await db.query(
        `UPDATE finance_funds SET approval_status='approved', approved_by=$2,
                approved_by_name=$3, approved_at=NOW(), updated_at=NOW()
          WHERE id=$1 RETURNING *`,
        [id, req.user.id, req.user.name || req.user.username]
      );
      const account = await accountForMode(fund.payment_mode);
      await postAccountTxn({
        date: fund.txn_date, account, type: 'fund_receipt', amount: fund.amount,
        direction: 'in', referenceType: 'fund', referenceId: id,
        description: `Fund receipt ${fund.receipt_no}`, user: req.user,
      });
      await logAudit(db, req.user, 'FINANCE_FUND_APPROVE', 'finance_funds', id,
        `Approved fund receipt ${fund.receipt_no}`);
      res.json({ fund: r.rows[0] });
    } catch (err) { next(err); }
  });

  router.post('/funds/:id/reject', requirePermission('finance_approve'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const r = await db.query(
        `UPDATE finance_funds SET approval_status='rejected', approved_by=$2,
                approved_by_name=$3, approved_at=NOW(), updated_at=NOW()
          WHERE id=$1 AND approval_status='pending' RETURNING *`,
        [id, req.user.id, req.user.name || req.user.username]
      );
      if (r.rows.length === 0) return res.status(400).json({ error: 'Only pending receipts can be rejected' });
      await logAudit(db, req.user, 'FINANCE_FUND_REJECT', 'finance_funds', id,
        `Rejected fund receipt ${r.rows[0].receipt_no}`);
      res.json({ fund: r.rows[0] });
    } catch (err) { next(err); }
  });

  router.post('/funds/:id/reverse', requirePermission('finance_close'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const cur = await db.query('SELECT * FROM finance_funds WHERE id=$1', [id]);
      const fund = cur.rows[0];
      if (!fund || fund.approval_status !== 'approved') return res.status(400).json({ error: 'Only approved receipts can be reversed' });
      const existing = await db.query('SELECT id FROM finance_funds WHERE reversal_of=$1', [id]);
      if (existing.rows.length > 0) return res.status(400).json({ error: 'Already reversed' });
      if (await monthLocked(new Date(), req.user)) return res.status(403).json({ error: 'This month is closed.' });
      const reason = String(req.body?.reason || 'Reversal').slice(0, 300);

      const r = await db.query(
        `INSERT INTO finance_funds
           (receipt_no, txn_date, month, source, donor_name, amount, payment_mode,
            received_by, remarks, approval_status, approved_by, approved_by_name,
            approved_at, reversal_of, is_reversal, created_by, created_by_name)
         VALUES ($1,CURRENT_DATE,$2,$3,$4,$5,$6,$7,$8,'approved',$9,$10,NOW(),$11,TRUE,$12,$13)
         RETURNING *`,
        [docNo('FR-REV'), monthKey(new Date()), fund.source, fund.donor_name, fund.amount,
         fund.payment_mode, fund.received_by, `Reversal of ${fund.receipt_no}: ${reason}`,
         req.user.id, req.user.name || req.user.username, id, req.user.id, req.user.name || req.user.username]
      );
      const account = await accountForMode(fund.payment_mode);
      await postAccountTxn({
        date: new Date(), account, type: 'fund_receipt', amount: fund.amount,
        direction: 'out', referenceType: 'fund', referenceId: r.rows[0].id,
        description: `Reversal of ${fund.receipt_no}`, user: req.user,
      });
      await logAudit(db, req.user, 'FINANCE_FUND_REVERSE', 'finance_funds', id,
        `Reversed fund receipt ${fund.receipt_no}: ${reason}`);
      res.status(201).json({ fund: r.rows[0] });
    } catch (err) { next(err); }
  });

  // ── Expenses ──────────────────────────────────────────────────────────────
  router.get('/expenses', requirePermission('finance'), async (req, res, next) => {
    try {
      const limit = Math.min(Number(req.query.limit) || 100, 500);
      const r = await db.query('SELECT * FROM finance_expenses ORDER BY txn_date DESC, id DESC LIMIT $1', [limit]);
      res.json({ expenses: r.rows });
    } catch (err) { next(err); }
  });

  router.post('/expenses', requirePermission('finance'), async (req, res, next) => {
    try {
      const b = req.body || {};
      const date = b.txn_date || new Date().toISOString().slice(0, 10);
      if (await monthLocked(date, req.user)) return res.status(403).json({ error: 'This month is closed.' });
      if (!EXPENSE_CATEGORIES.includes(b.category)) return res.status(400).json({ error: 'Invalid expense category' });
      if (!PAYMENT_MODES.includes(b.payment_mode)) return res.status(400).json({ error: 'Invalid payment mode' });
      const amount = Number(b.amount);
      if (!(amount > 0)) return res.status(400).json({ error: 'Amount must be greater than zero' });

      const r = await db.query(
        `INSERT INTO finance_expenses
           (expense_no, txn_date, month, category, description, quantity, amount,
            payment_mode, paid_by, vendor, bill_number, receipt_image, remarks,
            trip_id, devotees_served, areas_covered, created_by, created_by_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         RETURNING *`,
        [docNo('EXP'), date, monthKey(date), b.category, b.description || null,
         Number(b.quantity) || 1, amount, b.payment_mode, b.paid_by || null,
         b.vendor || null, b.bill_number || null, b.receipt_image || null,
         b.remarks || null, b.trip_id || null, b.devotees_served || null,
         b.areas_covered || null, req.user.id, req.user.name || req.user.username]
      );
      await logAudit(db, req.user, 'FINANCE_EXPENSE_CREATE', 'finance_expenses', r.rows[0].id,
        `Created expense ${r.rows[0].expense_no} for ${amount}`);
      res.status(201).json({ expense: r.rows[0] });
    } catch (err) { next(err); }
  });

  router.post('/expenses/:id/approve', requirePermission('finance_approve'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const cur = await db.query('SELECT * FROM finance_expenses WHERE id=$1', [id]);
      const exp = cur.rows[0];
      if (!exp) return res.status(404).json({ error: 'Expense not found' });
      if (await monthLocked(exp.txn_date, req.user)) return res.status(403).json({ error: 'This month is closed.' });
      if (exp.approval_status !== 'pending') return res.status(400).json({ error: 'Only pending expenses can be approved' });

      const r = await db.query(
        `UPDATE finance_expenses SET approval_status='approved', approved_by=$2,
                approved_by_name=$3, approved_at=NOW(), updated_at=NOW()
          WHERE id=$1 RETURNING *`,
        [id, req.user.id, req.user.name || req.user.username]
      );
      const account = await accountForMode(exp.payment_mode);
      await postAccountTxn({
        date: exp.txn_date, account, type: 'expense_payment', amount: exp.amount,
        direction: 'out', referenceType: 'expense', referenceId: id,
        description: `Expense ${exp.expense_no}`, user: req.user,
      });
      await logAudit(db, req.user, 'FINANCE_EXPENSE_APPROVE', 'finance_expenses', id,
        `Approved expense ${exp.expense_no}`);
      res.json({ expense: r.rows[0] });
    } catch (err) { next(err); }
  });

  router.post('/expenses/:id/reject', requirePermission('finance_approve'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const r = await db.query(
        `UPDATE finance_expenses SET approval_status='rejected', approved_by=$2,
                approved_by_name=$3, approved_at=NOW(), updated_at=NOW()
          WHERE id=$1 AND approval_status='pending' RETURNING *`,
        [id, req.user.id, req.user.name || req.user.username]
      );
      if (r.rows.length === 0) return res.status(400).json({ error: 'Only pending expenses can be rejected' });
      await logAudit(db, req.user, 'FINANCE_EXPENSE_REJECT', 'finance_expenses', id,
        `Rejected expense ${r.rows[0].expense_no}`);
      res.json({ expense: r.rows[0] });
    } catch (err) { next(err); }
  });

  router.post('/expenses/:id/reverse', requirePermission('finance_close'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const cur = await db.query('SELECT * FROM finance_expenses WHERE id=$1', [id]);
      const exp = cur.rows[0];
      if (!exp || exp.approval_status !== 'approved') return res.status(400).json({ error: 'Only approved expenses can be reversed' });
      const existing = await db.query('SELECT id FROM finance_expenses WHERE reversal_of=$1', [id]);
      if (existing.rows.length > 0) return res.status(400).json({ error: 'Already reversed' });
      if (await monthLocked(new Date(), req.user)) return res.status(403).json({ error: 'This month is closed.' });
      const reason = String(req.body?.reason || 'Reversal').slice(0, 300);

      const r = await db.query(
        `INSERT INTO finance_expenses
           (expense_no, txn_date, month, category, description, quantity, amount,
            payment_mode, paid_by, vendor, bill_number, remarks, approval_status,
            approved_by, approved_by_name, approved_at, reversal_of, is_reversal,
            trip_id, created_by, created_by_name)
         VALUES ($1,CURRENT_DATE,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'approved',$12,$13,NOW(),$14,TRUE,$15,$16,$17)
         RETURNING *`,
        [docNo('EXP-REV'), monthKey(new Date()), exp.category,
         `Reversal of ${exp.expense_no}: ${reason}`, exp.quantity, exp.amount,
         exp.payment_mode, exp.paid_by, exp.vendor, exp.bill_number,
         `Reversal: ${reason}`, req.user.id, req.user.name || req.user.username,
         id, exp.trip_id, req.user.id, req.user.name || req.user.username]
      );
      const account = await accountForMode(exp.payment_mode);
      await postAccountTxn({
        date: new Date(), account, type: 'expense_payment', amount: exp.amount,
        direction: 'in', referenceType: 'expense', referenceId: r.rows[0].id,
        description: `Reversal of ${exp.expense_no}`, user: req.user,
      });
      await logAudit(db, req.user, 'FINANCE_EXPENSE_REVERSE', 'finance_expenses', id,
        `Reversed expense ${exp.expense_no}: ${reason}`);
      res.status(201).json({ expense: r.rows[0] });
    } catch (err) { next(err); }
  });

  router.post('/fuel-expense', requirePermission('finance'), async (req, res, next) => {
    try {
      const tripId = Number(req.body?.trip_id);
      if (!tripId) return res.status(400).json({ error: 'Trip is required' });
      const tripRes = await db.query('SELECT * FROM parcel_trips WHERE id=$1', [tripId]);
      const trip = tripRes.rows[0];
      if (!trip) return res.status(404).json({ error: 'Trip not found' });
      const dup = await db.query('SELECT id FROM finance_expenses WHERE trip_id=$1', [tripId]);
      if (dup.rows.length > 0) return res.status(400).json({ error: 'Fuel expense already recorded for this trip' });

      const amount = Number(req.body?.amount);
      if (!(amount > 0)) return res.status(400).json({ error: 'Fuel amount must be greater than zero' });
      const date = trip.trip_date || new Date().toISOString().slice(0, 10);
      if (await monthLocked(date, req.user)) return res.status(403).json({ error: 'This month is closed.' });

      const r = await db.query(
        `INSERT INTO finance_expenses
           (expense_no, txn_date, month, category, description, quantity, amount,
            payment_mode, paid_by, vendor, bill_number, remarks,
            trip_id, devotees_served, areas_covered, created_by, created_by_name)
         VALUES ($1,$2,$3,'Fuel Expenses',$4,1,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         RETURNING *`,
        [docNo('FUEL'), date, monthKey(date),
         `Fuel for trip ${trip.trip_code} · ${trip.trip_name || ''}`, amount,
         req.body.payment_mode || 'cash', req.body.paid_by || trip.volunteer_name || null,
         req.body.vendor || null, req.body.bill_number || null, req.body.remarks || null,
         tripId, Number(req.body.devotees_served) || trip.total_stops || null,
         req.body.areas_covered || trip.notes || null,
         req.user.id, req.user.name || req.user.username]
      );
      await logAudit(db, req.user, 'FINANCE_FUEL_EXPENSE', 'finance_expenses', r.rows[0].id,
        `Created fuel expense for trip ${trip.trip_code}`);
      res.status(201).json({ expense: r.rows[0] });
    } catch (err) { next(err); }
  });

  // ── Inventory ─────────────────────────────────────────────────────────────
  router.post('/inventory/items', requirePermission('finance_inventory'), async (req, res, next) => {
    try {
      const { code, name, unit, min_stock_level } = req.body || {};
      if (!code || !name) return res.status(400).json({ error: 'Code and name are required' });
      const r = await db.query(
        `INSERT INTO finance_inventory_items (code, name, unit, min_stock_level)
         VALUES ($1,$2,$3,$4) RETURNING *`,
        [String(code).trim().toUpperCase(), String(name).trim(), unit || 'pcs', Number(min_stock_level) || 0]
      );
      res.status(201).json({ item: r.rows[0] });
    } catch (err) { next(err); }
  });

  router.get('/inventory/movements', requirePermission('finance_inventory', 'finance'), async (req, res, next) => {
    try {
      const limit = Math.min(Number(req.query.limit) || 200, 500);
      const r = await db.query(
        `SELECT m.*, i.name AS item_name, i.unit
           FROM finance_inventory_movements m
           JOIN finance_inventory_items i ON i.id = m.item_id
          ORDER BY m.movement_date DESC, m.id DESC LIMIT $1`, [limit]
      );
      res.json({ movements: r.rows });
    } catch (err) { next(err); }
  });

  router.post('/inventory/movements', requirePermission('finance_inventory'), async (req, res, next) => {
    try {
      const b = req.body || {};
      const date = b.movement_date || new Date().toISOString().slice(0, 10);
      if (await monthLocked(date, req.user)) return res.status(403).json({ error: 'This month is closed.' });
      if (!MOVEMENT_TYPES.includes(b.movement_type)) return res.status(400).json({ error: 'Invalid movement type' });
      const qty = Number(b.quantity);
      if (!(qty > 0)) return res.status(400).json({ error: 'Quantity must be greater than zero' });

      const r = await db.query(
        `INSERT INTO finance_inventory_movements
           (movement_no, movement_date, month, item_id, movement_type, quantity,
            adjustment_sign, unit_cost, amount, payment_mode, parcel_id, vendor,
            receipt_no, receipt_image, remarks, created_by, created_by_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         RETURNING *`,
        [docNo('IM'), date, monthKey(date), Number(b.item_id), b.movement_type, qty,
         b.movement_type === 'adjustment' ? (Number(b.adjustment_sign) === -1 ? -1 : 1) : 1,
         b.unit_cost || null, b.amount || null, b.payment_mode || null,
         b.parcel_id || null, b.vendor || null, b.receipt_no || null,
         b.receipt_image || null, b.remarks || null,
         req.user.id, req.user.name || req.user.username]
      );
      await logAudit(db, req.user, 'FINANCE_INVENTORY_MOVEMENT', 'finance_inventory_movements', r.rows[0].id,
        `${b.movement_type} ${qty} of item #${b.item_id}`);
      res.status(201).json({ movement: r.rows[0] });
    } catch (err) { next(err); }
  });

  router.put('/inventory/items/:id', requirePermission('finance_inventory'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const r = await db.query(
        `UPDATE finance_inventory_items
            SET name=COALESCE($2,name), unit=COALESCE($3,unit),
                min_stock_level=COALESCE($4,min_stock_level),
                is_active=COALESCE($5,is_active)
          WHERE id=$1 RETURNING *`,
        [id, req.body.name || null, req.body.unit || null,
         req.body.min_stock_level !== undefined ? Number(req.body.min_stock_level) : null,
         req.body.is_active !== undefined ? Boolean(req.body.is_active) : null]
      );
      if (r.rows.length === 0) return res.status(404).json({ error: 'Item not found' });
      res.json({ item: r.rows[0] });
    } catch (err) { next(err); }
  });

  // ── Cash & bank ───────────────────────────────────────────────────────────
  router.get('/accounts/transactions', requirePermission('finance'), async (req, res, next) => {
    try {
      const limit = Math.min(Number(req.query.limit) || 200, 500);
      const r = await db.query(
        `SELECT t.*, a.name AS account_name, b.name AS counterpart_name
           FROM finance_account_transactions t
           JOIN finance_accounts a ON a.id = t.account_id
           LEFT JOIN finance_accounts b ON b.id = t.counterpart_account_id
          ORDER BY t.txn_date DESC, t.id DESC LIMIT $1`, [limit]
      );
      res.json({ transactions: r.rows });
    } catch (err) { next(err); }
  });

  router.post('/accounts/transactions', requirePermission('finance'), async (req, res, next) => {
    try {
      const b = req.body || {};
      const date = b.txn_date || new Date().toISOString().slice(0, 10);
      if (await monthLocked(date, req.user)) return res.status(403).json({ error: 'This month is closed.' });
      const allowed = ['cash_deposit', 'cash_withdrawal', 'account_transfer', 'reimbursement'];
      if (!allowed.includes(b.txn_type)) return res.status(400).json({ error: 'Invalid transaction type' });
      const amount = Number(b.amount);
      if (!(amount > 0)) return res.status(400).json({ error: 'Amount must be greater than zero' });

      const from = await db.query('SELECT * FROM finance_accounts WHERE id=$1', [Number(b.account_id)]);
      const to = await db.query('SELECT * FROM finance_accounts WHERE id=$1', [Number(b.counterpart_account_id)]);
      if (from.rows.length === 0 || to.rows.length === 0) return res.status(400).json({ error: 'Both accounts are required' });

      const group = require('node:crypto').randomUUID();
      const internal = b.txn_type !== 'reimbursement';
      const outTxn = { date, account: from.rows[0], type: b.txn_type, amount, direction: 'out', counterpart: to.rows[0], description: b.description || b.txn_type, user: req.user, internal, transferGroup: group };
      const inTxn = { ...outTxn, account: to.rows[0], counterpart: from.rows[0], direction: 'in' };
      await postAccountTxn(outTxn);
      await postAccountTxn(inTxn);
      await logAudit(db, req.user, 'FINANCE_ACCOUNT_TXN', 'finance_account_transactions', null,
        `${b.txn_type} of ${amount} between ${from.rows[0].name} and ${to.rows[0].name}`);
      res.status(201).json({ ok: true, transfer_group: group });
    } catch (err) { next(err); }
  });

  // ── Budgets & adjustments ─────────────────────────────────────────────────
  router.get('/budgets', requirePermission('finance'), async (req, res, next) => {
    try {
      const r = await db.query('SELECT * FROM finance_budgets ORDER BY month DESC, category');
      res.json({ budgets: r.rows });
    } catch (err) { next(err); }
  });

  router.post('/budgets', requirePermission('finance_close'), async (req, res, next) => {
    try {
      const { month, category, budget_amount } = req.body || {};
      if (!EXPENSE_CATEGORIES.includes(category)) return res.status(400).json({ error: 'Invalid category' });
      const r = await db.query(
        `INSERT INTO finance_budgets (month, category, budget_amount)
         VALUES ($1,$2,$3)
         ON CONFLICT (month, category) DO UPDATE SET budget_amount=EXCLUDED.budget_amount
         RETURNING *`,
        [monthKey(month), category, Number(budget_amount) || 0]
      );
      res.json({ budget: r.rows[0] });
    } catch (err) { next(err); }
  });

  router.post('/adjustments', requirePermission('finance_close'), async (req, res, next) => {
    try {
      const b = req.body || {};
      const date = b.txn_date || new Date().toISOString().slice(0, 10);
      if (await monthLocked(date, req.user)) return res.status(403).json({ error: 'This month is closed.' });
      if (!b.reason || !String(b.reason).trim()) return res.status(400).json({ error: 'Reason is required' });
      const amount = Math.abs(Number(b.amount_delta || b.amount));
      if (!(amount > 0)) return res.status(400).json({ error: 'Amount is required' });
      const r = await db.query(
        `INSERT INTO finance_adjustments
           (adjustment_no, txn_date, month, entity_type, entity_id, reason,
            amount_delta, direction, approved_by, created_by, created_by_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [docNo('ADJ'), date, monthKey(date), b.entity_type || 'account',
         Number(b.entity_id) || 0, String(b.reason).trim(), amount,
         b.direction === 'out' ? 'out' : 'in', req.user.id, req.user.id,
         req.user.name || req.user.username]
      );
      const account = await accountForMode(b.payment_mode || 'cash');
      await postAccountTxn({
        date, account, type: 'adjustment', amount, direction: b.direction === 'out' ? 'out' : 'in',
        referenceType: 'adjustment', referenceId: r.rows[0].id,
        description: `Adjustment: ${b.reason}`, user: req.user,
      });
      await logAudit(db, req.user, 'FINANCE_ADJUSTMENT', 'finance_adjustments', r.rows[0].id,
        `Adjustment ${r.rows[0].adjustment_no}: ${b.reason}`);
      res.status(201).json({ adjustment: r.rows[0] });
    } catch (err) { next(err); }
  });

  // ── Monthly report & closing ──────────────────────────────────────────────
  router.get('/report', requirePermission('finance_reports'), async (req, res, next) => {
    try {
      const month = req.query.month || new Date().toISOString().slice(0, 7) + '-01';
      const summary = await buildSummary({ month });
      const [funds, expenses, movements, txns, closing] = await Promise.all([
        db.query('SELECT * FROM finance_funds WHERE month=$1 ORDER BY txn_date, id', [monthKey(month)]),
        db.query('SELECT * FROM finance_expenses WHERE month=$1 ORDER BY txn_date, id', [monthKey(month)]),
        db.query(`SELECT m.*, i.name AS item_name FROM finance_inventory_movements m
                    JOIN finance_inventory_items i ON i.id=m.item_id
                   WHERE m.month=$1 ORDER BY m.movement_date, m.id`, [monthKey(month)]),
        db.query(`SELECT t.*, a.name AS account_name FROM finance_account_transactions t
                    JOIN finance_accounts a ON a.id=t.account_id
                   WHERE t.month=$1 ORDER BY t.txn_date, t.id`, [monthKey(month)]),
        db.query('SELECT * FROM finance_monthly_closings WHERE month=$1', [monthKey(month)]),
      ]);
      res.json({
        month: monthKey(month), summary,
        funds: funds.rows, expenses: expenses.rows,
        movements: movements.rows, transactions: txns.rows,
        closing: closing.rows[0] || null,
      });
    } catch (err) { next(err); }
  });

  router.get('/closings', requirePermission('finance', 'finance_reports'), async (_req, res, next) => {
    try {
      const r = await db.query('SELECT * FROM finance_monthly_closings ORDER BY month DESC');
      res.json({ closings: r.rows });
    } catch (err) { next(err); }
  });

  router.post('/closing', requirePermission('finance_close'), async (req, res, next) => {
    try {
      const month = monthKey(req.body?.month || new Date());
      const summary = await buildSummary({ month });
      const report = await db.query('SELECT * FROM finance_funds WHERE month=$1', [month]);
      const snapshot = { summary, generated_at: new Date().toISOString() };
      const r = await db.query(
        `INSERT INTO finance_monthly_closings
           (month, status, opening_balance, total_income, total_expense,
            closing_balance, report_snapshot, prepared_by, verified_by, approved_by,
            notes, closed_by, closed_at)
         VALUES ($1,'closed',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW())
         ON CONFLICT (month) DO UPDATE SET
           status='closed', opening_balance=EXCLUDED.opening_balance,
           total_income=EXCLUDED.total_income, total_expense=EXCLUDED.total_expense,
           closing_balance=EXCLUDED.closing_balance, report_snapshot=EXCLUDED.report_snapshot,
           prepared_by=EXCLUDED.prepared_by, verified_by=EXCLUDED.verified_by,
           approved_by=EXCLUDED.approved_by, notes=EXCLUDED.notes,
           closed_by=EXCLUDED.closed_by, closed_at=NOW(), updated_at=NOW()
         RETURNING *`,
        [month, summary.openingBalance, summary.totalIncome, summary.totalExpense,
         summary.closingBalance, JSON.stringify(snapshot),
         req.body.prepared_by || null, req.body.verified_by || null,
         req.body.approved_by || req.user.name || req.user.username,
         req.body.notes || null, req.user.id]
      );
      await logAudit(db, req.user, 'FINANCE_MONTH_CLOSED', 'finance_monthly_closings', r.rows[0].id,
        `Closed month ${month} with balance ${summary.closingBalance}`);
      res.json({ closing: r.rows[0] });
    } catch (err) { next(err); }
  });

  router.post('/closing/:month/reopen', requirePermission('finance_close'), async (req, res, next) => {
    try {
      const month = monthKey(req.params.month);
      const r = await db.query(
        `UPDATE finance_monthly_closings SET status='open', updated_at=NOW()
          WHERE month=$1 RETURNING *`, [month]
      );
      if (r.rows.length === 0) return res.status(404).json({ error: 'Closing record not found' });
      await logAudit(db, req.user, 'FINANCE_MONTH_REOPENED', 'finance_monthly_closings', r.rows[0].id,
        `Reopened month ${month}`);
      res.json({ closing: r.rows[0] });
    } catch (err) { next(err); }
  });

  return router;
}

module.exports = createFundRoutes;
