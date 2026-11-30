import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3, Search, RefreshCw, ChevronLeft, ChevronRight, Loader2,
  Users, Cake, Heart, Package, Wallet, Boxes, ArchiveX, History,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { hasPermission } from '../utils/permissions';
import { exportReport } from '../utils/reportExport';

const REPORT_TYPES = [
  { id: 'devotees', label: 'Devotee Reports', icon: Users },
  { id: 'birthdays', label: 'Birthday Reports', icon: Cake },
  { id: 'anniversaries', label: 'Anniversary Reports', icon: Heart },
  { id: 'parcels', label: 'Parcel Reports', icon: Package },
  { id: 'funds', label: 'Fund Receipt Reports', icon: Wallet, financial: true },
  { id: 'expenses', label: 'Expense Reports', icon: Wallet, financial: true },
  { id: 'inventory', label: 'Inventory Reports', icon: Boxes },
  { id: 'removals', label: 'Removal Reports', icon: ArchiveX },
  { id: 'activity', label: 'Staff Activity Reports', icon: History },
];

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const CATEGORIES = {
  parcels: ['Ready to Dispatched', 'Dispatched', 'In Transit', 'Delivered', 'Return'],
  funds: ['temple_allocation', 'devotee_donation'],
  expenses: ['Box Expenses', 'Prasadam Expenses', 'Packaging Expenses', 'Courier Expenses', 'Fuel Expenses', 'Miscellaneous Expenses'],
  inventory: ['opening', 'purchase', 'usage', 'damage', 'adjustment'],
  removals: ['birthday', 'anniversary', 'parcel'],
};

const COLUMNS = {
  devotees: [{ key: 'devotee_id', label: 'Devotee ID' }, { key: 'full_name', label: 'Name' }, { key: 'contact_no', label: 'Phone' }, { key: 'town_city', label: 'City' }, { key: 'is_verified', label: 'Verified' }],
  birthdays: [{ key: 'devotee_id', label: 'Devotee ID' }, { key: 'full_name', label: 'Name' }, { key: 'dob', label: 'DOB' }, { key: 'contact_no', label: 'Phone' }],
  anniversaries: [{ key: 'devotee_id', label: 'Devotee ID' }, { key: 'full_name', label: 'Name' }, { key: 'spouses_name', label: 'Spouse' }, { key: 'anniversary_date', label: 'Anniversary' }],
  parcels: [{ key: 'parcel_code', label: 'Parcel Code' }, { key: 'full_name', label: 'Name' }, { key: 'workflow_status', label: 'Status' }, { key: 'delivery_method', label: 'Method' }, { key: 'parcel_category', label: 'Category' }, { key: 'delivery_date', label: 'Delivery Date' }],
  funds: [{ key: 'receipt_no', label: 'Receipt' }, { key: 'txn_date', label: 'Date' }, { key: 'source', label: 'Source' }, { key: 'donor_name', label: 'Donor' }, { key: 'amount', label: 'Amount' }, { key: 'payment_mode', label: 'Mode' }, { key: 'approval_status', label: 'Status' }],
  expenses: [{ key: 'expense_no', label: 'Expense' }, { key: 'txn_date', label: 'Date' }, { key: 'category', label: 'Category' }, { key: 'description', label: 'Description' }, { key: 'amount', label: 'Amount' }, { key: 'payment_mode', label: 'Mode' }, { key: 'approval_status', label: 'Status' }],
  inventory: [{ key: 'movement_no', label: 'Movement' }, { key: 'movement_date', label: 'Date' }, { key: 'item_name', label: 'Item' }, { key: 'movement_type', label: 'Type' }, { key: 'quantity', label: 'Qty' }, { key: 'vendor', label: 'Vendor' }],
  removals: [{ key: 'full_name', label: 'Name' }, { key: 'category', label: 'Category' }, { key: 'reason', label: 'Reason' }, { key: 'removed_at', label: 'Removed At' }, { key: 'removed_by_name', label: 'Removed By' }],
  activity: [{ key: 'created_at', label: 'Date' }, { key: 'user_name', label: 'Staff' }, { key: 'action', label: 'Action' }, { key: 'entity_type', label: 'Entity' }, { key: 'details', label: 'Details' }],
};

