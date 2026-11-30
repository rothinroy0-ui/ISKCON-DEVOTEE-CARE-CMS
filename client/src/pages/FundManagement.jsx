import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Wallet, LayoutDashboard, HandCoins, ReceiptText, Boxes, Landmark,
  Fuel, FileBarChart, LockKeyhole, Plus, Check, X, Search, Download,
  Printer, RefreshCw, AlertTriangle, Loader2, ImagePlus, Pencil,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';
import QuickExport from '../components/QuickExport';
import { hasPermission } from '../utils/permissions';

const SECTIONS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, perm: 'finance' },
  { id: 'funds', label: 'Fund Receipts', icon: HandCoins, perm: 'finance' },
  { id: 'expenses', label: 'Expenses', icon: ReceiptText, perm: 'finance' },
  { id: 'inventory', label: 'Inventory', icon: Boxes, perm: 'finance_inventory' },
  { id: 'accounts', label: 'Cash & Bank', icon: Landmark, perm: 'finance' },
  { id: 'fuel', label: 'Fuel & Trips', icon: Fuel, perm: 'finance' },
  { id: 'reports', label: 'Monthly Reports', icon: FileBarChart, perm: 'finance_reports' },
  { id: 'closing', label: 'Monthly Closing', icon: LockKeyhole, perm: 'finance_close' },
];

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function imageToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read image'));
    reader.readAsDataURL(file);
  });
}

function Field({ label, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-[11px] font-semibold text-slate-600">{label}</span>
      {children}
    </label>
  );
}

function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function StatCard({ label, value, tone = 'indigo', hint }) {
  const tones = {
    indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
    emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    amber: 'bg-amber-50 text-amber-700 ring-amber-200',
    rose: 'bg-rose-50 text-rose-700 ring-rose-200',
    slate: 'bg-slate-50 text-slate-700 ring-slate-200',
  };
  return (
    <div className={`rounded-2xl p-4 ring-1 ${tones[tone]}`}>
      <div className="text-[11px] font-bold uppercase tracking-wider opacity-70">{label}</div>
      <div className="mt-1 text-xl font-black">{value}</div>
      {hint && <div className="mt-0.5 text-[10px] opacity-70">{hint}</div>}
    </div>
  );
}

