import React, { useEffect, useMemo, useState } from 'react';
import {
  Phone,
  PhoneCall,
  Search,
  Users,
  ClipboardList,
  Download,
  Plus,
  History,
  CheckCircle2,
  Clock,
  X,
  Loader2,
  Pencil,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';
import DevoteeModal from '../components/DevoteeModal';

const OUTCOMES = [
  'Not Called',
  'Call Completed',
  'Not Reachable',
  'Switched Off',
  'Busy',
  'Call Back Required',
  'Wrong Number',
];

function formatDateTime(raw) {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleString();
}

function toCsv(rows) {
  const headers = ['Devotee ID', 'Name', 'Phone', 'City', 'Address', 'Last Outcome', 'Calls', 'Follow-up'];
  const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(escape).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.devotee_id,
        r.full_name,
        r.contact_no || r.whatsapp_no || '',
        r.town_city || '',
        r.full_address || '',
        r.last_outcome || 'Not Called',
        r.call_count || 0,
        r.last_called_at ? new Date(r.last_called_at).toISOString().slice(0, 10) : '',
      ]
        .map(escape)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}

export default function CallingDevotee({ user, t }) {
  const toast = useToast();
  const confirm = useConfirm();
  const isAdmin = user?.role === 'admin';

  const [devotees, setDevotees] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [users, setUsers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [callerFilter, setCallerFilter] = useState('all');
  const [visibleCount, setVisibleCount] = useState(60);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [deleting, setDeleting] = useState(false);

  const [logModal, setLogModal] = useState(null);
  const [logForm, setLogForm] = useState({ outcome: 'Call Completed', remarks: '', follow_up_date: '' });
  const [logging, setLogging] = useState(false);

  const [assignModal, setAssignModal] = useState(false);
  const [assignForm, setAssignForm] = useState({ devotee_ids: [], caller_ids: [], follow_up_date: '', notes: '' });
  const [assigning, setAssigning] = useState(false);

  const [historyModal, setHistoryModal] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [editModal, setEditModal] = useState(null);
  const [editOpen, setEditOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [devRes, assignRes, summaryRes, usersRes] = await Promise.allSettled([
        apiRequest('/api/calling/devotee/list', { cache: false }),
        apiRequest('/api/calling/devotee/assignments', { cache: false }),
        apiRequest('/api/calling/devotee/summary', { cache: false }),
        isAdmin ? apiRequest('/api/users', { cache: true }) : Promise.resolve({ users: [] }),
      ]);
      setDevotees(devRes.status === 'fulfilled' ? devRes.value.devotees || [] : []);
      setAssignments(assignRes.status === 'fulfilled' ? assignRes.value.assignments || [] : []);
      setSummary(summaryRes.status === 'fulfilled' ? summaryRes.value.summary : null);
      setUsers(usersRes.status === 'fulfilled' ? usersRes.value.users || [] : []);
    } catch (err) {
      setError(err.message || 'Failed to load calling data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devotees.filter((d) => {
      const outcome = d.last_outcome || 'Not Called';
      if (statusFilter !== 'all' && outcome !== statusFilter) return false;
      if (callerFilter !== 'all') {
        const hasCaller = assignments.some(
          (a) => String(a.devotee_id) === String(d.id) && String(a.assigned_to) === String(callerFilter)
        );
        if (!hasCaller) return false;
      }
      if (!q) return true;
      const haystack = [d.devotee_id, d.full_name, d.initiated_name, d.contact_no, d.whatsapp_no, d.town_city, d.full_address]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [devotees, search, statusFilter, callerFilter, assignments]);

  const openLog = (d) => {
    setLogModal(d);
    setLogForm({ outcome: 'Call Completed', remarks: '', follow_up_date: '' });
  };

  const submitLog = async (e) => {
    e.preventDefault();
    if (!logModal) return;
    setLogging(true);
    try {
      const assignment = assignments.find((a) => String(a.devotee_id) === String(logModal.id));
      await apiRequest('/api/calling/devotee/call-log', {
        method: 'POST',
        body: JSON.stringify({
          devotee_id: logModal.id,
          assignment_id: assignment ? assignment.id : null,
          outcome: logForm.outcome,
          remarks: logForm.remarks,
          follow_up_date: logForm.follow_up_date || null,
        }),
      });
      toast.success(`Call logged for ${logModal.full_name}`);
      setLogModal(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to log call');
    } finally {
      setLogging(false);
    }
  };

  const openHistory = async (d) => {
    setHistoryModal(d);
    setHistory([]);
    setHistoryLoading(true);
    try {
      const res = await apiRequest(`/api/calling/devotee/history/${d.id}`, { cache: false });
      setHistory(res.history || []);
    } catch (err) {
      toast.error(err.message || 'Failed to load history');
    } finally {
      setHistoryLoading(false);
    }
  };

  const submitAssign = async (e) => {
    e.preventDefault();
    if (assignForm.devotee_ids.length === 0 || assignForm.caller_ids.length === 0) {
      toast.error('Select at least one devotee and one caller');
      return;
    }
    setAssigning(true);
    try {
      await apiRequest('/api/calling/devotee/assignments', {
        method: 'POST',
        body: JSON.stringify({
          devotee_ids: assignForm.devotee_ids,
          caller_ids: assignForm.caller_ids,
          follow_up_date: assignForm.follow_up_date || null,
          notes: assignForm.notes || null,
        }),
      });
      toast.success('Calling assignment created');
      setAssignModal(false);
      setAssignForm({ devotee_ids: [], caller_ids: [], follow_up_date: '', notes: '' });
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to create assignment');
    } finally {
      setAssigning(false);
    }
  };

  const exportCsv = () => {
    const blob = new Blob([toCsv(filtered)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ISKCON_Devotee_Calling_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleSelectDevotee = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filtered.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((d) => d.id)));
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    const ok = await confirm({
      title: 'Delete Call Logs?',
      message: `Delete all call logs for ${selectedIds.size} selected devotee(s)?`,
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    setDeleting(true);
    try {
      const res = await apiRequest('/api/calling/devotee/call-logs/delete', {
        method: 'POST',
        body: JSON.stringify({ ids: Array.from(selectedIds) }),
      });
      toast.success(`Deleted ${res.deleted || 0} call log(s).`);
      setSelectedIds(new Set());
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to delete call logs');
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
      doc.text('Devotee Calling Report', 40, 40);
      doc.setFontSize(10);
      doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 58);
      autoTable(doc, {
        startY: 70,
        head: [['Devotee ID', 'Name', 'Phone', 'City', 'Last Outcome', 'Calls']],
        body: filtered.map((d) => [
          d.devotee_id || '',
          d.full_name || '',
          d.contact_no || d.whatsapp_no || '',
          d.town_city || '',
          d.last_outcome || 'Not Called',
          d.call_count || 0,
        ]),
        styles: { fontSize: 8 },
        headStyles: { fillColor: [79, 70, 229] },
      });
      doc.save(`ISKCON_Devotee_Calling_${new Date().toISOString().slice(0, 10)}.pdf`);
      toast.success('PDF exported');
    } catch (err) {
      toast.error(err.message || 'Failed to export PDF');
    }
  };

  const toggleSelect = (id, field) => {
    setAssignForm((prev) => {
      const set = new Set(prev[field]);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      return { ...prev, [field]: Array.from(set) };
    });
  };

  const handleEditSave = async (form, id) => {
    if (!id) return;
    await apiRequest(`/api/devotees/${id}`, {
      method: 'PUT',
      body: JSON.stringify(form),
    });
    toast.success('Devotee details updated');
    await load();
  };

  if (loading) {
    return <div className="py-16 text-center text-sm text-slate-500">Loading devotee calling data...</div>;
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
          <p className="text-xs font-semibold text-slate-500">Total Devotees</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{summary?.total || devotees.length}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
          <p className="text-xs font-semibold text-slate-500">Called</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{summary?.called || 0}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
          <p className="text-xs font-semibold text-slate-500">Not Called</p>
          <p className="mt-1 text-2xl font-bold text-rose-700">{summary?.not_called || 0}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
          <p className="text-xs font-semibold text-slate-500">Follow-ups Pending</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">{summary?.followups_pending || 0}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleCount(60);
            }}
            placeholder="Search devotees by name, ID, phone, city or address..."
            className="w-full rounded-xl border border-slate-200 py-2 pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="all">All Statuses</option>
          {OUTCOMES.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        <select
          value={callerFilter}
          onChange={(e) => setCallerFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="all">All Callers</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <button
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700"
        >
          <Download className="h-3.5 w-3.5" /> Export CSV
        </button>
        <button
          onClick={exportPdf}
          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
        >
          <Download className="h-3.5 w-3.5" /> Export PDF
        </button>
        {isAdmin && selectedIds.size > 0 && (
          <button
            onClick={handleBulkDelete}
            disabled={deleting}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-50"
          >
            {deleting ? 'Deleting...' : `Delete Selected (${selectedIds.size})`}
          </button>
        )}
        {isAdmin && (
          <button
            onClick={() => setAssignModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" /> Assign Caller
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">No devotees found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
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
                  <th className="px-3 py-3">Devotee ID</th>
                  <th className="px-3 py-3">Name</th>
                  <th className="px-3 py-3">Phone</th>
                  <th className="px-3 py-3">City / Address</th>
                  <th className="px-3 py-3">Last Outcome</th>
                  <th className="px-3 py-3">Calls</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.slice(0, visibleCount).map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/80">
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(d.id)}
                        onChange={() => toggleSelectDevotee(d.id)}
                        className="h-3.5 w-3.5 rounded border-slate-300"
                      />
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-slate-500">{d.devotee_id}</td>
                    <td className="px-3 py-3 font-semibold text-slate-900">
                      {d.full_name}
                      {d.source_module === 'Birthday Management' && (
                        <span className="ml-1.5 inline-flex rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-amber-200">
                          Birthday{d.birthday_month ? ` · ${d.birthday_month}` : ''}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {d.contact_no || d.whatsapp_no ? (
                        <a href={`tel:${d.contact_no || d.whatsapp_no}`} className="inline-flex items-center gap-1 text-indigo-700 hover:underline">
                          <Phone className="h-3.5 w-3.5" />
                          {d.contact_no || d.whatsapp_no}
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="max-w-[260px] px-3 py-3 text-xs text-slate-600">
                      <span className="block break-words">{d.town_city || '—'}</span>
                      <span className="block break-words text-slate-400">{d.full_address || ''}</span>
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 bg-slate-100 text-slate-700 ring-slate-200">
                        {d.last_outcome || 'Not Called'}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-center">{d.call_count || 0}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => {
                            setEditModal(d);
                            setEditOpen(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                        >
                          <Pencil className="h-3 w-3" /> Edit
                        </button>
                        <button
                          onClick={() => openLog(d)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700"
                        >
                          <PhoneCall className="h-3 w-3" /> Log Call
                        </button>
                        <button
                          onClick={() => openHistory(d)}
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

      {/* Log Call Modal */}
      {logModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Log Call — {logModal.full_name}</h3>
              <button onClick={() => setLogModal(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={submitLog} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Outcome</label>
                <select
                  value={logForm.outcome}
                  onChange={(e) => setLogForm({ ...logForm, outcome: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  {OUTCOMES.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Follow-up Date</label>
                <input
                  type="date"
                  value={logForm.follow_up_date}
                  onChange={(e) => setLogForm({ ...logForm, follow_up_date: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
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

      {/* History Modal */}
      {historyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Call History — {historyModal.full_name}</h3>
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
                      <span className="text-sm font-semibold text-slate-900">{h.outcome}</span>
                      <span className="text-xs text-slate-500">{formatDateTime(h.called_at)}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">Caller: {h.caller_name || `#${h.caller_id}`}</p>
                    {h.remarks && <p className="mt-1 text-xs text-slate-600">Remarks: {h.remarks}</p>}
                    {h.follow_up_date && <p className="mt-1 text-xs text-amber-700">Follow-up: {h.follow_up_date}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Assign Modal */}
      {assignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Assign Caller to Devotees</h3>
              <button onClick={() => setAssignModal(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={submitAssign} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-1 text-xs font-semibold text-slate-700">Devotees</p>
                  <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 p-2">
                    {devotees.map((d) => (
                      <label key={d.id} className="flex items-center gap-2 px-1 py-1 text-xs">
                        <input
                          type="checkbox"
                          checked={assignForm.devotee_ids.includes(d.id)}
                          onChange={() => toggleSelect(d.id, 'devotee_ids')}
                        />
                        <span>{d.full_name}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="mb-1 text-xs font-semibold text-slate-700">Callers</p>
                  <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 p-2">
                    {users.map((u) => (
                      <label key={u.id} className="flex items-center gap-2 px-1 py-1 text-xs">
                        <input
                          type="checkbox"
                          checked={assignForm.caller_ids.includes(u.id)}
                          onChange={() => toggleSelect(u.id, 'caller_ids')}
                        />
                        <span>{u.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Follow-up Date</label>
                  <input
                    type="date"
                    value={assignForm.follow_up_date}
                    onChange={(e) => setAssignForm({ ...assignForm, follow_up_date: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
                  <input
                    value={assignForm.notes}
                    onChange={(e) => setAssignForm({ ...assignForm, notes: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAssignModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={assigning}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {assigning ? 'Saving...' : 'Assign'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <DevoteeModal
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        onSave={handleEditSave}
        devotee={editModal}
        t={t}
      />
    </div>
  );
}
