import React, { useEffect, useMemo, useState } from 'react';
import {
  Phone,
  PhoneCall,
  Search,
  Download,
  History,
  CheckCircle2,
  Pencil,
  RotateCcw,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';

const TABS = ['Pre-Calling', 'Post-Calling'];

export default function CallingParcel({ user }) {
  const toast = useToast();
  const confirm = useConfirm();
  const isAdmin = user?.role === 'admin';

  const [parcels, setParcels] = useState([]);
  const [users, setUsers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('Pre-Calling');
  const [completionFilter, setCompletionFilter] = useState('all');
  const [callerFilter, setCallerFilter] = useState('all');
  const [visibleCount, setVisibleCount] = useState(60);

  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [deleting, setDeleting] = useState(false);

  const [logModal, setLogModal] = useState(null);
  const [logForm, setLogForm] = useState({
    outcome: 'Reached',
    remarks: '',
    address_confirmed: false,
    recipient_available: false,
    delivery_convenient: false,
    parcel_received: false,
    mahaprasad_feedback: '',
    complaint: '',
  });
  const [logging, setLogging] = useState(false);

  const [historyModal, setHistoryModal] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [editModal, setEditModal] = useState(null);
  const [editForm, setEditForm] = useState({ is_completed: false, status: 'Not Called', notes: '' });
  const [editing, setEditing] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [pRes, sRes, uRes] = await Promise.allSettled([
        apiRequest('/api/calling/parcel/list', { cache: false }),
        apiRequest('/api/calling/parcel/summary', { cache: false }),
        isAdmin ? apiRequest('/api/users', { cache: true }) : Promise.resolve({ users: [] }),
      ]);
      setParcels(pRes.status === 'fulfilled' ? pRes.value.parcels || [] : []);
      setSummary(sRes.status === 'fulfilled' ? sRes.value.summary : null);
      setUsers(uRes.status === 'fulfilled' ? uRes.value.users || [] : []);
    } catch (err) {
      setError(err.message || 'Failed to load parcel calling data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return parcels.filter((p) => {
      if (p.calling_type !== tab) return false;
      if (completionFilter === 'pending' && p.is_completed) return false;
      if (completionFilter === 'completed' && !p.is_completed) return false;
      if (callerFilter !== 'all') {
        if (callerFilter === 'unassigned') {
          if (p.assigned_to) return false;
        } else if (String(p.assigned_to) !== String(callerFilter)) {
          return false;
        }
      }
      if (!q) return true;
      const haystack = [
        p.parcel_code,
        p.full_name,
        p.contact_no,
        p.town_city,
        p.full_address,
        p.parcel_category,
        p.workflow_status,
        p.assigned_to_name,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [parcels, tab, search, completionFilter, callerFilter]);

  const submitLog = async (e) => {
    e.preventDefault();
    if (!logModal) return;
    setLogging(true);
    try {
      await apiRequest('/api/calling/parcel/call-log', {
        method: 'POST',
        body: JSON.stringify({
          entry_id: logModal.entry_id,
          parcel_id: logModal.id,
          call_type: tab,
          outcome: logForm.outcome,
          remarks: logForm.remarks,
          address_confirmed: tab === 'Pre-Calling' ? logForm.address_confirmed : undefined,
          recipient_available: tab === 'Pre-Calling' ? logForm.recipient_available : undefined,
          delivery_convenient: tab === 'Pre-Calling' ? logForm.delivery_convenient : undefined,
          parcel_received: tab === 'Post-Calling' ? logForm.parcel_received : undefined,
          mahaprasad_feedback: tab === 'Post-Calling' ? logForm.mahaprasad_feedback : undefined,
          complaint: tab === 'Post-Calling' ? logForm.complaint : undefined,
        }),
      });
      toast.success(`${tab} logged for ${logModal.full_name}`);
      setLogModal(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to log call');
    } finally {
      setLogging(false);
    }
  };

  const handleMarkCompleted = async (p) => {
    try {
      await apiRequest(`/api/calling/parcel/complete/${p.entry_id}`, { method: 'POST' });
      toast.success(`Marked ${p.parcel_code || p.full_name} as Completed`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to mark as completed');
    }
  };

  const handleReopen = async (p) => {
    try {
      await apiRequest(`/api/calling/parcel/reopen/${p.entry_id}`, {
        method: 'POST',
        body: JSON.stringify({ is_completed: false, status: 'Not Called' }),
      });
      toast.success(`Reopened ${p.parcel_code || p.full_name} as Pending`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to reopen entry');
    }
  };

  const openEditModal = (p) => {
    setEditModal(p);
    setEditForm({
      is_completed: Boolean(p.is_completed),
      status: p.status || p.last_outcome || 'Not Called',
      notes: p.notes || '',
    });
  };

  const submitEdit = async (e) => {
    e.preventDefault();
    if (!editModal) return;
    setEditing(true);
    try {
      await apiRequest(`/api/calling/parcel/reopen/${editModal.entry_id}`, {
        method: 'POST',
        body: JSON.stringify({
          is_completed: editForm.is_completed,
          status: editForm.is_completed ? editForm.status || 'Completed' : editForm.status || 'Not Called',
          notes: editForm.notes,
        }),
      });
      toast.success(`Updated ${editModal.parcel_code || editModal.full_name}`);
      setEditModal(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to update entry');
    } finally {
      setEditing(false);
    }
  };

  const handleAssignCaller = async (entryId, callerId) => {
    try {
      await apiRequest(`/api/calling/parcel/entry/${entryId}`, {
        method: 'PATCH',
        body: JSON.stringify({ assigned_to: callerId ? Number(callerId) : null }),
      });
      toast.success('Caller updated');
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to assign caller');
    }
  };

  const openHistory = async (p) => {
    setHistoryModal(p);
    setHistory([]);
    setHistoryLoading(true);
    try {
      const res = await apiRequest(
        `/api/calling/parcel/history/${p.id}?call_type=${encodeURIComponent(tab)}`,
        { cache: false }
      );
      setHistory(res.history || []);
    } catch (err) {
      toast.error(err.message || 'Failed to load history');
    } finally {
      setHistoryLoading(false);
    }
  };

  const exportCsv = () => {
    const headers = [
      'Parcel Code',
      'Type',
      'Name',
      'Phone',
      'City',
      'Parcel Status',
      'Calling Status',
      'Completed',
      'Caller',
      'Calls',
    ];
    const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.map(escape).join(',')];
    for (const p of filtered) {
      lines.push(
        [
          p.parcel_code,
          p.calling_type,
          p.full_name,
          p.contact_no,
          p.town_city,
          p.workflow_status,
          p.last_outcome || p.status || 'Not Called',
          p.is_completed ? 'Yes' : 'No',
          p.assigned_to_name || 'Unassigned',
          p.call_count || 0,
        ]
          .map(escape)
          .join(',')
      );
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ISKCON_${tab.replace('-', '_')}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleSelect = (entryId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filtered.length && filtered.length > 0) setSelectedIds(new Set());
    else setSelectedIds(new Set(filtered.map((p) => p.entry_id)));
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    const ok = await confirm({
      title: 'Remove from Calling Queue?',
      message: `Remove ${selectedIds.size} selected parcel(s) from ${tab}? Historical call logs will be preserved.`,
      confirmText: 'Remove',
      variant: 'danger',
    });
    if (!ok) return;
    setDeleting(true);
    try {
      const res = await apiRequest('/api/calling/parcel/entries/delete', {
        method: 'POST',
        body: JSON.stringify({ entry_ids: Array.from(selectedIds) }),
      });
      toast.success(`Removed ${res.removed || 0} entry(ies).`);
      setSelectedIds(new Set());
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to remove entries');
    } finally {
      setDeleting(false);
    }
  };

  const exportPdf = async () => {
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
      ]);
      const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
      doc.setFontSize(14);
      doc.text(`Parcel ${tab} Report`, 40, 40);
      doc.setFontSize(10);
      doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 58);
      autoTable(doc, {
        startY: 70,
        head: [['Parcel Code', 'Name', 'Phone', 'City', 'Parcel Status', 'Calling Status', 'Completed', 'Calls']],
        body: filtered.map((p) => [
          p.parcel_code || '',
          p.full_name || '',
          p.contact_no || '',
          p.town_city || '',
          p.workflow_status || '',
          p.last_outcome || p.status || 'Not Called',
          p.is_completed ? 'Completed' : 'Pending',
          p.call_count || 0,
        ]),
        styles: { fontSize: 8 },
        headStyles: { fillColor: [79, 70, 229] },
      });
      doc.save(`ISKCON_Parcel_${tab}_${new Date().toISOString().slice(0, 10)}.pdf`);
      toast.success('PDF exported');
    } catch (err) {
      toast.error(err.message || 'Failed to export PDF');
    }
  };

  if (loading) {
    return <div className="py-16 text-center text-sm text-slate-500">Loading parcel calling data...</div>;
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
          <button onClick={load} className="ml-3 font-semibold underline">
            Retry
          </button>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
          <p className="text-xs font-semibold text-slate-500">Pre-Calling Pending</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">{summary?.pre_pending ?? 0}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
          <p className="text-xs font-semibold text-slate-500">Pre-Calling Completed</p>
          <p className="mt-1 text-2xl font-bold text-indigo-700">{summary?.pre_called ?? 0}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
          <p className="text-xs font-semibold text-slate-500">Post-Calling Pending</p>
          <p className="mt-1 text-2xl font-bold text-rose-700">{summary?.post_pending ?? 0}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
          <p className="text-xs font-semibold text-slate-500">Post-Calling Completed</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{summary?.post_called ?? 0}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div className="flex items-center gap-2">
          {TABS.map((tabName) => (
            <button
              key={tabName}
              onClick={() => {
                setTab(tabName);
                setSelectedIds(new Set());
              }}
              className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                tab === tabName ? 'bg-indigo-600 text-white' : 'border border-slate-200 text-slate-700'
              }`}
            >
              {tabName}
            </button>
          ))}
        </div>
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleCount(60);
            }}
            placeholder="Search parcels by code, name, phone, city..."
            className="w-full rounded-xl border border-slate-200 py-2 pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <select
          value={completionFilter}
          onChange={(e) => setCompletionFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="all">All Progress</option>
          <option value="pending">Pending Completion</option>
          <option value="completed">Completed</option>
        </select>
        {isAdmin && (
          <select
            value={callerFilter}
            onChange={(e) => setCallerFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value="all">All Callers</option>
            <option value="unassigned">Unassigned</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
        )}
        <button
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700"
        >
          <Download className="h-3.5 w-3.5" /> CSV
        </button>
        <button
          onClick={exportPdf}
          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
        >
          <Download className="h-3.5 w-3.5" /> PDF
        </button>
        {isAdmin && selectedIds.size > 0 && (
          <button
            onClick={handleBulkDelete}
            disabled={deleting}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-50"
          >
            {deleting ? 'Removing...' : `Remove (${selectedIds.size})`}
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
        {filtered.length === 0 ? (
          <div className="py-14 text-center text-sm text-slate-500">
            {tab === 'Pre-Calling' ? (
              <>
                No parcels in <strong>Pre-Calling</strong>. Select parcels in <strong>Parcels</strong> and click{' '}
                <strong>SEND TO PRE-CALLING</strong>.
              </>
            ) : (
              <>
                No parcels in <strong>Post-Calling</strong>. Entries are automatically created when a parcel becomes{' '}
                <strong>Delivered</strong>.
              </>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-3">
                    <input
                      type="checkbox"
                      checked={filtered.length > 0 && selectedIds.size === filtered.length}
                      onChange={toggleSelectAll}
                      className="h-3.5 w-3.5 rounded border-slate-300"
                    />
                  </th>
                  <th className="px-3 py-3">Parcel Code</th>
                  <th className="px-3 py-3">Name</th>
                  <th className="px-3 py-3">Phone</th>
                  <th className="px-3 py-3">City</th>
                  <th className="px-3 py-3">Parcel Status</th>
                  <th className="px-3 py-3">Caller</th>
                  <th className="px-3 py-3">Calling Status</th>
                  <th className="px-3 py-3">Calls</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.slice(0, visibleCount).map((p) => (
                  <tr key={p.entry_id} className="hover:bg-slate-50/80">
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(p.entry_id)}
                        onChange={() => toggleSelect(p.entry_id)}
                        className="h-3.5 w-3.5 rounded border-slate-300"
                      />
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-slate-500">{p.parcel_code}</td>
                    <td className="px-3 py-3 font-semibold text-slate-900">{p.full_name}</td>
                    <td className="px-3 py-3">
                      {p.contact_no ? (
                        <a href={`tel:${p.contact_no}`} className="inline-flex items-center gap-1 text-indigo-700 hover:underline">
                          <Phone className="h-3.5 w-3.5" />
                          {p.contact_no}
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-3">{p.town_city || '—'}</td>
                    <td className="px-3 py-3 text-xs">{p.workflow_status || '—'}</td>
                    <td className="px-3 py-3 text-xs">
                      {isAdmin ? (
                        <select
                          value={p.assigned_to || ''}
                          onChange={(e) => handleAssignCaller(p.entry_id, e.target.value)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
                        >
                          <option value="">Unassigned</option>
                          {users.map((u) => (
                            <option key={u.id} value={u.id}>{u.name}</option>
                          ))}
                        </select>
                      ) : (
                        p.assigned_to_name || 'Unassigned'
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col gap-1">
                        <span className="inline-flex w-fit rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200">
                          {p.last_outcome || p.status || 'Not Called'}
                        </span>
                        <span
                          className={`inline-flex w-fit rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${
                            p.is_completed
                              ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                              : 'bg-rose-50 text-rose-700 ring-rose-200'
                          }`}
                        >
                          {p.is_completed ? 'Completed' : 'Pending'}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-center">{p.call_count || 0}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => {
                            setLogModal(p);
                            setLogForm({
                              outcome: 'Reached',
                              remarks: '',
                              address_confirmed: false,
                              recipient_available: false,
                              delivery_convenient: false,
                              parcel_received: false,
                              mahaprasad_feedback: '',
                              complaint: '',
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700"
                        >
                          <PhoneCall className="h-3 w-3" /> Log Call
                        </button>
                        {!p.is_completed ? (
                          <button
                            onClick={() => handleMarkCompleted(p)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700"
                          >
                            <CheckCircle2 className="h-3 w-3" /> Mark Completed
                          </button>
                        ) : (
                          <button
                            onClick={() => handleReopen(p)}
                            title="Reopen back to Pending"
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-100"
                          >
                            <RotateCcw className="h-3 w-3" /> Reopen
                          </button>
                        )}
                        <button
                          onClick={() => openEditModal(p)}
                          title="Edit calling status"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" /> Edit
                        </button>
                        <button
                          onClick={() => openHistory(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                        >
                          <History className="h-3 w-3" /> History
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {visibleCount < filtered.length && (
        <div className="text-center">
          <button
            onClick={() => setVisibleCount((c) => c + 60)}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
          >
            Show More ({filtered.length - visibleCount} remaining)
          </button>
        </div>
      )}

      {/* Log Modal */}
      {logModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {tab} — {logModal.full_name}
              </h3>
              <button onClick={() => setLogModal(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={submitLog} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Outcome</label>
                <input
                  value={logForm.outcome}
                  onChange={(e) => setLogForm({ ...logForm, outcome: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Reached, Not Reachable, etc."
                />
              </div>
              {tab === 'Pre-Calling' ? (
                <>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={logForm.address_confirmed}
                      onChange={(e) => setLogForm({ ...logForm, address_confirmed: e.target.checked })}
                    />
                    Address confirmed
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={logForm.recipient_available}
                      onChange={(e) => setLogForm({ ...logForm, recipient_available: e.target.checked })}
                    />
                    Recipient available
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={logForm.delivery_convenient}
                      onChange={(e) => setLogForm({ ...logForm, delivery_convenient: e.target.checked })}
                    />
                    Delivery convenient
                  </label>
                </>
              ) : (
                <>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={logForm.parcel_received}
                      onChange={(e) => setLogForm({ ...logForm, parcel_received: e.target.checked })}
                    />
                    Parcel received
                  </label>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Mahaprasad Feedback</label>
                    <textarea
                      value={logForm.mahaprasad_feedback}
                      onChange={(e) => setLogForm({ ...logForm, mahaprasad_feedback: e.target.value })}
                      rows={2}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Complaint / Issue</label>
                    <textarea
                      value={logForm.complaint}
                      onChange={(e) => setLogForm({ ...logForm, complaint: e.target.value })}
                      rows={2}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Remarks</label>
                <textarea
                  value={logForm.remarks}
                  onChange={(e) => setLogForm({ ...logForm, remarks: e.target.value })}
                  rows={3}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setLogModal(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={logging}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {logging ? 'Saving...' : 'Save Call'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Calling Status Modal */}
      {editModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                Edit Status — {editModal.full_name}
              </h3>
              <button onClick={() => setEditModal(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={submitEdit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Completion State</label>
                <select
                  value={editForm.is_completed ? 'completed' : 'pending'}
                  onChange={(e) => {
                    const done = e.target.value === 'completed';
                    setEditForm({
                      ...editForm,
                      is_completed: done,
                      status: done ? 'Completed' : 'Not Called',
                    });
                  }}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="pending">Pending (Not Completed)</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Calling Status</label>
                <select
                  value={editForm.status}
                  onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="Not Called">Not Called</option>
                  <option value="Reached">Reached</option>
                  <option value="Call Back Required">Call Back Required</option>
                  <option value="Not Reachable">Not Reachable</option>
                  <option value="Switched Off">Switched Off</option>
                  <option value="Busy">Busy</option>
                  <option value="Wrong Number">Wrong Number</option>
                  <option value="Completed">Completed</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
                <textarea
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  rows={3}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditModal(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editing}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {editing ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* History Modal */}
      {historyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {tab} History — {historyModal.full_name}
              </h3>
              <button onClick={() => setHistoryModal(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            {historyLoading ? (
              <p className="py-8 text-center text-sm text-slate-500">Loading...</p>
            ) : history.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">No call history yet.</p>
            ) : (
              <div className="max-h-96 space-y-3 overflow-y-auto">
                {history.map((h) => (
                  <div key={h.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-slate-900">{h.call_type}</span>
                      <span className="text-xs text-slate-500">{new Date(h.called_at).toLocaleString()}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">Outcome: {h.outcome}</p>
                    {h.remarks && <p className="mt-1 text-xs text-slate-600">Remarks: {h.remarks}</p>}
                    {h.address_confirmed !== null && <p className="mt-1 text-xs text-slate-600">Address confirmed: {String(h.address_confirmed)}</p>}
                    {h.parcel_received !== null && <p className="mt-1 text-xs text-slate-600">Parcel received: {String(h.parcel_received)}</p>}
                    {h.mahaprasad_feedback && <p className="mt-1 text-xs text-slate-600">Feedback: {h.mahaprasad_feedback}</p>}
                    {h.complaint && <p className="mt-1 text-xs text-amber-700">Complaint: {h.complaint}</p>}
                    <p className="mt-1 text-xs text-slate-500">Caller: {h.caller_name || `#${h.caller_id}`}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