export default function Reports({ user }) {
  const toast = useToast();
  const allowed = REPORT_TYPES.filter((r) => {
    if (r.financial) return user?.role === 'admin' || hasPermission(user, 'finance_reports');
    return hasPermission(user, 'reports') || user?.role === 'admin';
  });
  const [type, setType] = useState(allowed[0]?.id || 'devotees');
  const [filters, setFilters] = useState({ from: '', to: '', month: '', year: String(new Date().getFullYear()), status: '', category: '', delivery_type: '', staff_id: '', payment_mode: '', search: '' });
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [staff, setStaff] = useState([]);
  const limit = 50;

  useEffect(() => {
    apiRequest('/api/users', { cache: true })
      .then((r) => setStaff(r.users || []))
      .catch(() => {});
  }, []);

  useEffect(() => { setPage(1); }, [type, filters.month, filters.year, filters.status, filters.category, filters.delivery_type, filters.staff_id, filters.payment_mode, filters.from, filters.to]);

  const buildParams = (includeExport = false) => {
    const p = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v) p.set(k, String(v)); });
    p.set('page', String(page));
    p.set('limit', String(limit));
    if (includeExport) p.set('export', '1');
    return p.toString();
  };

  const load = async () => {
    setLoading(true);
    try {
      const r = await apiRequest(`/api/reports/${type}?${buildParams(false)}`, { cache: false });
      setRows(r.rows || []);
      setTotal(r.total || 0);
    } catch (err) { toast.error(err.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [type, page, filters]);

  const exportData = async (format) => {
    try {
      const r = await apiRequest(`/api/reports/${type}?${buildParams(true)}&limit=500`, { cache: false });
      const columns = type === 'parcels' && format === 'pdf'
        ? [
            { key: 'full_name', label: 'Devotee Name' },
            { key: 'contact_no', label: 'Mobile Number' },
            { key: 'full_address', label: 'Address' },
            { key: 'parcel_category', label: 'Category' },
          ]
        : (COLUMNS[type] || []);
      await exportReport({
        format,
        title: REPORT_TYPES.find((x) => x.id === type)?.label || 'Report',
        headers: columns.map((c) => c.label),
        rows: (r.rows || []).map((row) => columns.map((c) => row[c.key] ?? '')),
        filters,
        filename: `ISKCON_${type}_report`,
      });
      toast.success(`${format.toUpperCase()} export ready.`);
    } catch (err) { toast.error(err.message); }
  };

  const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value }));
  const columns = COLUMNS[type] || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><BarChart3 className="h-5 w-5" /></span>
          <div>
            <h1 className="text-base font-bold text-slate-900">Reports & Analytics</h1>
            <p className="text-xs text-slate-500">Central filtered reporting with Excel, PDF and CSV export</p>
          </div>
        </div>
        <button type="button" onClick={load} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {allowed.map((r) => {
          const Icon = r.icon;
          return <button key={r.id} type="button" onClick={() => setType(r.id)} className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${type === r.id ? 'bg-indigo-50 text-indigo-800 ring-1 ring-indigo-300' : 'text-slate-600 hover:bg-slate-100'}`}><Icon className="h-3.5 w-3.5" /> {r.label}</button>;
        })}
      </div>

      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <label><span className="mb-1 block text-[11px] font-semibold text-slate-600">From Date</span><input type="date" value={filters.from} onChange={(e) => setFilter('from', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></label>
          <label><span className="mb-1 block text-[11px] font-semibold text-slate-600">To Date</span><input type="date" value={filters.to} onChange={(e) => setFilter('to', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></label>
          <label><span className="mb-1 block text-[11px] font-semibold text-slate-600">Month</span><select value={filters.month} onChange={(e) => setFilter('month', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"><option value="">All Months</option>{MONTHS.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}</select></label>
          <label><span className="mb-1 block text-[11px] font-semibold text-slate-600">Year</span><input value={filters.year} onChange={(e) => setFilter('year', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></label>
          <label><span className="mb-1 block text-[11px] font-semibold text-slate-600">Status</span><input value={filters.status} onChange={(e) => setFilter('status', e.target.value)} placeholder="Status" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></label>
          <label><span className="mb-1 block text-[11px] font-semibold text-slate-600">Category</span><select value={filters.category} onChange={(e) => setFilter('category', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"><option value="">All Categories</option>{(CATEGORIES[type] || []).map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
          <label><span className="mb-1 block text-[11px] font-semibold text-slate-600">Delivery Type</span><select value={filters.delivery_type} onChange={(e) => setFilter('delivery_type', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"><option value="">All</option><option value="self_delivery">Self Delivery</option><option value="delhivery">Courier</option></select></label>
          <label><span className="mb-1 block text-[11px] font-semibold text-slate-600">Staff Member</span><select value={filters.staff_id} onChange={(e) => setFilter('staff_id', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"><option value="">All Staff</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label><span className="mb-1 block text-[11px] font-semibold text-slate-600">Payment Mode</span><select value={filters.payment_mode} onChange={(e) => setFilter('payment_mode', e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"><option value="">All Modes</option><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option></select></label>
          <label className="relative"><span className="mb-1 block text-[11px] font-semibold text-slate-600">Search</span><Search className="absolute top-7 left-3 h-3.5 w-3.5 text-slate-400" /><input value={filters.search} onChange={(e) => setFilter('search', e.target.value)} placeholder="Search records..." className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-8 text-xs" /></label>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <span className="text-xs text-slate-500">{total} record(s) · Page {page} of {Math.max(1, Math.ceil(total / limit))}</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => exportData('xlsx')} className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white">Excel</button>
            <button type="button" onClick={() => exportData('pdf')} className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white">PDF</button>
            <button type="button" onClick={() => exportData('csv')} className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold">CSV</button>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading report...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-xs">
              <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500"><tr>{columns.map((c) => <th key={c.key} className="px-3 py-2">{c.label}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r, idx) => <tr key={r.id || idx} className="text-slate-700">{columns.map((c) => <td key={c.key} className="px-3 py-2">{String(r[c.key] ?? '—')}</td>)}</tr>)}
                {rows.length === 0 && <tr><td colSpan={columns.length} className="px-3 py-10 text-center text-slate-400">No records match the selected filters.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-3">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /> Previous</button>
          <button type="button" disabled={page * limit >= total} onClick={() => setPage((p) => p + 1)} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs disabled:opacity-40">Next <ChevronRight className="h-3.5 w-3.5" /></button>
        </div>
      </div>
    </div>
  );
}
