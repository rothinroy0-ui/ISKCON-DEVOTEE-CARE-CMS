import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Boxes,
  CheckCircle2,
  Download,
  Loader2,
  Package,
  Pencil,
  Plus,
  Printer,
  Search,
  Send,
  Truck,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';

const LOT_TYPES = ['Courier', 'Local Delivery', 'Departmental'];
const LOT_STATUSES = [
  'Draft',
  'Open',
  'Partially Dispatched',
  'Fully Dispatched',
  'Completed',
  'Cancelled',
];
const CATEGORIES = ['Birthday Parcel', 'Anniversary Parcel', 'Regular Devotee Parcel', 'Special Mahaprasad Gift Box'];

const statusClass = (status) => {
  if (status === 'Completed') return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  if (status === 'Cancelled') return 'bg-rose-50 text-rose-700 ring-rose-200';
  if (status === 'Fully Dispatched') return 'bg-sky-50 text-sky-700 ring-sky-200';
  if (status === 'Partially Dispatched') return 'bg-orange-50 text-orange-700 ring-orange-200';
  if (status === 'Open') return 'bg-indigo-50 text-indigo-700 ring-indigo-200';
  return 'bg-slate-100 text-slate-700 ring-slate-200';
};

const today = () => new Date().toISOString().slice(0, 10);

