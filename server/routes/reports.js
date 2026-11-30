const express = require('express');
const { logAudit } = require('../db');

const TYPES = new Set([
  'devotees', 'birthdays', 'anniversaries', 'parcels',
  'funds', 'expenses', 'inventory', 'removals', 'activity',
]);

function monthFromTextSql(column) {
  const months = [
    ['January', 'Jan', 1], ['February', 'Feb', 2], ['March', 'Mar', 3],
    ['April', 'Apr', 4], ['May', 5], ['June', 'Jun', 6],
    ['July', 'Jul', 7], ['August', 'Aug', 8], ['September', 'Sep', 9],
    ['October', 'Oct', 10], ['November', 'Nov', 11], ['December', 'Dec', 12],
  ];
  const cases = months
    .map(([full, short, num]) => {
      const names = short ? `${full}|${short}` : full;
      return `WHEN ${column} ~* '(${names})' THEN ${num}`;
    })
    .join(' ');
  return `CASE ${cases} ELSE NULL END`;
}

const CONFIG = {
  devotees: {
    from: 'devotee_data d',
    columns: 'd.id, d.devotee_id, d.full_name, d.initiated_name, d.contact_no, d.town_city, d.dob, d.is_verified',
    order: 'd.devotee_id ASC',
    base: 'd.deleted_at IS NULL',
    search: ['d.devotee_id', 'd.full_name', 'd.initiated_name', 'd.contact_no::text', 'd.town_city'],
    dateCol: null,
  },
  birthdays: {
    from: 'devotee_data d',
    columns: 'd.id, d.devotee_id, d.full_name, d.initiated_name, d.contact_no, d.town_city, d.dob, d.is_verified',
    order: 'd.devotee_id ASC',
    base: 'd.deleted_at IS NULL AND d.dob IS NOT NULL',
    search: ['d.devotee_id', 'd.full_name', 'd.contact_no::text', 'd.town_city'],
    dateCol: null,
    monthCol: monthFromTextSql('d.dob'),
  },
  anniversaries: {
    from: 'devotee_data d',
    columns: 'd.id, d.devotee_id, d.full_name, d.spouses_name, d.contact_no, d.town_city, d.anniversary_date, d.is_verified',
    order: 'd.devotee_id ASC',
    base: 'd.deleted_at IS NULL AND d.anniversary_date IS NOT NULL',
    search: ['d.devotee_id', 'd.full_name', 'd.spouses_name', 'd.contact_no::text', 'd.town_city'],
    dateCol: null,
    monthCol: monthFromTextSql('d.anniversary_date'),
  },
  parcels: {
    from: 'parcels p',
    columns: 'p.id, p.parcel_code, p.full_name, p.devotee_code, p.contact_no, p.full_address, p.town_city, p.workflow_status, p.delivery_method, p.parcel_category, p.awb_number, p.delivery_date, p.updated_at',
    order: 'p.id DESC',
    base: 'p.is_archived = FALSE',
    search: ['p.parcel_code', 'p.full_name', 'p.devotee_code', 'p.awb_number', 'p.town_city'],
    dateCol: 'COALESCE(p.delivery_date, p.dispatch_date, p.created_at::date)',
    statusCol: 'p.workflow_status',
    deliveryCol: 'p.delivery_method',
    categoryCol: 'p.parcel_category',
  },
  funds: {
    from: 'finance_funds f',
    columns: 'f.id, f.receipt_no, f.txn_date, f.source, f.donor_name, f.amount, f.payment_mode, f.approval_status, f.received_by',
    order: 'f.txn_date DESC, f.id DESC',
    base: 'TRUE',
    search: ['f.receipt_no', 'f.donor_name', 'f.received_by', 'f.remarks'],
    dateCol: 'f.txn_date',
    statusCol: 'f.approval_status',
    paymentCol: 'f.payment_mode',
    categoryCol: 'f.source',
    staffCol: 'f.created_by',
  },
  expenses: {
    from: 'finance_expenses e',
    columns: 'e.id, e.expense_no, e.txn_date, e.category, e.description, e.amount, e.payment_mode, e.vendor, e.bill_number, e.approval_status',
    order: 'e.txn_date DESC, e.id DESC',
    base: 'TRUE',
    search: ['e.expense_no', 'e.description', 'e.vendor', 'e.bill_number', 'e.remarks'],
    dateCol: 'e.txn_date',
    statusCol: 'e.approval_status',
    paymentCol: 'e.payment_mode',
    categoryCol: 'e.category',
    staffCol: 'e.created_by',
  },
  inventory: {
    from: 'finance_inventory_movements m JOIN finance_inventory_items i ON i.id = m.item_id',
    columns: 'm.id, m.movement_no, m.movement_date, i.name AS item_name, m.movement_type, m.quantity, m.unit_cost, m.amount, m.parcel_id, m.vendor',
    order: 'm.movement_date DESC, m.id DESC',
    base: 'TRUE',
    search: ['m.movement_no', 'i.name', 'm.vendor', 'm.remarks'],
    dateCol: 'm.movement_date',
    statusCol: 'm.movement_type',
    categoryCol: 'i.name',
    staffCol: 'm.created_by',
  },
  removals: {
    from: 'devotee_removals r JOIN devotee_data d ON d.id = r.devotee_id',
    columns: 'r.id, r.category, r.reason, r.removed_at, r.removed_by_name, d.devotee_id, d.full_name',
    order: 'r.removed_at DESC',
    base: 'd.deleted_at IS NULL',
    search: ['d.devotee_id', 'd.full_name', 'r.reason'],
    dateCol: 'r.removed_at::date',
    categoryCol: 'r.category',
    staffCol: 'r.removed_by',
  },
  activity: {
    from: 'audit_logs a',
    columns: 'a.id, a.created_at, a.user_name, a.action, a.entity_type, a.entity_id, a.details',
    order: 'a.id DESC',
    base: 'TRUE',
    search: ['a.user_name', 'a.action', 'a.details'],
    dateCol: 'a.created_at::date',
    categoryCol: 'a.action',
    staffCol: 'a.user_id',
  },
};