export default function FundManagement({ user }) {
  const toast = useToast();
  const confirm = useConfirm();
  const canApprove = hasPermission(user, 'finance_approve') || user?.role === 'admin';
  const canClose = hasPermission(user, 'finance_close') || user?.role === 'admin';
  const canInventory = hasPermission(user, 'finance_inventory') || user?.role === 'admin';

  const allowed = SECTIONS.filter((s) => hasPermission(user, s.perm) || user?.role === 'admin');
  const [section, setSection] = useState(allowed[0]?.id || 'dashboard');
  const [month, setMonth] = useState(String(new Date().getMonth() + 1));
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [bootstrap, setBootstrap] = useState({ accounts: [], inventoryItems: [], trips: [], fundSources: [], paymentModes: [], expenseCategories: [], movementTypes: [] });
  const [summary, setSummary] = useState(null);
  const [funds, setFunds] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [movements, setMovements] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [closings, setClosings] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [report, setReport] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [modal, setModal] = useState(null);
  const [saving, setSaving] = useState(false);
  const [photo, setPhoto] = useState('');
  const [form, setForm] = useState({});

  const monthValue = `${year}-${month.padStart(2, '0')}-01`;

  const loadBootstrap = useCallback(async () => {
    try {
      const r = await apiRequest('/api/finance/bootstrap', { cache: false });
      setBootstrap(r);
      setForm((f) => ({
        ...f,
        source: r.fundSources?.[0] || '',
        category: r.expenseCategories?.[0] || '',
        payment_mode: r.paymentModes?.[0] || '',
        movement_type: 'purchase',
        item_id: r.inventoryItems?.[0]?.id || '',
      }));
    } catch (err) { toast.error(err.message); }
  }, [toast]);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const r = await apiRequest(`/api/finance/dashboard?month=${monthValue}`, { cache: false });
      setSummary(r);
    } catch (err) { toast.error(err.message); }
    finally { setLoading(false); }
  }, [monthValue, toast]);

  const loadLists = useCallback(async () => {
    setLoading(true);
    try {
      const jobs = {
        dashboard: () => loadSummary(),
        funds: () => apiRequest('/api/finance/funds', { cache: false }).then((r) => setFunds(r.funds || [])),
        expenses: () => apiRequest('/api/finance/expenses', { cache: false }).then((r) => setExpenses(r.expenses || [])),
        inventory: () => apiRequest('/api/finance/inventory/movements', { cache: false }).then((r) => setMovements(r.movements || [])),
        accounts: () => apiRequest('/api/finance/accounts/transactions', { cache: false }).then((r) => setTransactions(r.transactions || [])),
        fuel: () => apiRequest('/api/finance/expenses', { cache: false }).then((r) => setExpenses((r.expenses || []).filter((e) => e.category === 'Fuel Expenses'))),
        reports: () => apiRequest(`/api/finance/report?month=${monthValue}`, { cache: false }).then(setReport),
        closing: async () => {
          const [c, b] = await Promise.all([
            apiRequest('/api/finance/closings', { cache: false }),
            apiRequest('/api/finance/budgets', { cache: false }),
          ]);
          setClosings(c.closings || []);
          setBudgets(b.budgets || []);
        },
      };
      await (jobs[section] || jobs.dashboard)();
    } catch (err) { toast.error(err.message); }
    finally { setLoading(false); }
  }, [section, monthValue, loadSummary, toast]);

  useEffect(() => { loadBootstrap(); }, [loadBootstrap]);
  useEffect(() => { loadLists(); }, [loadLists]);

  const openModal = (name, data = {}) => {
    setForm({ ...data });
    setPhoto(data.receipt_image || data.receipt_proof || '');
    setModal(name);
  };

  const submit = async (path, payload, message) => {
    setSaving(true);
    try {
      await apiRequest(path, { method: 'POST', body: JSON.stringify(payload) });
      toast.success(message);
      setModal(null);
      await loadLists();
      await loadSummary();
    } catch (err) { toast.error(err.message); }
    finally { setSaving(false); }
  };

  const act = async (id, action, message) => {
    const ok = await confirm({ title: message, message: `Confirm: ${message}?`, confirmText: 'Yes', variant: 'warning' });
    if (!ok) return;
    await submit(`/api/finance/${action}`, { reason: message }, message);
  };

  const filtered = (rows) => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
  };

  const exportPdf = async (title, columns, rows) => {
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
      const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 28;
      const maroon = [153, 27, 27];
      const slate = [100, 116, 139];

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(15);
      doc.setTextColor(...maroon);
      doc.text('ISKCON Durgapur — Finance Report', margin, 36);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...slate);
      doc.text(title, margin, 52);
      doc.text(`Period: ${monthValue.slice(0, 7)} · Generated: ${new Date().toLocaleString()}`, margin, 64);
      doc.text(`Records: ${rows.length}`, pageWidth - margin, 52, { align: 'right' });
      doc.setDrawColor(...maroon);
      doc.setLineWidth(1.2);
      doc.line(margin, 72, pageWidth - margin, 72);

      autoTable(doc, {
        startY: 82,
        head: [columns],
        body: rows,
        theme: 'grid',
        styles: { fontSize: 7.5, cellPadding: 4, overflow: 'linebreak' },
        headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 7.5 },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        tableWidth: 'auto',
        margin: { left: margin, right: margin, bottom: 36 },
      });
      const pageCount = doc.internal.getNumberOfPages();
      for (let page = 1; page <= pageCount; page += 1) {
        doc.setPage(page);
        doc.setFontSize(8);
        doc.setTextColor(...slate);
        doc.text('ISKCON Radhapur Devotee Care · Finance Report', margin, pageHeight - 14);
        doc.text(`${page}/${pageCount}`, pageWidth - margin, pageHeight - 14, { align: 'right' });
      }
      doc.save(`${title.replace(/\s+/g, '_')}_${monthValue.slice(0, 7)}.pdf`);
    } catch (err) { toast.error(err.message); }
  };

  const exportExcel = async (filename, rows) => {
    try {
      const XLSX = await import('xlsx');
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Report');
      XLSX.writeFile(wb, filename);
    } catch (err) { toast.error(err.message); }
  };

  const imageInput = (onChange) => (
    <div className="mt-1 flex items-center gap-2">
      <input type="file" accept="image/*" className="hidden" id="fin-receipt" onChange={async (e) => {
        const file = e.target.files?.[0];
        if (file) onChange(await imageToDataUrl(file));
      }} />
      <button type="button" onClick={() => document.getElementById('fin-receipt')?.click()} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600">
        <ImagePlus className="h-3.5 w-3.5" /> Upload Receipt
      </button>
      {photo && <img src={photo} alt="Receipt" className="h-10 w-10 rounded-lg object-cover ring-1 ring-slate-200" />}
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><Wallet className="h-5 w-5" /></span>
          <div>
            <h1 className="text-base font-bold text-slate-900">Fund Management</h1>
            <p className="text-xs text-slate-500">Parcel Department · Finance & Inventory</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={month} onChange={(e) => setMonth(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-xs">
            {MONTHS.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
          </select>
          <select value={year} onChange={(e) => setYear(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-xs">
            {[year, String(Number(year) - 1), String(Number(year) + 1)].map((y) => <option key={y}>{y}</option>)}
          </select>
          <button type="button" onClick={loadLists} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {allowed.map((s) => {
          const Icon = s.icon;
          return (
            <button key={s.id} type="button" onClick={() => setSection(s.id)} className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${section === s.id ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-300' : 'text-slate-600 hover:bg-slate-100'}`}>
              <Icon className="h-3.5 w-3.5" /> {s.label}
            </button>
          );
        })}
      </div>

      {loading && <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading...</div>}

      {section === 'dashboard' && summary && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            <StatCard label="Opening Balance" value={money(summary.openingBalance)} tone="slate" />
            <StatCard label="Temple Funds" value={money(summary.templeFunds)} tone="emerald" />
            <StatCard label="Devotee Donations" value={money(summary.donations)} tone="emerald" />
            <StatCard label="Total Expenses" value={money(summary.totalExpense)} tone="rose" />
            <StatCard label="Cash Balance" value={money(summary.cashBalance)} tone="indigo" />
            <StatCard label="Bank / UPI Balance" value={money(summary.bankBalance)} tone="indigo" />
            <StatCard label="Closing Balance" value={money(summary.closingBalance)} tone="emerald" />
            <StatCard label="Pending Approvals" value={summary.pendingApprovals} tone="amber" />
            <StatCard label="Missing Receipts" value={summary.missingReceipts} tone="rose" />
            <StatCard label="Budget Utilization" value={`${summary.budgetUtilization}%`} tone="amber" hint={`${money(summary.budgetUsed)} of ${money(summary.budgetTotal)}`} />
            <StatCard label="Low Stock Alerts" value={summary.lowStock?.length || 0} tone="rose" />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
              <h3 className="text-sm font-bold text-slate-900">Expenses by Category</h3>
              <div className="mt-3 space-y-2">
                {Object.entries(summary.byCategory || {}).map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-slate-600">{k}</span>
                    <span className="font-bold text-slate-900">{money(v)}</span>
                  </div>
                ))}
                {Object.keys(summary.byCategory || {}).length === 0 && <p className="text-xs text-slate-400">No approved expenses yet.</p>}
              </div>
            </div>
            <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
              <h3 className="text-sm font-bold text-slate-900">Low Stock Alerts</h3>
              <div className="mt-3 space-y-2">
                {(summary.lowStock || []).map((i) => (
                  <div key={i.id} className="flex items-center justify-between gap-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    <span className="font-semibold">{i.name}</span>
                    <span>{Number(i.closing_stock)} / min {Number(i.min_stock_level)}</span>
                  </div>
                ))}
                {(summary.lowStock || []).length === 0 && <p className="text-xs text-slate-400">All stock levels are healthy.</p>}
              </div>
            </div>
          </div>
        </div>
      )}

      {section === 'funds' && (
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">Fund Receipts ({funds.length})</h3>
            <div className="flex gap-2">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search..." className="rounded-xl border border-slate-300 px-3 py-2 text-xs" />
              <button type="button" onClick={() => openModal('fund')} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"><Plus className="h-3.5 w-3.5" /> Add Fund</button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-xs">
              <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500"><tr><th className="px-3 py-2">Receipt</th><th>Date</th><th>Source</th><th>Donor</th><th>Amount</th><th>Mode</th><th>Status</th><th></th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {filtered(funds).map((f) => (
                  <tr key={f.id} className="text-slate-700">
                    <td className="px-3 py-2 font-mono font-semibold">{f.receipt_no}</td>
                    <td>{f.txn_date}</td>
                    <td>{f.source === 'temple_allocation' ? 'Temple Allocation' : 'Devotee Donation'}</td>
                    <td>{f.donor_name || '—'}</td>
                    <td className="font-bold">{money(f.amount)}</td>
                    <td>{f.payment_mode}</td>
                    <td><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${f.approval_status === 'approved' ? 'bg-emerald-50 text-emerald-700' : f.approval_status === 'rejected' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'}`}>{f.approval_status}</span></td>
                    <td className="whitespace-nowrap">
                      {canApprove && f.approval_status === 'pending' && (<><button type="button" onClick={() => act(f.id, `funds/${f.id}/approve`, 'Approve fund receipt')} className="mr-2 text-emerald-600">Approve</button><button type="button" onClick={() => act(f.id, `funds/${f.id}/reject`, 'Reject fund receipt')} className="text-rose-600">Reject</button></>)}
                      {canClose && f.approval_status === 'approved' && !f.is_reversal && <button type="button" onClick={() => act(f.id, `funds/${f.id}/reverse`, 'Reverse fund receipt')} className="text-indigo-600">Reverse</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'expenses' && (
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">Expenses ({expenses.length})</h3>
            <div className="flex gap-2">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search..." className="rounded-xl border border-slate-300 px-3 py-2 text-xs" />
              <button type="button" onClick={() => openModal('expense')} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"><Plus className="h-3.5 w-3.5" /> Add Expense</button>
              <QuickExport
                rows={filtered(expenses)}
                headers={[
                  { key: 'expense_no', label: 'Expense ID' },
                  { key: 'txn_date', label: 'Date' },
                  { key: 'category', label: 'Category' },
                  { key: 'description', label: 'Description' },
                  { key: 'amount', label: 'Amount' },
                  { key: 'payment_mode', label: 'Mode' },
                  { key: 'approval_status', label: 'Status' },
                ]}
                title="Expense Report"
                filename="ISKCON_expenses"
                filters={{ month: monthValue.slice(0, 7), search }}
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-xs">
              <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500"><tr><th className="px-3 py-2">Expense</th><th>Date</th><th>Category</th><th>Description</th><th>Vendor</th><th>Bill</th><th>Amount</th><th>Mode</th><th>Status</th><th></th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {filtered(expenses).map((e) => (
                  <tr key={e.id} className="text-slate-700">
                    <td className="px-3 py-2 font-mono font-semibold">{e.expense_no}</td>
                    <td>{e.txn_date}</td><td>{e.category}</td><td>{e.description || '—'}</td>
                    <td>{e.vendor || '—'}</td><td>{e.bill_number || '—'}</td>
                    <td className="font-bold">{money(e.amount)}</td><td>{e.payment_mode}</td>
                    <td><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${e.approval_status === 'approved' ? 'bg-emerald-50 text-emerald-700' : e.approval_status === 'rejected' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'}`}>{e.approval_status}</span></td>
                    <td className="whitespace-nowrap">
                      {canApprove && e.approval_status === 'pending' && (<><button type="button" onClick={() => act(e.id, `expenses/${e.id}/approve`, 'Approve expense')} className="mr-2 text-emerald-600">Approve</button><button type="button" onClick={() => act(e.id, `expenses/${e.id}/reject`, 'Reject expense')} className="text-rose-600">Reject</button></>)}
                      {canClose && e.approval_status === 'approved' && !e.is_reversal && <button type="button" onClick={() => act(e.id, `expenses/${e.id}/reverse`, 'Reverse expense')} className="text-indigo-600">Reverse</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'inventory' && canInventory && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {bootstrap.inventoryItems?.map((i) => {
              const stock = summary?.inventory?.find((s) => s.id === i.id);
              return <div key={i.id} className="rounded-xl bg-white p-3 ring-1 ring-slate-200"><div className="text-[11px] font-semibold text-slate-500">{i.name}</div><div className="mt-1 text-lg font-black text-slate-900">{Number(stock?.closing_stock || 0)} <span className="text-[10px] text-slate-400">{i.unit}</span></div><div className="text-[10px] text-slate-400">Min {Number(i.min_stock_level)}</div></div>;
            })}
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Stock Movements ({movements.length})</h3>
              <button type="button" onClick={() => openModal('movement')} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"><Plus className="h-3.5 w-3.5" /> Add Movement</button>
              <QuickExport
                rows={filtered(movements)}
                headers={[
                  { key: 'movement_no', label: 'Movement' },
                  { key: 'movement_date', label: 'Date' },
                  { key: 'item_name', label: 'Item' },
                  { key: 'movement_type', label: 'Type' },
                  { key: 'quantity', label: 'Qty' },
                  { key: 'vendor', label: 'Vendor' },
                ]}
                title="Inventory Report"
                filename="ISKCON_inventory"
                filters={{ month: monthValue.slice(0, 7), search }}
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-xs">
                <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500"><tr><th className="px-3 py-2">Movement</th><th>Date</th><th>Item</th><th>Type</th><th>Qty</th><th>Parcel</th><th>Vendor</th><th>Remarks</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered(movements).map((m) => <tr key={m.id}><td className="px-3 py-2 font-mono">{m.movement_no}</td><td>{m.movement_date}</td><td>{m.item_name}</td><td>{m.movement_type}</td><td>{Number(m.quantity)}</td><td>{m.parcel_id || '—'}</td><td>{m.vendor || '—'}</td><td>{m.remarks || '—'}</td></tr>)}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {section === 'accounts' && (
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">Cash & Bank Transactions ({transactions.length})</h3>
            <button type="button" onClick={() => openModal('account')} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"><Plus className="h-3.5 w-3.5" /> New Transfer</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-xs">
              <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500"><tr><th className="px-3 py-2">Txn</th><th>Date</th><th>Account</th><th>Type</th><th>Direction</th><th>Amount</th><th>Description</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {filtered(transactions).map((t) => <tr key={t.id}><td className="px-3 py-2 font-mono">{t.txn_no}</td><td>{t.txn_date}</td><td>{t.account_name}</td><td>{t.txn_type}</td><td>{t.direction === 'in' ? 'Credit' : 'Debit'}</td><td className="font-bold">{money(t.amount)}</td><td>{t.description || '—'}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'fuel' && (
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">Fuel Expenses ({expenses.length})</h3>
            <button type="button" onClick={() => openModal('fuel')} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"><Plus className="h-3.5 w-3.5" /> Record Fuel</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-xs">
              <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500"><tr><th className="px-3 py-2">Expense</th><th>Date</th><th>Trip</th><th>Devotees</th><th>Areas</th><th>Amount</th><th>Status</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {filtered(expenses).map((e) => <tr key={e.id}><td className="px-3 py-2 font-mono">{e.expense_no}</td><td>{e.txn_date}</td><td>{bootstrap.trips?.find((t) => t.id === e.trip_id)?.trip_code || '—'}</td><td>{e.devotees_served || '—'}</td><td>{e.areas_covered || '—'}</td><td className="font-bold">{money(e.amount)}</td><td>{e.approval_status}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'reports' && report && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => exportPdf('Monthly Financial Statement', ['Particulars', 'Amount'], Object.entries({ 'Opening Balance': report.summary.openingBalance, 'Temple Funds': report.summary.templeFunds, 'Devotee Donations': report.summary.donations, 'Total Expenses': report.summary.totalExpense, 'Closing Balance': report.summary.closingBalance }).map(([k, v]) => [k, money(v)]))} className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white"><Download className="h-3.5 w-3.5" /> PDF</button>
            <button type="button" onClick={() => exportExcel(`ISKCON_Finance_${monthValue.slice(0,7)}.xlsx`, [...report.funds.map((f) => ({ type: 'Fund', id: f.receipt_no, date: f.txn_date, amount: f.amount, mode: f.payment_mode })), ...report.expenses.map((e) => ({ type: 'Expense', id: e.expense_no, date: e.txn_date, amount: e.amount, mode: e.payment_mode }))])} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"><Download className="h-3.5 w-3.5" /> Excel</button>
            <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"><Printer className="h-3.5 w-3.5" /> Print</button>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="Opening Balance" value={money(report.summary.openingBalance)} />
            <StatCard label="Temple Funds" value={money(report.summary.templeFunds)} tone="emerald" />
            <StatCard label="Donations" value={money(report.summary.donations)} tone="emerald" />
            <StatCard label="Closing Balance" value={money(report.summary.closingBalance)} tone="emerald" />
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
            <h3 className="text-sm font-bold text-slate-900">Statement · {monthValue.slice(0, 7)}</h3>
            <div className="mt-3 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
              <div><h4 className="font-bold text-slate-700">Category-wise Expenses</h4>{Object.entries(report.summary.byCategory || {}).map(([k, v]) => <div key={k} className="flex justify-between py-1"><span>{k}</span><span>{money(v)}</span></div>)}</div>
              <div><h4 className="font-bold text-slate-700">Payment Mode-wise Expenses</h4>{Object.entries(report.summary.byMode || {}).map(([k, v]) => <div key={k} className="flex justify-between py-1 capitalize"><span>{k}</span><span>{money(v)}</span></div>)}</div>
              <div><h4 className="font-bold text-slate-700">Inventory Purchases</h4>{report.movements.filter((m) => m.movement_type === 'purchase').map((m) => <div key={m.id} className="flex justify-between py-1"><span>{m.item_name}</span><span>{Number(m.quantity)}</span></div>)}</div>
              <div><h4 className="font-bold text-slate-700">Fuel Report</h4>{report.expenses.filter((e) => e.category === 'Fuel Expenses').map((e) => <div key={e.id} className="flex justify-between py-1"><span>{e.expense_no}</span><span>{money(e.amount)}</span></div>)}</div>
            </div>
            <div className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-500">Prepared By: ____________ &nbsp; Verified By: ____________ &nbsp; Approved By: ____________</div>
          </div>
        </div>
      )}

      {section === 'closing' && canClose && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
            <h3 className="text-sm font-bold text-slate-900">Close Month · {monthValue.slice(0, 7)}</h3>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Prepared By"><input id="prep-by" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
              <Field label="Verified By"><input id="verify-by" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
              <Field label="Notes"><input id="close-notes" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => submit('/api/finance/closing', { month: monthValue, prepared_by: document.getElementById('prep-by')?.value, verified_by: document.getElementById('verify-by')?.value, notes: document.getElementById('close-notes')?.value }, 'Month closed successfully')} className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white">Close Month</button>
              <button type="button" onClick={() => openModal('budget')} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold">Set Budget</button>
              <button type="button" onClick={() => openModal('adjustment')} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold">New Adjustment</button>
            </div>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
            <h3 className="text-sm font-bold text-slate-900">Closed Months ({closings.length})</h3>
            <div className="mt-3 space-y-2">
              {closings.map((c) => <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs"><span className="font-bold">{c.month.slice(0, 7)} · {money(c.closing_balance)}</span><span className="text-slate-500">{c.prepared_by || '—'} / {c.verified_by || '—'}</span>{c.status === 'closed' && <button type="button" onClick={() => submit(`/api/finance/closing/${c.month}/reopen`, {}, 'Month reopened')} className="text-indigo-600">Reopen</button>}</div>)}
              {closings.length === 0 && <p className="text-xs text-slate-400">No months closed yet.</p>}
            </div>
          </div>
        </div>
      )}

      {modal === 'fund' && (
        <Modal title="Add Fund Receipt" onClose={() => setModal(null)}>
          <form onSubmit={(e) => { e.preventDefault(); submit('/api/finance/funds', { ...form, txn_date: form.txn_date || new Date().toISOString().slice(0, 10), amount: Number(form.amount), receipt_proof: photo }, 'Fund receipt created'); }} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Date"><input type="date" value={form.txn_date || ''} onChange={(e) => setForm({ ...form, txn_date: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Source"><select value={form.source || ''} onChange={(e) => setForm({ ...form, source: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">{bootstrap.fundSources?.map((s) => <option key={s} value={s}>{s === 'temple_allocation' ? 'Temple Allocation' : 'Devotee Donation'}</option>)}</select></Field>
            <Field label="Donor Name (optional)"><input value={form.donor_name || ''} onChange={(e) => setForm({ ...form, donor_name: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Amount"><input type="number" min="1" step="0.01" value={form.amount || ''} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Payment Mode"><select value={form.payment_mode || ''} onChange={(e) => setForm({ ...form, payment_mode: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">{bootstrap.paymentModes?.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}</select></Field>
            <Field label="Received By"><input value={form.received_by || ''} onChange={(e) => setForm({ ...form, received_by: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Purpose Restriction"><input value={form.purpose_restriction || ''} onChange={(e) => setForm({ ...form, purpose_restriction: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Remarks"><input value={form.remarks || ''} onChange={(e) => setForm({ ...form, remarks: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <div className="sm:col-span-2"><span className="mb-1 block text-[11px] font-semibold text-slate-600">Receipt Proof</span>{imageInput(setPhoto)}</div>
            <div className="sm:col-span-2 flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40">Save Fund</button></div>
          </form>
        </Modal>
      )}

      {modal === 'expense' && (
        <Modal title="Add Expense" onClose={() => setModal(null)}>
          <form onSubmit={(e) => { e.preventDefault(); submit('/api/finance/expenses', { ...form, txn_date: form.txn_date || new Date().toISOString().slice(0, 10), amount: Number(form.amount), quantity: Number(form.quantity) || 1, receipt_image: photo }, 'Expense created'); }} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Date"><input type="date" value={form.txn_date || ''} onChange={(e) => setForm({ ...form, txn_date: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Category"><select value={form.category || ''} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">{bootstrap.expenseCategories?.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Description"><input value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Quantity"><input type="number" min="1" value={form.quantity || 1} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Amount"><input type="number" min="1" step="0.01" value={form.amount || ''} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Payment Mode"><select value={form.payment_mode || ''} onChange={(e) => setForm({ ...form, payment_mode: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">{bootstrap.paymentModes?.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}</select></Field>
            <Field label="Paid By"><input value={form.paid_by || ''} onChange={(e) => setForm({ ...form, paid_by: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Vendor"><input value={form.vendor || ''} onChange={(e) => setForm({ ...form, vendor: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Bill Number"><input value={form.bill_number || ''} onChange={(e) => setForm({ ...form, bill_number: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Remarks"><input value={form.remarks || ''} onChange={(e) => setForm({ ...form, remarks: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <div className="sm:col-span-2"><span className="mb-1 block text-[11px] font-semibold text-slate-600">Bill / Receipt Image</span>{imageInput(setPhoto)}</div>
            <div className="sm:col-span-2 flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40">Save Expense</button></div>
          </form>
        </Modal>
      )}

      {modal === 'movement' && (
        <Modal title="Add Stock Movement" onClose={() => setModal(null)}>
          <form onSubmit={(e) => { e.preventDefault(); submit('/api/finance/inventory/movements', { ...form, item_id: Number(form.item_id), quantity: Number(form.quantity), parcel_id: form.parcel_id ? Number(form.parcel_id) : null, receipt_image: photo }, 'Stock movement recorded'); }} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Date"><input type="date" value={form.movement_date || ''} onChange={(e) => setForm({ ...form, movement_date: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Item"><select value={form.item_id || ''} onChange={(e) => setForm({ ...form, item_id: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">{bootstrap.inventoryItems?.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
            <Field label="Type"><select value={form.movement_type || 'purchase'} onChange={(e) => setForm({ ...form, movement_type: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">{bootstrap.movementTypes?.map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
            <Field label="Quantity"><input type="number" min="1" step="0.01" value={form.quantity || ''} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            {form.movement_type === 'adjustment' && <Field label="Adjustment Direction"><select value={form.adjustment_sign || 1} onChange={(e) => setForm({ ...form, adjustment_sign: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"><option value="1">Increase (+)</option><option value="-1">Decrease (−)</option></select></Field>}
            <Field label="Parcel ID (for usage)"><input type="number" value={form.parcel_id || ''} onChange={(e) => setForm({ ...form, parcel_id: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Vendor"><input value={form.vendor || ''} onChange={(e) => setForm({ ...form, vendor: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Unit Cost"><input type="number" step="0.01" value={form.unit_cost || ''} onChange={(e) => setForm({ ...form, unit_cost: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Remarks"><input value={form.remarks || ''} onChange={(e) => setForm({ ...form, remarks: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <div className="sm:col-span-2">{imageInput(setPhoto)}</div>
            <div className="sm:col-span-2 flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40">Save Movement</button></div>
          </form>
        </Modal>
      )}

      {modal === 'account' && (
        <Modal title="Cash / Bank Transfer" onClose={() => setModal(null)}>
          <form onSubmit={(e) => { e.preventDefault(); submit('/api/finance/accounts/transactions', { ...form, account_id: Number(form.account_id), counterpart_account_id: Number(form.counterpart_account_id), amount: Number(form.amount) }, 'Transaction recorded'); }} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Date"><input type="date" value={form.txn_date || ''} onChange={(e) => setForm({ ...form, txn_date: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Type"><select value={form.txn_type || 'cash_deposit'} onChange={(e) => setForm({ ...form, txn_type: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"><option value="cash_deposit">Cash Deposit (Cash → Bank)</option><option value="cash_withdrawal">Cash Withdrawal (Bank → Cash)</option><option value="account_transfer">Account Transfer</option><option value="reimbursement">Reimbursement</option></select></Field>
            <Field label="From Account"><select value={form.account_id || ''} onChange={(e) => setForm({ ...form, account_id: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">{bootstrap.accounts?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
            <Field label="To Account"><select value={form.counterpart_account_id || ''} onChange={(e) => setForm({ ...form, counterpart_account_id: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">{bootstrap.accounts?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
            <Field label="Amount"><input type="number" min="1" step="0.01" value={form.amount || ''} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Description"><input value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <div className="sm:col-span-2 flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40">Record Transfer</button></div>
          </form>
        </Modal>
      )}

      {modal === 'fuel' && (
        <Modal title="Record Fuel Expense" onClose={() => setModal(null)}>
          <form onSubmit={(e) => { e.preventDefault(); submit('/api/finance/fuel-expense', { ...form, trip_id: Number(form.trip_id), amount: Number(form.amount), devotees_served: Number(form.devotees_served) || null }, 'Fuel expense recorded'); }} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Trip"><select value={form.trip_id || ''} onChange={(e) => setForm({ ...form, trip_id: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"><option value="">Select trip...</option>{bootstrap.trips?.map((t) => <option key={t.id} value={t.id}>{t.trip_code} · {t.trip_name}</option>)}</select></Field>
            <Field label="Amount"><input type="number" min="1" step="0.01" value={form.amount || ''} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Devotees Served"><input type="number" value={form.devotees_served || ''} onChange={(e) => setForm({ ...form, devotees_served: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Areas Covered"><input value={form.areas_covered || ''} onChange={(e) => setForm({ ...form, areas_covered: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Payment Mode"><select value={form.payment_mode || 'cash'} onChange={(e) => setForm({ ...form, payment_mode: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">{bootstrap.paymentModes?.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}</select></Field>
            <Field label="Vendor"><input value={form.vendor || ''} onChange={(e) => setForm({ ...form, vendor: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <div className="sm:col-span-2 flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40">Save Fuel Expense</button></div>
          </form>
        </Modal>
      )}

      {modal === 'budget' && (
        <Modal title="Set Monthly Budget" onClose={() => setModal(null)}>
          <form onSubmit={(e) => { e.preventDefault(); submit('/api/finance/budgets', { month: monthValue, category: form.category, budget_amount: Number(form.budget_amount) }, 'Budget saved'); }} className="space-y-3">
            <Field label="Category"><select value={form.category || bootstrap.expenseCategories?.[0]} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">{bootstrap.expenseCategories?.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Budget Amount"><input type="number" min="0" step="0.01" value={form.budget_amount || ''} onChange={(e) => setForm({ ...form, budget_amount: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white">Save Budget</button></div>
          </form>
        </Modal>
      )}

      {modal === 'adjustment' && (
        <Modal title="New Adjustment" onClose={() => setModal(null)}>
          <form onSubmit={(e) => { e.preventDefault(); submit('/api/finance/adjustments', { ...form, txn_date: form.txn_date || new Date().toISOString().slice(0, 10), amount_delta: Number(form.amount_delta) }, 'Adjustment recorded'); }} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Date"><input type="date" value={form.txn_date || ''} onChange={(e) => setForm({ ...form, txn_date: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Direction"><select value={form.direction || 'in'} onChange={(e) => setForm({ ...form, direction: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"><option value="in">Increase</option><option value="out">Decrease</option></select></Field>
            <Field label="Amount"><input type="number" min="1" step="0.01" value={form.amount_delta || ''} onChange={(e) => setForm({ ...form, amount_delta: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <Field label="Payment Mode"><select value={form.payment_mode || 'cash'} onChange={(e) => setForm({ ...form, payment_mode: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">{bootstrap.paymentModes?.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}</select></Field>
            <Field label="Reason" className="sm:col-span-2"><input required value={form.reason || ''} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></Field>
            <div className="sm:col-span-2 flex justify-end gap-2"><button type="button" onClick={() => setModal(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white">Save Adjustment</button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}