function Modal({ title, subtitle, onClose, children, wide = false }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs">
      <div className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${wide ? 'max-w-4xl' : 'max-w-lg'}`}>
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div>
            <h3 className="text-sm font-bold text-slate-900">{title}</h3>
            {subtitle && <p className="mt-0.5 text-[11px] text-slate-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

const inputCls = 'w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:outline-none';
const labelCls = 'mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-600';

export default function ParcelLots({ user }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [summary, setSummary] = useState(null);
  const [lots, setLots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ q: '', status: '', type: '' });
  const [detail, setDetail] = useState(null);
  const [detailTab, setDetailTab] = useState('items');

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ lot_name: '', created_date: today(), parcel_type: 'Local Delivery', courier_partner: '', remarks: '' });

  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState('existing');
  const [available, setAvailable] = useState([]);
  const [addQuery, setAddQuery] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [devotees, setDevotees] = useState([]);
  const [devSearch, setDevSearch] = useState('');
  const [selectedDevotees, setSelectedDevotees] = useState(() => new Set());
  const [newParcel, setNewParcel] = useState({ parcel_category: 'Birthday Parcel', delivery_method: 'self_delivery' });

  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [dispatchSelected, setDispatchSelected] = useState(() => new Set());
  const [dispatchForm, setDispatchForm] = useState({ dispatch_date: today(), courier_partner: '', remarks: '' });
  const [awbMap, setAwbMap] = useState({});

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams();
      if (filters.q.trim()) query.set('q', filters.q.trim());
      if (filters.status) query.set('status', filters.status);
      if (filters.type) query.set('type', filters.type);
      const [s, l] = await Promise.all([
        apiRequest('/api/parcel-lots/summary'),
        apiRequest(`/api/parcel-lots?${query.toString()}`),
      ]);
      setSummary(s);
      setLots(l.lots || []);
    } catch (err) {
      setError(err.message || 'Could not load lots');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const openLot = async (id) => {
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest(`/api/parcel-lots/${id}`);
      setDetail(res);
      setDetailTab('items');
      setDispatchForm((f) => ({ ...f, courier_partner: res.lot.courier_partner || '' }));
    } catch (err) {
      toast.error(err.message || 'Could not open lot');
    } finally {
      setBusy(false);
    }
  };

  const reloadDetail = async () => {
    if (!detail) return;
    const res = await apiRequest(`/api/parcel-lots/${detail.lot.id}`);
    setDetail(res);
  };

  const createLot = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiRequest('/api/parcel-lots', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      toast.success('Lot created');
      setCreateOpen(false);
      setForm({ lot_name: '', created_date: today(), parcel_type: 'Local Delivery', courier_partner: '', remarks: '' });
      await refresh();
    } catch (err) {
      setError(err.message || 'Could not create lot');
    } finally {
      setBusy(false);
    }
  };

  const updateLotStatus = async (status) => {
    const ok = await confirm({
      title: `Change lot status to ${status}?`,
      message: `Lot ${detail.lot.lot_number} will be marked ${status}. Parcel records stay unchanged.`,
      confirmText: 'Update',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/parcel-lots/${detail.lot.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      toast.success('Lot status updated');
      await Promise.all([reloadDetail(), refresh()]);
    } catch (err) {
      toast.error(err.message || 'Could not update lot');
    }
  };

  const openAdd = async () => {
    setAddOpen(true);
    setAddMode('existing');
    setSelected(new Set());
    setSelectedDevotees(new Set());
    setAddQuery('');
    setError('');
    try {
      const res = await apiRequest(`/api/parcel-lots/available-parcels?lotId=${detail.lot.id}`);
      setAvailable(res.parcels || []);
    } catch (err) {
      setError(err.message || 'Could not load parcels');
    }
  };

  const searchAvailable = async () => {
    try {
      const res = await apiRequest(
        `/api/parcel-lots/available-parcels?lotId=${detail.lot.id}&q=${encodeURIComponent(addQuery)}`
      );
      setAvailable(res.parcels || []);
    } catch (err) {
      toast.error(err.message || 'Search failed');
    }
  };

  const searchDevotees = async () => {
    try {
      const res = await apiRequest(
        `/api/devotees?search=${encodeURIComponent(devSearch)}&limit=20&sort=name`
      );
      setDevotees(res.devotees || []);
    } catch (err) {
      toast.error(err.message || 'Devotee search failed');
    }
  };

  const addExisting = async () => {
    const ids = Array.from(selected);
    if (!ids.length) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/api/parcel-lots/${detail.lot.id}/items`, {
        method: 'POST',
        body: JSON.stringify({ parcel_ids: ids }),
      });
      toast.success(`Added ${res.added?.length || 0} parcel(s); skipped ${res.skipped?.length || 0}.`);
      setAddOpen(false);
      await Promise.all([reloadDetail(), refresh()]);
    } catch (err) {
      toast.error(err.message || 'Could not add parcels');
    } finally {
      setBusy(false);
    }
  };

  const createParcelsInsideLot = async () => {
    const ids = Array.from(selectedDevotees);
    if (!ids.length) return;
    setBusy(true);
    try {
      const created = await apiRequest('/api/parcels/bulk-create', {
        method: 'POST',
        body: JSON.stringify({
          devotee_ids: ids,
          parcel_category: newParcel.parcel_category,
          delivery_method: newParcel.delivery_method,
        }),
      });
      const createdIds = (created.created || []).map((p) => p.id).filter(Boolean);
      if (!createdIds.length) {
        toast.error('No new parcel was created (duplicates are prevented).');
        return;
      }
      const added = await apiRequest(`/api/parcel-lots/${detail.lot.id}/items`, {
        method: 'POST',
        body: JSON.stringify({ parcel_ids: createdIds }),
      });
      toast.success(`${createdIds.length} parcel(s) created and ${added.added?.length || 0} added to the lot.`);
      setAddOpen(false);
      await Promise.all([reloadDetail(), refresh()]);
      window.dispatchEvent(new Event('cms:parcel-updated'));
    } catch (err) {
      toast.error(err.message || 'Could not create parcels in lot');
    } finally {
      setBusy(false);
    }
  };

  const openDispatch = () => {
    const pending = (detail.items || []).filter((it) => !it.round_id && !it.is_archived);
    setDispatchSelected(new Set(pending.map((p) => p.parcel_id)));
    setAwbMap({});
    setDispatchOpen(true);
  };

  const dispatch = async () => {
    const ids = Array.from(dispatchSelected);
    if (!ids.length) return;
    const ok = await confirm({
      title: `Dispatch ${ids.length} parcel(s)?`,
      message: `Round #${(detail.rounds?.length || 0) + 1} will be created. Each parcel can only be dispatched once, and its AWB/status will be saved on the original parcel record.`,
      confirmText: 'Confirm Dispatch',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await apiRequest(`/api/parcel-lots/${detail.lot.id}/dispatch`, {
        method: 'POST',
        body: JSON.stringify({
          parcel_ids: ids,
          dispatch_date: dispatchForm.dispatch_date,
          courier_partner: dispatchForm.courier_partner,
          remarks: dispatchForm.remarks,
          awb_by_parcel: awbMap,
        }),
      });
      toast.success(`${ids.length} parcel(s) dispatched in a new round.`);
      setDispatchOpen(false);
      await Promise.all([reloadDetail(), refresh()]);
      window.dispatchEvent(new Event('cms:parcel-updated'));
    } catch (err) {
      toast.error(err.message || 'Dispatch failed');
    } finally {
      setBusy(false);
    }
  };

  const removeItem = async (parcelId) => {
    const ok = await confirm({
      title: 'Remove parcel from this lot?',
      message: 'The parcel record itself is not deleted. Dispatched parcels cannot be removed.',
      confirmText: 'Remove',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/parcel-lots/${detail.lot.id}/items/${parcelId}`, { method: 'DELETE' });
      toast.success('Parcel removed from lot');
      await Promise.all([reloadDetail(), refresh()]);
    } catch (err) {
      toast.error(err.message || 'Could not remove parcel');
    }
  };

  const exportCsv = () => {
    if (!detail?.items?.length) return;
    const headers = ['Lot Number', 'Lot Name', 'Parcel Code', 'Devotee', 'Phone', 'Category', 'Method', 'Status', 'AWB', 'Courier', 'Tracking', 'Dispatch Date'];
    const rows = detail.items.map((it) => [
      detail.lot.lot_number, detail.lot.lot_name, it.parcel_code, it.full_name, it.contact_no,
      it.parcel_category, it.delivery_method, it.workflow_status, it.round_awb || it.awb_number,
      it.courier_partner, it.round_tracking || it.tracking_url, it.round_date || it.dispatch_date,
    ]);
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [headers, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${detail.lot.lot_number}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportExcel = async () => {
    if (!detail?.items?.length) return;
    try {
      const XLSX = await import('xlsx');
      const rows = detail.items.map((it) => ({
        'Lot Number': detail.lot.lot_number,
        'Lot Name': detail.lot.lot_name,
        'Parcel Code': it.parcel_code,
        Devotee: it.full_name,
        Phone: it.contact_no,
        Category: it.parcel_category,
        Method: it.delivery_method,
        Status: it.workflow_status,
        AWB: it.round_awb || it.awb_number,
        Courier: it.courier_partner,
        Tracking: it.round_tracking || it.tracking_url,
        'Dispatch Date': it.round_date || it.dispatch_date,
      }));
      const sheet = XLSX.utils.json_to_sheet(rows);
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, 'Lot Parcels');
      XLSX.writeFile(book, `${detail.lot.lot_number}.xlsx`);
    } catch (err) {
      toast.error(err.message || 'Excel export failed');
    }
  };

  const summaryCards = useMemo(
    () => [
      { label: 'Total Lots', value: summary?.total_lots ?? '—', tone: 'indigo' },
      { label: 'Total Parcels', value: summary?.total_parcels ?? '—', tone: 'sky' },
      { label: 'Pending Parcels', value: summary?.pending ?? '—', tone: 'amber' },
      { label: 'Dispatched', value: summary?.dispatched ?? '—', tone: 'orange' },
      { label: 'Delivered', value: summary?.delivered ?? '—', tone: 'emerald' },
      { label: 'Returned', value: summary?.returned ?? '—', tone: 'rose' },
    ],
    [summary]
  );

  const toneCls = {
    indigo: 'bg-indigo-50 text-indigo-700', sky: 'bg-sky-50 text-sky-700',
    amber: 'bg-amber-50 text-amber-700', orange: 'bg-orange-50 text-orange-700',
    emerald: 'bg-emerald-50 text-emerald-700', rose: 'bg-rose-50 text-rose-700',
  };

  return (
    <div className="space-y-5">
      <style>{`@media print { button, input, select, textarea { display: none !important; } .space-y-5 > div:first-child h1 { display: block !important; } body { background: #fff; } }`}</style>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Parcel Lot Management</h1>
          <p className="mt-0.5 text-xs text-slate-500">Create lots, add parcels and record multiple dispatch rounds.</p>
        </div>
        <button type="button" onClick={() => setCreateOpen(true)} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700">
          <Plus className="h-4 w-4" /> Create New Lot
        </button>
      </div>

      {error && <div className="rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">{error}</div>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {summaryCards.map((c) => (
          <div key={c.label} className={`rounded-2xl px-4 py-3 ring-1 ring-slate-200/70 ${toneCls[c.tone]}`}>
            <div className="text-[11px] font-bold uppercase tracking-wide opacity-80">{c.label}</div>
            <div className="mt-1 text-2xl font-extrabold">{c.value}</div>
          </div>
        ))}
      </div>

      {detail ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
            <div className="flex items-start gap-3">
              <button type="button" onClick={() => setDetail(null)} className="mt-1 rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50" title="Back to lots">
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold text-indigo-700">{detail.lot.lot_number}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${statusClass(detail.lot.lot_status)}`}>{detail.lot.lot_status}</span>
                </div>
                <h2 className="mt-1 text-lg font-extrabold text-slate-900">{detail.lot.lot_name}</h2>
                <p className="text-[11px] text-slate-500">
                  {detail.lot.parcel_type} · {detail.lot.created_date} · {detail.lot.courier_partner || 'No courier'} · By {detail.lot.created_by_name || '—'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setDetailTab('items')} className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Parcels ({detail.items?.length || 0})</button>
              <button type="button" onClick={() => setDetailTab('rounds')} className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Dispatch Rounds ({detail.rounds?.length || 0})</button>
              <button type="button" onClick={() => setDetailTab('summary')} className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Summary</button>
              <button type="button" onClick={exportCsv} className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"><Download className="h-3.5 w-3.5" /> CSV</button>
              <button type="button" onClick={exportExcel} className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"><Download className="h-3.5 w-3.5" /> Excel</button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Printer className="h-3.5 w-3.5" /> Print</button>
            </div>
          </div>

          {detailTab === 'items' && (
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-700">Parcel List ({detail.items?.length || 0})</div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={openAdd} className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"><Plus className="h-3.5 w-3.5" /> Add Parcels</button>
                  <button type="button" onClick={openDispatch} disabled={!(detail.items || []).some((it) => !it.round_id)} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"><Send className="h-3.5 w-3.5" /> Dispatch Round</button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full table-auto text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-2 py-2">SL</th><th className="px-2 py-2">Parcel</th><th className="px-2 py-2">Devotee</th>
                      <th className="px-2 py-2">Category</th><th className="px-2 py-2">Status</th>
                      <th className="px-2 py-2">AWB / Tracking</th><th className="px-2 py-2">Round</th><th className="px-2 py-2">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(detail.items || []).map((it, i) => (
                      <tr key={it.lot_item_id} className="hover:bg-slate-50/70">
                        <td className="px-2 py-2 text-slate-500">{i + 1}</td>
                        <td className="px-2 py-2 font-mono font-semibold text-slate-800">{it.parcel_code || `#${it.parcel_id}`}</td>
                        <td className="px-2 py-2"><div className="font-semibold text-slate-800">{it.full_name}</div><div className="text-[10px] text-slate-500">{it.contact_no || '—'}</div></td>
                        <td className="px-2 py-2 text-slate-600">{it.parcel_category || '—'}</td>
                        <td className="px-2 py-2 text-slate-600">{it.workflow_status}</td>
                        <td className="px-2 py-2 text-slate-600">{it.round_awb || it.awb_number || '—'}{it.round_tracking || it.tracking_url ? <div className="text-[10px] text-indigo-600">tracking linked</div> : null}</td>
                        <td className="px-2 py-2 text-slate-600">{it.round_number ? `#${it.round_number} · ${it.round_date}` : '—'}</td>
                        <td className="px-2 py-2">
                          <button type="button" onClick={() => removeItem(it.parcel_id)} disabled={Boolean(it.round_id)} className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30" title="Remove from lot"><X className="h-3.5 w-3.5" /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {detailTab === 'rounds' && (
            <div className="space-y-3">
              {(detail.rounds || []).length === 0 && <div className="rounded-2xl bg-white px-4 py-10 text-center text-xs text-slate-500">No dispatch rounds yet.</div>}
              {detail.rounds?.map((r) => (
                <div key={r.id} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-bold text-slate-900">Dispatch Round #{r.round_number} <span className="ml-2 text-xs font-medium text-slate-500">{r.dispatch_date} · {r.courier_partner || '—'} · By {r.dispatched_by_name || '—'}</span></div>
                    <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[10px] font-bold text-sky-700 ring-1 ring-sky-200">{r.parcel_count} parcels</span>
                  </div>
                  {r.remarks && <p className="mt-1 text-[11px] text-slate-500">{r.remarks}</p>}
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500"><tr><th className="px-2 py-1.5">Parcel</th><th className="px-2 py-1.5">Name</th><th className="px-2 py-1.5">AWB</th><th className="px-2 py-1.5">Tracking</th><th className="px-2 py-1.5">Status</th></tr></thead>
                      <tbody className="divide-y divide-slate-100">
                        {(r.items || []).map((it) => (
                          <tr key={it.parcel_id}>
                            <td className="px-2 py-1.5 font-mono font-semibold">{it.parcel_code || `#${it.parcel_id}`}</td>
                            <td className="px-2 py-1.5">{it.full_name}</td>
                            <td className="px-2 py-1.5">{it.awb_number || '—'}</td>
                            <td className="px-2 py-1.5 text-indigo-600">{it.tracking_url ? <a href={it.tracking_url} target="_blank" rel="noreferrer">Track</a> : '—'}</td>
                            <td className="px-2 py-1.5">{it.workflow_status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}

          {detailTab === 'summary' && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['Total Parcels', detail.lot.total_parcels], ['Pending', detail.lot.pending_count],
                ['Dispatched', detail.lot.dispatched_count], ['Delivered', detail.lot.delivered_count],
                ['Returned', detail.lot.returned_count], ['Rounds', detail.rounds?.length || 0],
                ['Status', detail.lot.lot_status], ['Courier', detail.lot.courier_partner || '—'],
              ].map(([k, v]) => (
                <div key={k} className="rounded-2xl bg-white px-4 py-3 ring-1 ring-slate-200/80">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{k}</div>
                  <div className="mt-1 text-lg font-extrabold text-slate-900">{v}</div>
                </div>
              ))}
              <div className="col-span-2 flex flex-wrap gap-2 rounded-2xl bg-white px-4 py-3 sm:col-span-4">
                {['Draft', 'Open', 'Cancelled', 'Completed'].map((s) => (
                  <button key={s} type="button" onClick={() => updateLotStatus(s)} className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${detail.lot.lot_status === s ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>Mark {s}</button>
                ))}
                {detail.lot.remarks && <p className="w-full pt-2 text-[11px] text-slate-500">Remarks: {detail.lot.remarks}</p>}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input value={filters.q} onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))} placeholder="Search lot number, name, creator..." className={`${inputCls} pl-9`} />
            </div>
            <select value={filters.type} onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value }))} className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold">
              <option value="">All Types</option>
              {LOT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <select value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))} className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold">
              <option value="">All Statuses</option>
              {LOT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin text-indigo-600" /> Loading lots...</div>
          ) : lots.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">No lots found. Create a new lot to get started.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full table-auto text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-2 py-2">Lot Number</th><th className="px-2 py-2">Lot Name</th><th className="px-2 py-2">Date</th>
                    <th className="px-2 py-2">Type</th><th className="px-2 py-2">Total</th><th className="px-2 py-2">Dispatched</th>
                    <th className="px-2 py-2">Delivered</th><th className="px-2 py-2">Pending</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Created By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lots.map((l) => (
                    <tr key={l.id} onClick={() => openLot(l.id)} className="cursor-pointer hover:bg-slate-50/80">
                      <td className="px-2 py-2 font-mono font-bold text-indigo-700">{l.lot_number}</td>
                      <td className="px-2 py-2 font-semibold text-slate-800">{l.lot_name}</td>
                      <td className="px-2 py-2 text-slate-600">{l.created_date}</td>
                      <td className="px-2 py-2 text-slate-600">{l.parcel_type}</td>
                      <td className="px-2 py-2 font-bold text-slate-800">{l.total_parcels}</td>
                      <td className="px-2 py-2 text-sky-700">{l.dispatched_count}</td>
                      <td className="px-2 py-2 text-emerald-700">{l.delivered_count}</td>
                      <td className="px-2 py-2 text-amber-700">{l.pending_count}</td>
                      <td className="px-2 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${statusClass(l.lot_status)}`}>{l.lot_status}</span></td>
                      <td className="px-2 py-2 text-slate-600">{l.created_by_name || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {createOpen && (
        <Modal title="Create New Lot" subtitle="Lot Number is generated automatically and is unique." onClose={() => setCreateOpen(false)}>
          <form onSubmit={createLot} className="space-y-3">
            <div><label className={labelCls}>Lot Number</label><div className="rounded-xl bg-slate-100 px-3 py-2 font-mono text-xs font-bold text-slate-600">Auto-generated (LOT-YYYY-NNN)</div></div>
            <div><label className={labelCls}>Lot Name *</label><input required value={form.lot_name} onChange={(e) => setForm((f) => ({ ...f, lot_name: e.target.value }))} className={inputCls} placeholder="e.g. December Birthday Parcels" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls}>Lot Creation Date</label><input type="date" value={form.created_date} onChange={(e) => setForm((f) => ({ ...f, created_date: e.target.value }))} className={inputCls} /></div>
              <div><label className={labelCls}>Parcel Type</label><select value={form.parcel_type} onChange={(e) => setForm((f) => ({ ...f, parcel_type: e.target.value }))} className={inputCls}>{LOT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
            </div>
            {form.parcel_type === 'Courier' && (
              <div><label className={labelCls}>Courier Partner *</label><input required value={form.courier_partner} onChange={(e) => setForm((f) => ({ ...f, courier_partner: e.target.value }))} className={inputCls} placeholder="Delhivery" /></div>
            )}
            <div><label className={labelCls}>Remarks</label><textarea rows={2} value={form.remarks} onChange={(e) => setForm((f) => ({ ...f, remarks: e.target.value }))} className={inputCls} /></div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={busy} className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Create Lot</button>
            </div>
          </form>
        </Modal>
      )}

      {addOpen && (
        <Modal wide title={`Add Parcels to ${detail?.lot?.lot_number || 'Lot'}`} subtitle="Existing parcels are referenced, never duplicated." onClose={() => setAddOpen(false)}>
          <div className="mb-3 flex gap-2">
            <button type="button" onClick={() => setAddMode('existing')} className={`rounded-xl px-3 py-1.5 text-xs font-bold ${addMode === 'existing' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>Select Existing Parcels</button>
            <button type="button" onClick={() => setAddMode('new')} className={`rounded-xl px-3 py-1.5 text-xs font-bold ${addMode === 'new' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>Create Parcels in This Lot</button>
          </div>

          {addMode === 'existing' ? (
            <div className="space-y-3">
              <div className="flex gap-2">
                <input value={addQuery} onChange={(e) => setAddQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && searchAvailable()} placeholder="Search parcel code / name / phone" className={inputCls} />
                <button type="button" onClick={searchAvailable} className="rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-600">Search</button>
              </div>
              <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2">
                {available.map((p) => (
                  <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50">
                    <input type="checkbox" checked={selected.has(p.id)} onChange={() => setSelected((prev) => { const n = new Set(prev); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n; })} className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600" />
                    <span className="font-mono text-[11px] font-bold text-indigo-700">{p.parcel_code || `#${p.id}`}</span>
                    <span className="text-xs font-semibold text-slate-800">{p.full_name}</span>
                    <span className="ml-auto text-[10px] text-slate-500">{p.workflow_status}</span>
                  </label>
                ))}
                {available.length === 0 && <div className="py-6 text-center text-xs text-slate-500">No available parcels.</div>}
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-bold text-slate-700">Selected: {selected.size} parcel(s)</span>
                <button type="button" onClick={addExisting} disabled={busy || selected.size === 0} className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Add {selected.size || ''} Parcel(s)</button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex gap-2">
                <input value={devSearch} onChange={(e) => setDevSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && searchDevotees()} placeholder="Search devotee by name / ID" className={inputCls} />
                <button type="button" onClick={searchDevotees} className="rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-600">Search</button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>Parcel Category</label><select value={newParcel.parcel_category} onChange={(e) => setNewParcel((p) => ({ ...p, parcel_category: e.target.value }))} className={inputCls}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
                <div><label className={labelCls}>Delivery Method</label><select value={newParcel.delivery_method} onChange={(e) => setNewParcel((p) => ({ ...p, delivery_method: e.target.value }))} className={inputCls}><option value="self_delivery">Local Delivery</option><option value="delhivery">Courier</option></select></div>
              </div>
              <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2">
                {devotees.map((d) => (
                  <label key={d.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50">
                    <input type="checkbox" checked={selectedDevotees.has(d.id)} onChange={() => setSelectedDevotees((prev) => { const n = new Set(prev); n.has(d.id) ? n.delete(d.id) : n.add(d.id); return n; })} className="h-3.5 w-3.5 rounded text-indigo-600" />
                    <span className="text-xs font-semibold text-slate-800">{d.full_name}</span>
                    <span className="ml-auto font-mono text-[10px] text-slate-500">{d.devotee_id || `#${d.id}`}</span>
                  </label>
                ))}
                {devotees.length === 0 && <div className="py-6 text-center text-xs text-slate-500">Search for a devotee first.</div>}
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-bold text-slate-700">Selected: {selectedDevotees.size} devotee(s) — duplicates are skipped</span>
                <button type="button" onClick={createParcelsInsideLot} disabled={busy || selectedDevotees.size === 0} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Create &amp; Add</button>
              </div>
            </div>
          )}
        </Modal>
      )}

      {dispatchOpen && (
        <Modal wide title={`Dispatch Round #${(detail?.rounds?.length || 0) + 1}`} subtitle="Each selected parcel can only be dispatched once." onClose={() => setDispatchOpen(false)}>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls}>Dispatch Date</label><input type="date" value={dispatchForm.dispatch_date} onChange={(e) => setDispatchForm((f) => ({ ...f, dispatch_date: e.target.value }))} className={inputCls} /></div>
              <div><label className={labelCls}>Courier Partner</label><input value={dispatchForm.courier_partner} onChange={(e) => setDispatchForm((f) => ({ ...f, courier_partner: e.target.value }))} className={inputCls} placeholder="Delhivery" /></div>
            </div>
            <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2">
              {(detail.items || []).filter((it) => !it.round_id).map((it) => (
                <div key={it.parcel_id} className="flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50">
                  <input type="checkbox" checked={dispatchSelected.has(it.parcel_id)} onChange={() => setDispatchSelected((prev) => { const n = new Set(prev); n.has(it.parcel_id) ? n.delete(it.parcel_id) : n.add(it.parcel_id); return n; })} className="h-3.5 w-3.5 rounded text-indigo-600" />
                  <span className="font-mono text-[11px] font-bold text-indigo-700">{it.parcel_code || `#${it.parcel_id}`}</span>
                  <span className="text-xs font-semibold text-slate-800">{it.full_name}</span>
                  {dispatchSelected.has(it.parcel_id) && (
                    <input value={awbMap[it.parcel_id] || ''} onChange={(e) => setAwbMap((m) => ({ ...m, [it.parcel_id]: e.target.value }))} placeholder="AWB / tracking no." className="ml-auto w-40 rounded-lg border border-slate-300 px-2 py-1 text-[11px]" />
                  )}
                </div>
              ))}
              {!(detail.items || []).some((it) => !it.round_id) && <div className="py-6 text-center text-xs text-emerald-600">All parcels in this lot have already been dispatched.</div>}
            </div>
            <div><label className={labelCls}>Remarks</label><textarea rows={2} value={dispatchForm.remarks} onChange={(e) => setDispatchForm((f) => ({ ...f, remarks: e.target.value }))} className={inputCls} /></div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-slate-700">Selected: {dispatchSelected.size} parcel(s)</span>
              <button type="button" onClick={dispatch} disabled={busy || dispatchSelected.size === 0} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Dispatch {dispatchSelected.size || ''} Parcel(s)</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
