import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Bell,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  Loader2,
  MessageCircle,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';
import SevaNotificationPanel from '../components/SevaNotificationPanel';
import { exportStandardReportPdf } from '../utils/pdfExport';

const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const SAFE_EDIT_FIELDS = new Set(['instructions', 'attachment_url']);

const REPORT_HEADERS = [
  'User Name',
  'Seva Title',
  'Seva Code',
  'Assignment Date',
  'Due Date',
  'Status',
  'Completion Date',
  'Completion Time',
  'Completed By',
  'Completion Note',
];

const PDF_HEADERS = [
  'User Name',
  'Seva Title',
  'Assignment Date',
  'Due Date',
  'Status',
  'Completion Date',
  'Completion Time',
];

function toLocalDate(value) {
  if (!value) return null;
  const s = String(value);
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDate(value) {
  const d = toLocalDate(value);
  if (!d) return '—';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDateTime(value) {
  const d = toLocalDate(value);
  if (!d) return '—';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTime(value) {
  const d = toLocalDate(value);
  if (!d) return '—';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function dateKey(value) {
  if (!value) return '';
  return String(value).slice(0, 10);
}

function todayKey() {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(
    n.getDate()
  ).padStart(2, '0')}`;
}

function effectiveStatus(row) {
  const raw = row?.status || 'Assigned';
  if (raw === 'Overdue') return 'Overdue';
  const due = dateKey(row?.due_date);
  if (
    due &&
    due < todayKey() &&
    !['Completed', 'Rejected', 'Cancelled'].includes(raw)
  ) {
    return 'Overdue';
  }
  return raw;
}

function statusBadgeClass(status) {
  switch (status) {
    case 'Assigned':
      return 'bg-slate-100 text-slate-700 ring-slate-200';
    case 'Accepted':
      return 'bg-indigo-50 text-indigo-700 ring-indigo-200';
    case 'In Progress':
      return 'bg-amber-50 text-amber-700 ring-amber-200';
    case 'Completed':
      return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
    case 'Rejected':
    case 'Cancelled':
      return 'bg-rose-50 text-rose-700 ring-rose-200';
    case 'Overdue':
      return 'bg-orange-50 text-orange-700 ring-orange-200';
    default:
      return 'bg-slate-100 text-slate-700 ring-slate-200';
  }
}

function priorityBadgeClass(priority) {
  switch (String(priority || '').toLowerCase()) {
    case 'urgent':
      return 'bg-rose-50 text-rose-700 ring-rose-200';
    case 'high':
      return 'bg-amber-50 text-amber-700 ring-amber-200';
    case 'medium':
      return 'bg-sky-50 text-sky-700 ring-sky-200';
    default:
      return 'bg-slate-100 text-slate-600 ring-slate-200';
  }
}

function matchesStatus(row, filter) {
  if (!filter || filter === 'all') return true;
  const raw = row?.status || 'Assigned';
  if (filter === 'pending') return raw === 'Assigned' || raw === 'Accepted';
  return effectiveStatus(row) === filter || raw === filter;
}

function reportCells(row) {
  return [
    row.user_name || '',
    row.seva_title || '',
    row.seva_code || '',
    formatDate(row.assigned_at),
    formatDate(row.due_date),
    row.status || '',
    formatDate(row.completed_at),
    formatTime(row.completed_at),
    row.completed_by_name || '',
    row.completion_note || '',
  ];
}

function pdfCells(row) {
  const cells = reportCells(row);
  return [cells[0], cells[1], cells[3], cells[4], cells[5], cells[6], cells[7]];
}

function downloadCsv(content, filename) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function Modal({ title, subtitle, onClose, children, footer, size = 'lg' }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200 ${
          size === 'sm' ? 'max-w-md' : size === 'xl' ? 'max-w-3xl' : 'max-w-2xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">{title}</h3>
            {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/70 px-6 py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

function Detail({ label, value, mono = false, wide = false }) {
  return (
    <div className={wide ? 'sm:col-span-2' : ''}>
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
        {label}
      </p>
      <p
        className={`mt-0.5 text-xs font-medium whitespace-pre-line text-slate-700 ${
          mono ? 'font-mono' : ''
        }`}
      >
        {value || '—'}
      </p>
    </div>
  );
}

const EMPTY_FORM = {
  seva_title: '',
  description: '',
  assigned_to: [],
  department: '',
  priority: 'Medium',
  start_date: '',
  due_date: '',
  instructions: '',
  attachment_url: '',
};

function SevaFormModal({ open, assignment, users, onClose, onSave }) {
  const isEdit = Boolean(assignment);
  const completed = isEdit && assignment.status === 'Completed';
  const [form, setForm] = useState(EMPTY_FORM);
  const [userQuery, setUserQuery] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setUserQuery('');
    setError('');
    if (assignment) {
      setForm({
        seva_title: assignment.seva_title || '',
        description: assignment.description || '',
        assigned_to: [],
        department: assignment.department || '',
        priority: assignment.priority || 'Medium',
        start_date: dateKey(assignment.start_date),
        due_date: dateKey(assignment.due_date),
        instructions: assignment.instructions || '',
        attachment_url: assignment.attachment_url || '',
      });
    } else {
      setForm({ ...EMPTY_FORM, assigned_to: [] });
    }
  }, [open, assignment]);

  if (!open) return null;

  const inputClass =
    'w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500';
  const disabled = (key) => completed && !SAFE_EDIT_FIELDS.has(key);

  const toggleUser = (u) => {
    const key = String(u.id);
    setForm((prev) => {
      const selected = new Set(prev.assigned_to.map(String));
      if (selected.has(key)) selected.delete(key);
      else selected.add(key);
      return {
        ...prev,
        assigned_to: users.filter((x) => selected.has(String(x.id))).map((x) => x.id),
      };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.seva_title.trim()) {
      setError('Seva title is required.');
      return;
    }
    if (!isEdit && form.assigned_to.length === 0) {
      setError('Please select at least one user to assign this seva.');
      return;
    }
    if (
      form.start_date &&
      form.due_date &&
      form.due_date < form.start_date
    ) {
      setError('Due date cannot be before the start date.');
      return;
    }

    let payload;
    if (completed) {
      // Completed records keep their core details; only safe fields may change.
      payload = {
        instructions: form.instructions.trim(),
        attachment_url: form.attachment_url.trim(),
      };
    } else {
      payload = {
        seva_title: form.seva_title.trim(),
        description: form.description.trim(),
        department: form.department.trim(),
        priority: form.priority,
        start_date: form.start_date || null,
        due_date: form.due_date || null,
        instructions: form.instructions.trim(),
        attachment_url: form.attachment_url.trim(),
      };
      if (!isEdit) payload.assigned_to = form.assigned_to;
    }

    setSaving(true);
    try {
      await onSave(payload, isEdit ? assignment.id : null);
      onClose();
    } catch (err) {
      setError(err?.message || 'Failed to save assignment');
    } finally {
      setSaving(false);
    }
  };

  const filteredUsers = users.filter((u) =>
    `${u.name || ''} ${u.username || ''}`
      .toLowerCase()
      .includes(userQuery.trim().toLowerCase())
  );

  return (
    <Modal
      title={isEdit ? 'Edit Seva Assignment' : 'Assign New Seva'}
      subtitle={
        completed
          ? 'This seva is Completed — only Instructions and Attachment can be edited.'
          : isEdit
          ? 'Update the seva details. Use Reassign User to change the assignee.'
          : 'Create a seva and assign it to one or more users.'
      }
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="seva-form"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Assign Seva'}
          </button>
        </>
      }
    >
      {error && (
        <div className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
          {error}
        </div>
      )}

      <form id="seva-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Seva Title *
          </label>
          <input
            type="text"
            value={form.seva_title}
            disabled={disabled('seva_title')}
            onChange={(e) => setForm({ ...form, seva_title: e.target.value })}
            placeholder="e.g. Sunday Feast Prasadam Service"
            className={inputClass}
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Description
          </label>
          <textarea
            rows={3}
            value={form.description}
            disabled={disabled('description')}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Brief description of the seva..."
            className={inputClass}
          />
        </div>

        {!isEdit ? (
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700">
                Assign to User * ({form.assigned_to.length} selected)
              </label>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    assigned_to: [],
                  }))
                }
                className="text-[11px] font-semibold text-rose-600 hover:text-rose-700"
              >
                Clear
              </button>
            </div>
            <div className="mb-2 flex items-center gap-2 rounded-xl border border-slate-300 px-3">
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Search users..."
                className="w-full bg-transparent py-2 text-xs focus:outline-none"
              />
            </div>
            <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-2">
              {filteredUsers.length === 0 ? (
                <p className="px-2 py-3 text-center text-xs text-slate-500">
                  No users found
                </p>
              ) : (
                filteredUsers.map((u) => {
                  const checked = form.assigned_to
                    .map(String)
                    .includes(String(u.id));
                  return (
                    <label
                      key={u.id}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs transition ${
                        checked
                          ? 'bg-indigo-50 text-indigo-900'
                          : 'text-slate-700 hover:bg-white'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleUser(u)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="font-semibold">{u.name}</span>
                      <span className="text-slate-400">@{u.username}</span>
                      {u.role && (
                        <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500 ring-1 ring-slate-200">
                          {u.role}
                        </span>
                      )}
                    </label>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Currently assigned to:</span>{' '}
            {assignment.user_name || '—'}
            <span className="block text-[11px] text-slate-400">
              Use the Reassign User action to change the assignee.
            </span>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Department
            </label>
            <input
              type="text"
              value={form.department}
              disabled={disabled('department')}
              onChange={(e) => setForm({ ...form, department: e.target.value })}
              placeholder="Optional"
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Priority
            </label>
            <select
              value={form.priority}
              disabled={disabled('priority')}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
              className={inputClass}
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Start Date
            </label>
            <input
              type="date"
              value={form.start_date}
              disabled={disabled('start_date')}
              onChange={(e) => setForm({ ...form, start_date: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Due Date
            </label>
            <input
              type="date"
              value={form.due_date}
              disabled={disabled('due_date')}
              onChange={(e) => setForm({ ...form, due_date: e.target.value })}
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Instructions
          </label>
          <textarea
            rows={3}
            value={form.instructions}
            onChange={(e) => setForm({ ...form, instructions: e.target.value })}
            placeholder="Step-by-step instructions for the assignee..."
            className={inputClass}
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Attachment URL / Data URL
          </label>
          <input
            type="text"
            value={form.attachment_url}
            onChange={(e) => setForm({ ...form, attachment_url: e.target.value })}
            placeholder="https://... or data:..."
            className={inputClass}
          />
        </div>
      </form>
    </Modal>
  );
}

function ReassignModal({ open, assignment, users, onClose, onSave }) {
  const [targetId, setTargetId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const current = Array.isArray(assignment?.assigned_to)
      ? assignment.assigned_to[0]
      : assignment?.assigned_to;
    setTargetId(current != null ? String(current) : '');
    setError('');
  }, [open, assignment]);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!targetId) {
      setError('Please choose a user to reassign this seva to.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      // Send an array of ids, matching the create-assignment payload shape.
      await onSave(assignment.id, [targetId]);
      onClose();
    } catch (err) {
      setError(err?.message || 'Failed to reassign seva');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Reassign User"
      subtitle={`${assignment?.seva_title || 'Seva'} · ${
        assignment?.seva_code || ''
      }`}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="reassign-form"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {saving ? 'Saving...' : 'Reassign'}
          </button>
        </>
      }
    >
      {error && (
        <div className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
          {error}
        </div>
      )}
      <form id="reassign-form" onSubmit={handleSubmit}>
        <label className="mb-1 block text-xs font-semibold text-slate-700">
          New Assignee *
        </label>
        <select
          value={targetId}
          onChange={(e) => setTargetId(e.target.value)}
          className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
        >
          <option value="">Select a user...</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name} (@{u.username}){u.is_active === false ? ' — inactive' : ''}
            </option>
          ))}
        </select>
        <p className="mt-2 text-[11px] text-slate-500">
          The new assignee will receive a notification about this seva.
        </p>
      </form>
    </Modal>
  );
}

export default function SevaManagement({ user, t }) {
  const toast = useToast();
  const confirm = useConfirm();

  const [summary, setSummary] = useState({});
  const [assignments, setAssignments] = useState([]);
  const [users, setUsers] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [visibleCount, setVisibleCount] = useState(25);

  const [notificationOpen, setNotificationOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [viewRow, setViewRow] = useState(null);
  const [reassignRow, setReassignRow] = useState(null);
  const [historyRow, setHistoryRow] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [cancelRow, setCancelRow] = useState(null);
  const [waConfirmData, setWaConfirmData] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [actionMenuRow, setActionMenuRow] = useState(null);
  const [writeBusy, setWriteBusy] = useState(false);

  const [reportFrom, setReportFrom] = useState('');
  const [reportTo, setReportTo] = useState('');
  const [reportRows, setReportRows] = useState([]);
  const [exporting, setExporting] = useState('');

  const pageTitle = t?.navSevaManagement || t?.navSeva || 'Seva Management';

  const loadAll = async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    setError('');
    const [sRes, aRes, uRes, nRes] = await Promise.allSettled([
      apiRequest('/api/seva/admin/summary'),
      apiRequest('/api/seva/admin/assignments'),
      apiRequest('/api/seva/admin/users'),
      apiRequest('/api/seva/notifications'),
    ]);

    const failed = [];
    if (sRes.status === 'fulfilled') {
      setSummary(sRes.value?.summary || {});
    } else failed.push('summary');

    if (aRes.status === 'fulfilled') {
      setAssignments(
        Array.isArray(aRes.value?.assignments) ? aRes.value.assignments : []
      );
    } else failed.push('assignments');

    if (uRes.status === 'fulfilled') {
      setUsers(Array.isArray(uRes.value?.users) ? uRes.value.users : []);
    } else failed.push('users');

    if (nRes.status === 'fulfilled') {
      setNotifications(
        Array.isArray(nRes.value?.notifications) ? nRes.value.notifications : []
      );
      setUnread(nRes.value?.unread ?? sRes.value?.summary?.unread ?? 0);
    } else failed.push('notifications');

    if (failed.length > 0) {
      setError(`Could not load: ${failed.join(', ')}. Please try again.`);
    }
    if (!quiet) setLoading(false);
  };

  // Lightweight refresh used by the 30-second poll and after writes.
  const refreshHeader = useCallback(async () => {
    const [sRes, nRes] = await Promise.allSettled([
      apiRequest('/api/seva/admin/summary'),
      apiRequest('/api/seva/notifications'),
    ]);
    if (sRes.status === 'fulfilled') setSummary(sRes.value?.summary || {});
    if (nRes.status === 'fulfilled') {
      setNotifications(
        Array.isArray(nRes.value?.notifications) ? nRes.value.notifications : []
      );
      setUnread(nRes.value?.unread ?? 0);
    }
  }, []);

  useEffect(() => {
    loadAll();
    const timer = setInterval(refreshHeader, 30000);
    return () => clearInterval(timer);
  }, [refreshHeader]);

  useEffect(() => {
    setVisibleCount(25);
  }, [statusFilter, search, userFilter, departmentFilter, dateFrom, dateTo]);

  const filtered = useMemo(() => {
    let list = assignments.filter((row) => matchesStatus(row, statusFilter));

    if (userFilter) {
      const selected = users.find((u) => String(u.id) === String(userFilter));
      list = list.filter(
        (row) =>
          (selected && row.user_name === selected.name) ||
          String(row.user_id ?? '') === String(userFilter) ||
          String(row.assigned_to ?? '') === String(userFilter) ||
          row.user_name === String(userFilter)
      );
    }

    if (departmentFilter.trim()) {
      const q = departmentFilter.trim().toLowerCase();
      list = list.filter((row) =>
        String(row.department || '').toLowerCase().includes(q)
      );
    }

    if (dateFrom || dateTo) {
      list = list.filter((row) => {
        const key = dateKey(row.assigned_at);
        if (!key) return false;
        if (dateFrom && key < dateFrom) return false;
        if (dateTo && key > dateTo) return false;
        return true;
      });
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((row) =>
        [
          row.seva_code,
          row.seva_title,
          row.description,
          row.instructions,
          row.user_name,
          row.assigned_by_name,
          row.department,
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      );
    }
    return list;
  }, [
    assignments,
    statusFilter,
    userFilter,
    departmentFilter,
    dateFrom,
    dateTo,
    search,
    users,
  ]);

  const visible = filtered.slice(0, visibleCount);

  const summaryCards = [
    {
      key: 'total',
      label: 'Total Assigned Seva',
      value: summary.total ?? assignments.length,
      filter: 'all',
      icon: ClipboardList,
      accent: 'text-indigo-600 bg-indigo-50',
      ring: 'ring-indigo-200/70',
    },
    {
      key: 'pending',
      label: 'Pending Seva',
      value:
        (Number(summary.assigned) || 0) + (Number(summary.accepted) || 0),
      filter: 'pending',
      icon: Clock,
      accent: 'text-sky-600 bg-sky-50',
      ring: 'ring-sky-200/70',
    },
    {
      key: 'in_progress',
      label: 'In Progress Seva',
      value: summary.in_progress || 0,
      filter: 'In Progress',
      icon: Loader2,
      accent: 'text-amber-600 bg-amber-50',
      ring: 'ring-amber-200/70',
    },
    {
      key: 'completed',
      label: 'Completed Seva',
      value: summary.completed || 0,
      filter: 'Completed',
      icon: CheckCircle2,
      accent: 'text-emerald-600 bg-emerald-50',
      ring: 'ring-emerald-200/70',
    },
    {
      key: 'overdue',
      label: 'Overdue Seva',
      value: summary.overdue || 0,
      filter: 'Overdue',
      icon: AlertTriangle,
      accent: 'text-orange-600 bg-orange-50',
      ring: 'ring-orange-200/70',
    },
  ];

  /* ------------------------------ writes ------------------------------ */

  const handleSaveAssignment = async (payload, id) => {
    setWriteBusy(true);
    try {
      if (id) {
        await apiRequest(`/api/seva/admin/assignments/${id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        toast.success('Seva assignment updated successfully!');
      } else {
        const res = await apiRequest('/api/seva/admin/assignments', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        const count = Array.isArray(res?.created)
          ? res.created.length
          : res?.created ?? payload.assigned_to.length;
        toast.success(`Seva assigned to ${count} user${count === 1 ? '' : 's'}!`);

        const mySevaUrl = `${window.location.origin}/?page=seva-requests`;
        const recipients = (payload.assigned_to || []).map((uid) => {
          const u = users.find((x) => String(x.id) === String(uid));
          const digits = String(u?.phone || '').replace(/\D/g, '');
          const normalized =
            digits.length === 10
              ? `91${digits}`
              : digits.startsWith('0')
              ? `91${digits.slice(1)}`
              : digits;
          const msg = [
            `Hare Krishna${u?.name ? ` ${u.name} Ji` : ''}!`,
            '',
            `You have been assigned a new Seva: "${payload.seva_title}"`,
            payload.department ? `Department: ${payload.department}` : '',
            payload.due_date ? `Due Date: ${payload.due_date}` : '',
            '',
            `Please click below to view & confirm your Seva:`,
            mySevaUrl,
          ]
            .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
            .join('\n');
          return {
            id: uid,
            name: u?.name || u?.username || `User #${uid}`,
            phone: u?.phone || '',
            waUrl: normalized.length >= 10 ? `https://wa.me/${normalized}?text=${encodeURIComponent(msg)}` : null,
          };
        });
        if (recipients.length === 1 && recipients[0].waUrl) {
          window.open(recipients[0].waUrl, '_blank', 'noopener,noreferrer');
        }
        if (recipients.length > 0) {
          setWaConfirmData({ title: payload.seva_title, recipients });
        }
      }
      await loadAll({ quiet: true });
    } finally {
      setWriteBusy(false);
    }
  };

  const handleReassign = async (id, assignedTo) => {
    setWriteBusy(true);
    try {
      await apiRequest(`/api/seva/admin/assignments/${id}/reassign`, {
        method: 'POST',
        body: JSON.stringify({ assigned_to: assignedTo }),
      });
      toast.success('Seva reassigned successfully!');
      await loadAll({ quiet: true });
    } finally {
      setWriteBusy(false);
    }
  };

  const handleSendSevaReminder = (row) => {
    const rawPhone = row.assigned_to_phone || row.contact_no || row.whatsapp_no || row.phone || '';
    const digitsOnly = String(rawPhone || '').replace(/\D/g, '');
    if (digitsOnly.length < 10) {
      toast.error(`No WhatsApp number found for "${row.user_name || row.seva_title || ''}". Please add mobile number in User Care or Profile.`);
      return;
    }
    const normalized =
      digitsOnly.length === 10
        ? `91${digitsOnly}`
        : digitsOnly.startsWith('0')
        ? `91${digitsOnly.slice(1)}`
        : digitsOnly;
    const mySevaUrl = `${window.location.origin}/?page=seva-requests`;
    const message = `Hare Krishna${row.user_name ? ` ${row.user_name} Ji` : ''}, you have been assigned Seva: "${row.seva_title || 'this seva'}"${
      row.due_date ? ` (Due: ${row.due_date})` : ''
    }.\n\nOpen My Seva directly: ${mySevaUrl}`;
    window.open(`https://wa.me/${normalized}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
    toast.success(`Opening WhatsApp chat for "${row.seva_title || 'this seva'}"...`);
  };

  const handleCancelSeva = async () => {
    if (!cancelRow || writeBusy) return;
    const reason = cancelReason.trim();
    if (!reason) {
      toast.error('Please provide a reason for cancellation.');
      return;
    }
    const ok = await confirm({
      title: 'Cancel This Seva?',
      message: `Cancel "${cancelRow.seva_title || 'this seva'}"? The assignee will be notified.`,
      confirmText: 'Yes, Cancel Seva',
      variant: 'danger',
    });
    if (!ok) return;
    setWriteBusy(true);
    try {
      await apiRequest(`/api/seva/admin/assignments/${cancelRow.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      toast.success('Seva cancelled.');
      setCancelRow(null);
      setCancelReason('');
      await loadAll({ quiet: true });
    } catch (err) {
      toast.error(err?.message || 'Failed to cancel seva');
    } finally {
      setWriteBusy(false);
    }
  };

  const openHistory = async (row) => {
    setHistoryRow(row);
    setHistory([]);
    setHistoryLoading(true);
    try {
      const res = await apiRequest(
        `/api/seva/admin/assignments/${row.id}/history`
      );
      setHistory(Array.isArray(res?.history) ? res.history : []);
    } catch (err) {
      toast.error(err?.message || 'Failed to load completion history');
    } finally {
      setHistoryLoading(false);
    }
  };

  /* --------------------------- notifications -------------------------- */

  const handleMarkRead = async (n) => {
    try {
      await apiRequest(`/api/seva/notifications/${n.id}/read`, {
        method: 'POST',
      });
      await refreshHeader();
    } catch (err) {
      toast.error(err?.message || 'Failed to mark notification as read');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await apiRequest('/api/seva/notifications/read-all', { method: 'POST' });
      toast.success('All notifications marked as read.');
      await refreshHeader();
    } catch (err) {
      toast.error(err?.message || 'Failed to update notifications');
    }
  };

  const handleOpenAssignment = (n) => {
    setNotificationOpen(false);
    const row = assignments.find(
      (a) => String(a.id) === String(n.assignment_id)
    );
    setViewRow(
      row || {
        id: n.assignment_id,
        seva_code: n.seva_code,
        seva_title: n.seva_title,
        notification_only: true,
      }
    );
  };

  /* ------------------------------- report ----------------------------- */

  const fetchReport = async () => {
    const params = new URLSearchParams();
    if (reportFrom) params.set('from', reportFrom);
    if (reportTo) params.set('to', reportTo);
    const qs = params.toString();
    const res = await apiRequest(
      `/api/seva/admin/report${qs ? `?${qs}` : ''}`
    );
    const rows = Array.isArray(res?.rows) ? res.rows : [];
    setReportRows(rows);
    return rows;
  };

  const handleExport = async (kind) => {
    setExporting(kind);
    try {
      const rows = await fetchReport();
      if (rows.length === 0) {
        toast.error('No seva records found for the selected date range.');
        return;
      }
      const date = new Date().toISOString().slice(0, 10);
      const base = `ISKCON_Seva_Report_${date}`;

      if (kind === 'xlsx') {
        const mod = await import('xlsx');
        const XLSX = mod.default || mod;
        const utils = XLSX.utils || mod.utils;
        const data = rows.map((row) => {
          const cells = reportCells(row);
          const obj = {};
          REPORT_HEADERS.forEach((header, idx) => {
            obj[header] = cells[idx];
          });
          return obj;
        });
        const ws = utils.json_to_sheet(data);
        const wb = utils.book_new();
        utils.book_append_sheet(wb, ws, 'Seva Report');
        XLSX.writeFile(wb, `${base}.xlsx`);
      } else if (kind === 'csv') {
        const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const lines = [
          REPORT_HEADERS.map(escape).join(','),
          ...rows.map((row) => reportCells(row).map(escape).join(',')),
        ];
        downloadCsv(`\uFEFF${lines.join('\r\n')}`, `${base}.csv`);
      } else {
        await exportStandardReportPdf({
          reportTitle: 'Seva Report',
          subtitle: `Period: ${reportFrom || 'All'} to ${reportTo || 'All'} · ${rows.length} record(s)`,
          leftMeta: `PERIOD: ${reportFrom || 'ALL'} TO ${reportTo || 'ALL'}`,
          rightMeta: `TOTAL SEVAS: ${rows.length}`,
          head: PDF_HEADERS,
          body: rows.map(pdfCells),
          filename: `${base}.pdf`,
          accent: 'bw',
          orientation: 'portrait',
          footerLabel: 'ISKCON Radhapur Devotee Care · Seva Report',
        });
      }

      toast.success(`Exported ${rows.length} seva record(s) to ${kind.toUpperCase()}.`);
    } catch (err) {
      toast.error(err?.message || `Failed to export ${kind.toUpperCase()}`);
    } finally {
      setExporting('');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-600">
            <ClipboardList className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">{pageTitle}</h3>
            <p className="text-xs text-slate-500">
              Assign, track and report seva for {user?.name || 'your team'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setNotificationOpen((v) => !v)}
            aria-label="Seva notifications"
            className="relative inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
          >
            <Bell className="h-4 w-4 text-indigo-600" />
            Notifications
            {unread > 0 && (
              <span className="absolute -right-1.5 -top-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-[18px] text-white ring-2 ring-white">
                {unread > 99 ? '99+' : unread}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            Assign Seva
          </button>
        </div>
      </div>

      {notificationOpen && (
        <SevaNotificationPanel
          notifications={notifications}
          onClose={() => setNotificationOpen(false)}
          onMarkRead={handleMarkRead}
          onMarkAllRead={handleMarkAllRead}
          onOpenAssignment={handleOpenAssignment}
        />
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl bg-white py-20 text-sm text-slate-500 shadow-sm ring-1 ring-slate-200/80">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          Loading seva data...
        </div>
      ) : (
        <>
          {error && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-rose-50 px-5 py-4 text-sm font-semibold text-rose-700 ring-1 ring-rose-200">
              <span className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                {error}
              </span>
              <button
                type="button"
                onClick={() => loadAll()}
                className="rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
              >
                Retry
              </button>
            </div>
          )}

          {/* Summary cards */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
            {summaryCards.map((card) => {
              const Icon = card.icon;
              const active = statusFilter === card.filter;
              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => setStatusFilter(card.filter)}
                  className={`rounded-2xl bg-white p-4 text-left shadow-sm ring-1 transition ${
                    active ? `ring-2 ${card.ring}` : 'ring-slate-200/80 hover:ring-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">
                      {card.label}
                    </span>
                    <span className={`rounded-lg p-1.5 ${card.accent}`}>
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-bold text-slate-900">
                    {card.value ?? 0}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Reports */}
          <div className="mb-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">Seva Reports</h4>
                  <p className="text-[11px] text-slate-500">
                    Export assignment records for a date range
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={reportFrom}
                  onChange={(e) => setReportFrom(e.target.value)}
                  title="Report from"
                  className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                />
                <span className="text-xs text-slate-400">to</span>
                <input
                  type="date"
                  value={reportTo}
                  onChange={(e) => setReportTo(e.target.value)}
                  title="Report to"
                  className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={Boolean(exporting)}
                onClick={() => handleExport('xlsx')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
              >
                {exporting === 'xlsx' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                )}
                Export XLSX
              </button>
              <button
                type="button"
                disabled={Boolean(exporting)}
                onClick={() => handleExport('csv')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-700 transition hover:bg-sky-100 disabled:opacity-50"
              >
                {exporting === 'csv' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                Export CSV
              </button>
              <button
                type="button"
                disabled={Boolean(exporting)}
                onClick={() => handleExport('pdf')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
              >
                {exporting === 'pdf' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileText className="h-3.5 w-3.5" />
                )}
                Export PDF
              </button>
              {reportRows.length > 0 && (
                <span className="ml-auto text-[11px] font-semibold text-slate-500">
                  Last fetched: {reportRows.length} record(s)
                </span>
              )}
            </div>
          </div>

          {/* Assignments */}
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
                  <ClipboardList className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Seva Assignments ({filtered.length})
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Click a summary card or use the filters below to narrow the list
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-semibold text-slate-500">
                Showing {visible.length} of {filtered.length}
              </span>
            </div>

            {/* Filters */}
            <div className="mb-4 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-2 lg:grid-cols-6">
              <div className="relative lg:col-span-2">
                <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search title, code, user..."
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="Accepted">Accepted</option>
                <option value="In Progress">In Progress</option>
                <option value="Completed">Completed</option>
                <option value="Overdue">Overdue</option>
                <option value="Rejected">Rejected</option>
                <option value="Cancelled">Cancelled</option>
              </select>
              <select
                value={userFilter}
                onChange={(e) => setUserFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="">All Users</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
              <div className="relative">
                <Building2 className="absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={departmentFilter}
                  onChange={(e) => setDepartmentFilter(e.target.value)}
                  placeholder="Department"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-8 text-xs focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-600">
                <CalendarDays className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  title="Assigned from"
                  className="w-[105px] min-w-0 bg-transparent text-[11px] focus:outline-none"
                />
                <span className="text-slate-400">-</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  title="Assigned to"
                  className="w-[105px] min-w-0 bg-transparent text-[11px] focus:outline-none"
                />
              </div>
            </div>

            {(statusFilter !== 'all' ||
              search ||
              userFilter ||
              departmentFilter ||
              dateFrom ||
              dateTo) && (
              <div className="mb-3 flex items-center gap-2 text-[11px] text-slate-500">
                <Filter className="h-3.5 w-3.5" />
                Filters applied
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setSearch('');
                    setUserFilter('');
                    setDepartmentFilter('');
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 font-semibold text-slate-600 hover:bg-slate-200"
                >
                  <X className="h-3 w-3" /> Clear all
                </button>
              </div>
            )}

            {visible.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                No seva assignments match your filters.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                <table className="w-full min-w-[1180px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/80 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-3">Seva ID</th>
                      <th className="px-3 py-3">Seva Title</th>
                      <th className="px-3 py-3">Assigned User</th>
                      <th className="whitespace-nowrap px-3 py-3">Assigned Date</th>
                      <th className="whitespace-nowrap px-3 py-3">Due Date</th>
                      <th className="px-3 py-3">Priority</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="whitespace-nowrap px-3 py-3">Completion Date</th>
                      <th className="whitespace-nowrap px-3 py-3">Completion Time</th>
                      <th className="px-3 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visible.map((row) => {
                      const status = effectiveStatus(row);
                      const closed = ['Completed', 'Rejected', 'Cancelled'].includes(
                        row.status
                      );
                      return (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="whitespace-nowrap px-3 py-3 font-mono text-[11px] font-semibold text-indigo-600">
                            {row.seva_code || `#${row.id}`}
                          </td>
                          <td className="max-w-[220px] px-3 py-3">
                            <div className="truncate font-semibold text-slate-900" title={row.seva_title}>
                              {row.seva_title || '—'}
                            </div>
                            {row.description && (
                              <div
                                className="max-w-[220px] truncate text-[11px] text-slate-400"
                                title={row.description}
                              >
                                {row.description}
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-700">
                            {row.user_name || '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">
                            {formatDate(row.assigned_at)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">
                            {formatDate(row.due_date)}
                          </td>
                          <td className="px-3 py-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${priorityBadgeClass(
                                row.priority
                              )}`}
                            >
                              {row.priority || 'Medium'}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${statusBadgeClass(
                                status
                              )}`}
                            >
                              {status}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">
                            {row.completed_at ? formatDate(row.completed_at) : '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">
                            {row.completed_at ? formatTime(row.completed_at) : '—'}
                          </td>
                          <td className="px-3 py-3">
                            <div className="relative inline-block">
                              <button
                                type="button"
                                onClick={() => setActionMenuRow((prev) => (prev?.id === row.id ? null : row))}
                                title="Actions"
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                              >
                                <MoreVertical className="h-4 w-4" />
                              </button>
                              {actionMenuRow?.id === row.id && (
                                <div className="absolute right-0 z-30 mt-1.5 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActionMenuRow(null);
                                      handleSendSevaReminder(row);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-700"
                                  >
                                    <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                                    WhatsApp Reminder
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActionMenuRow(null);
                                      setEditing(row);
                                      setFormOpen(true);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                                  >
                                    <Pencil className="h-3.5 w-3.5 text-indigo-600" />
                                    Edit Assignment
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActionMenuRow(null);
                                      setReassignRow(row);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-sky-50 hover:text-sky-600"
                                  >
                                    <UserRound className="h-3.5 w-3.5 text-sky-600" />
                                    Reassign User
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActionMenuRow(null);
                                      openHistory(row);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-amber-50 hover:text-amber-600"
                                  >
                                    <History className="h-3.5 w-3.5 text-amber-600" />
                                    Completion History
                                  </button>
                                  <button
                                    type="button"
                                    disabled={closed}
                                    onClick={() => {
                                      if (closed) return;
                                      setActionMenuRow(null);
                                      setCancelRow(row);
                                      setCancelReason('');
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    <Ban className="h-3.5 w-3.5 text-rose-600" />
                                    Cancel Seva
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      setActionMenuRow(null);
                                      const ok = await confirm({
                                        title: 'Delete This Seva?',
                                        message: `Permanently delete "${row.seva_title || 'this seva'}"? This cannot be undone.`,
                                        confirmText: 'Delete',
                                        variant: 'danger',
                                      });
                                      if (!ok) return;
                                      setWriteBusy(true);
                                      try {
                                        await apiRequest(`/api/seva/admin/assignments/${row.id}`, {
                                          method: 'DELETE',
                                        });
                                        toast.success('Seva deleted.');
                                        await loadAll({ quiet: true });
                                      } catch (err) {
                                        toast.error(err?.message || 'Failed to delete seva');
                                      } finally {
                                        setWriteBusy(false);
                                      }
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-rose-700 hover:bg-rose-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                                    Delete Seva
                                  </button>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {visible.length < filtered.length && (
              <div className="mt-4 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((n) => n + 25)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Show More ({filtered.length - visible.length} remaining)
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

        </>
      )}

      {/* Create / Edit */}
      <SevaFormModal
        open={formOpen}
        assignment={editing}
        users={users}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSave={handleSaveAssignment}
      />

      {/* Reassign */}
      <ReassignModal
        open={Boolean(reassignRow)}
        assignment={reassignRow}
        users={users}
        onClose={() => setReassignRow(null)}
        onSave={handleReassign}
      />

      {/* View details */}
      {viewRow && (
        <Modal
          title="Seva Details"
          subtitle={`${viewRow.seva_code || `#${viewRow.id}`} · ${
            viewRow.seva_title || 'Untitled Seva'
          }`}
          onClose={() => setViewRow(null)}
          size="xl"
          footer={
            <button
              type="button"
              onClick={() => setViewRow(null)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
          }
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <Detail label="Seva Code" value={viewRow.seva_code} mono />
            <Detail
              label="Status"
              value={effectiveStatus(viewRow)}
            />
            <Detail label="Priority" value={viewRow.priority || 'Medium'} />
            <Detail label="Assigned User" value={viewRow.user_name} />
            <Detail label="Assigned By" value={viewRow.assigned_by_name} />
            <Detail label="Department" value={viewRow.department} />
            <Detail label="Start Date" value={formatDate(viewRow.start_date)} />
            <Detail label="Due Date" value={formatDate(viewRow.due_date)} />
            <Detail label="Assigned At" value={formatDateTime(viewRow.assigned_at)} />
            <Detail label="Accepted At" value={formatDateTime(viewRow.accepted_at)} />
            <Detail label="Started At" value={formatDateTime(viewRow.started_at)} />
            <Detail label="Completed At" value={formatDateTime(viewRow.completed_at)} />
            <Detail label="Completed By" value={viewRow.completed_by} />
            <Detail
              label="Completion Time"
              value={viewRow.completed_at ? formatTime(viewRow.completed_at) : ''}
            />
            <Detail label="Assigned By (id)" value={viewRow.assigned_by} mono />
            <Detail label="Description" value={viewRow.description} wide />
            <Detail label="Instructions" value={viewRow.instructions} wide />
            <Detail label="Completion Note" value={viewRow.completion_note} wide />
            <div className="sm:col-span-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Attachment
              </p>
              {viewRow.attachment_url ? (
                <a
                  href={viewRow.attachment_url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-0.5 inline-flex items-center gap-1 break-all text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  Open attachment <ChevronRight className="h-3 w-3" />
                </a>
              ) : (
                <p className="mt-0.5 text-xs text-slate-700">—</p>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* Completion history */}
      {historyRow && (
        <Modal
          title="Completion History"
          subtitle={`${historyRow.seva_code || `#${historyRow.id}`} · ${
            historyRow.seva_title || 'Untitled Seva'
          }`}
          onClose={() => setHistoryRow(null)}
          size="xl"
          footer={
            <button
              type="button"
              onClick={() => setHistoryRow(null)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
          }
        >
          {historyLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
              Loading history...
            </div>
          ) : history.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No history recorded for this seva yet.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">When</th>
                    <th className="px-3 py-2.5">Action</th>
                    <th className="px-3 py-2.5">Status Change</th>
                    <th className="px-3 py-2.5">Remarks</th>
                    <th className="px-3 py-2.5">Performed By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                        {formatDateTime(h.created_at)}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-800">
                        {h.action || '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                        {h.old_status || '—'} → {h.new_status || '—'}
                      </td>
                      <td className="max-w-[240px] whitespace-pre-line px-3 py-2.5 text-slate-600">
                        {h.remarks || '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                        {h.performed_by || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}

      {/* WhatsApp Confirmation Modal after Assign Seva */}
      {waConfirmData && (
        <Modal
          title="Seva Assigned — WhatsApp Confirmation"
          subtitle={`Seva: ${waConfirmData.title}`}
          onClose={() => setWaConfirmData(null)}
          size="sm"
          footer={
            <button
              type="button"
              onClick={() => setWaConfirmData(null)}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Done
            </button>
          }
        >
          <p className="mb-3 text-xs text-slate-600">
            Click below to send the WhatsApp confirmation message with the direct <strong>My Seva</strong> link:
          </p>
          <div className="space-y-2">
            {waConfirmData.recipients.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-slate-900">{r.name}</p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {r.phone || 'No mobile number added'}
                  </p>
                </div>
                {r.waUrl ? (
                  <a
                    href={r.waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Send WhatsApp
                  </a>
                ) : (
                  <span className="shrink-0 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700">
                    Add mobile in User Care
                  </span>
                )}
              </div>
            ))}
          </div>
        </Modal>
      )}

      {/* Cancel with reason */}
      {cancelRow && (
        <Modal
          title="Cancel Seva"
          subtitle={`${cancelRow.seva_code || `#${cancelRow.id}`} · ${
            cancelRow.seva_title || 'Untitled Seva'
          }`}
          onClose={() => {
            setCancelRow(null);
            setCancelReason('');
          }}
          size="sm"
          footer={
            <>
              <button
                type="button"
                disabled={writeBusy}
                onClick={() => {
                  setCancelRow(null);
                  setCancelReason('');
                }}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Keep Seva
              </button>
              <button
                type="button"
                disabled={writeBusy}
                onClick={handleCancelSeva}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {writeBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {writeBusy ? 'Cancelling...' : 'Cancel Seva'}
              </button>
            </>
          }
        >
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Reason for cancellation *
          </label>
          <textarea
            rows={4}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Explain why this seva is being cancelled..."
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 focus:outline-none"
          />
        </Modal>
      )}
    </div>
  );
}