function monthBounds(month, year) {
  const y = Number(year || new Date().getFullYear());
  const m = Number(month);
  if (!m || m < 1 || m > 12) return null;
  const last = new Date(y, m, 0).getDate();
  return {
    from: `${y}-${String(m).padStart(2, '0')}-01`,
    to: `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`,
  };
}

function createReportRoutes(db, { requireAuth, requirePermission }) {
  const router = express.Router();
  router.use(requireAuth);

  router.get('/:type', requirePermission('reports', 'finance_reports'), async (req, res, next) => {
    try {
      const type = String(req.params.type || '').toLowerCase();
      if (!TYPES.has(type)) return res.status(400).json({ error: 'Unknown report type' });
      if (type === 'funds' || type === 'expenses') {
        const ok = req.user.role === 'admin' || (req.user.permissions || []).includes('finance_reports');
        if (!ok) return res.status(403).json({ error: 'Not allowed to access financial reports' });
      }

      const cfg = CONFIG[type];
      const params = [];
      const clauses = [cfg.base];
      const q = { ...req.query };

      const add = (sql, value) => {
        if (value === undefined || value === null || value === '') return;
        params.push(value);
        clauses.push(sql.replace('?', `$${params.length}`));
      };

      if (cfg.monthCol) {
        const bounds = monthBounds(q.month, q.year);
        if (bounds) {
          add(`${cfg.monthCol} = ?`, Number(q.month || 1));
        }
      } else if (cfg.dateCol) {
        const bounds = monthBounds(q.month, q.year);
        if (bounds) {
          add(`${cfg.dateCol} >= ?`, bounds.from);
          add(`${cfg.dateCol} <= ?`, bounds.to);
        }
        add(`${cfg.dateCol} >= ?`, q.from || null);
        add(`${cfg.dateCol} <= ?`, q.to || null);
      }

      add(`${cfg.statusCol} = ?`, q.status || null);
      add(`${cfg.categoryCol} = ?`, q.category || null);
      add(`${cfg.deliveryCol} = ?`, q.delivery_type || null);
      add(`${cfg.paymentCol} = ?`, q.payment_mode || null);
      add(`${cfg.staffCol} = ?`, q.staff_id || null);
      if (type === 'devotees' || type === 'birthdays' || type === 'anniversaries') {
        add('d.is_verified = ?', q.status === 'verified' ? true : q.status === 'unverified' ? false : null);
      }
      if (q.search && cfg.search.length) {
        const needle = `%${String(q.search).trim()}%`;
        params.push(needle);
        clauses.push(`(${cfg.search.map((c) => `${c} ILIKE $${params.length}`).join(' OR ')})`);
      }

      const where = clauses.join(' AND ');
      const page = Math.max(Number(q.page) || 1, 1);
      const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 500);
      const offset = (page - 1) * limit;

      const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM ${cfg.from} WHERE ${where}`, params);
      const dataRes = await db.query(
        `SELECT ${cfg.columns} FROM ${cfg.from} WHERE ${where} ORDER BY ${cfg.order} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
      );

      if (q.export === '1' || q.export === 'true') {
        await logAudit(db, req.user, 'REPORT_EXPORT', type, null,
          `Exported ${type} report (${dataRes.rowCount} rows) with filters ${JSON.stringify(q)}`);
      }

      res.json({
        type,
        rows: dataRes.rows,
        total: countRes.rows[0]?.total || 0,
        page,
        limit,
        filters: q,
        generated_at: new Date().toISOString(),
      });
    } catch (err) { next(err); }
  });

  return router;
}

module.exports = createReportRoutes;
