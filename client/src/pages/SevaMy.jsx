import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Loader2,
  Play,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';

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

function todayKey() {
  const now = new Date();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${m}-${d}`;
}

function isOverdue(row) {
  const status = row?.status || '';
  if (['Completed', 'Rejected', 'Cancelled'].includes(status)) return false;
  const due = row?.due_date ? String(row.due_date).slice(0, 10) : '';
  if (!due) return false;
  return due < todayKey();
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

function Field({ label, value, mono = false }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
        {label}
      </p>
      <p
        className={`mt-0.5 text-xs font-medium text-slate-700 ${
          mono ? 'font-mono' : ''
        }`}
      >
        {value || '—'}
      </p>
    </div>
  );
}

export default function SevaMy({ user, t }) {
  const toast = useToast();
  const confirm = useConfirm();

  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  // Small modals used before posting (they collect optional free text).
  const [completeTarget, setCompleteTarget] = useState(null);
  const [completionNote, setCompletionNote] = useState('');
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  const pageTitle = t?.navSevaMy || t?.navSeva || 'My Seva';

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/seva/my');
      setAssignments(Array.isArray(res?.assignments) ? res.assignments : []);
    } catch (err) {
      setError(err?.message || 'Failed to load your seva assignments');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const runAction = async (id, path, body, successMessage) => {
    setBusyId(id);
    try {
      await apiRequest(path, {
        method: 'POST',
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      toast.success(successMessage);
      await load();
      return true;
    } catch (err) {
      toast.error(err?.message || 'Action failed. Please try again.');
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleAccept = (row) =>
    runAction(
      row.id,
      `/api/seva/my/${row.id}/accept`,
      null,
      `"${row.seva_title || 'Seva'}" accepted. Thank you!`
    );

  const handleStart = (row) =>
    runAction(
      row.id,
      `/api/seva/my/${row.id}/start`,
      null,
      `"${row.seva_title || 'Seva'}" is now In Progress.`
    );

  const handleComplete = async () => {
    if (!completeTarget || busyId) return;
    const note = completionNote.trim();
    const ok = await confirm({
      title: 'Mark Seva as Completed?',
      message: `Confirm that "${completeTarget.seva_title || 'this seva'}" has been completed? This action cannot be undone.`,
      confirmText: 'Yes, Complete',
      variant: 'warning',
    });
    if (!ok) return;
    const done = await runAction(
      completeTarget.id,
      `/api/seva/my/${completeTarget.id}/complete`,
      { completion_note: note },
      'Seva marked as completed. Thank you for your service!'
    );
    if (done) {
      setCompleteTarget(null);
      setCompletionNote('');
    }
  };

  const handleReject = async () => {
    if (!rejectTarget || busyId) return;
    const reason = rejectReason.trim();
    if (!reason) {
      toast.error('Please enter a reason for rejecting this seva.');
      return;
    }
    const ok = await confirm({
      title: 'Reject This Seva?',
      message: `Reject "${rejectTarget.seva_title || 'this seva'}"? Please make sure the admin team is informed.`,
      confirmText: 'Yes, Reject',
      variant: 'danger',
    });
    if (!ok) return;
    const done = await runAction(
      rejectTarget.id,
      `/api/seva/my/${rejectTarget.id}/reject`,
      { reason },
      'Seva rejected. The admin team has been notified.'
    );
    if (done) {
      setRejectTarget(null);
      setRejectReason('');
    }
  };

  const rows = Array.isArray(assignments) ? assignments : [];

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
              Hare Krishna {user?.name || 'Devotee'} — seva assigned to you and its
              current status
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
          {rows.length} assignment{rows.length === 1 ? '' : 's'}
        </span>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl bg-white py-16 text-sm text-slate-500 shadow-sm ring-1 ring-slate-200/80">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          Loading your seva assignments...
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-rose-50 p-6 text-center shadow-sm ring-1 ring-rose-200">
          <p className="text-sm font-semibold text-rose-700">{error}</p>
          <button
            type="button"
            onClick={load}
            className="mt-3 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
          >
            Try Again
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl bg-white py-16 text-center shadow-sm ring-1 ring-slate-200/80">
          <div className="rounded-xl bg-slate-100 p-3 text-slate-400">
            <ClipboardList className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-slate-700">No seva assigned yet</p>
          <p className="text-xs text-slate-500">
            When the admin team assigns you a seva, it will appear here.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {rows.map((row) => {
            const overdue = isOverdue(row);
            const status = overdue ? 'Overdue' : row.status || 'Assigned';
            const busy = busyId === row.id;
            const isAssigned = row.status === 'Assigned';
            const isAccepted = row.status === 'Accepted';
            const isInProgress = row.status === 'In Progress';
            const isClosed = ['Completed', 'Rejected', 'Cancelled'].includes(row.status);

            return (
              <div
                key={row.id}
                className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80"
              >
                {/* Card header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {row.seva_code && (
                        <span className="font-mono text-[10px] font-bold text-indigo-600">
                          {row.seva_code}
                        </span>
                      )}
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${priorityBadgeClass(
                          row.priority
                        )}`}
                      >
                        {row.priority || 'Medium'} Priority
                      </span>
                    </div>
                    <h4 className="mt-1 text-sm font-bold text-slate-900">
                      {row.seva_title || 'Untitled Seva'}
                    </h4>
                  </div>
                  <span
                    className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${statusBadgeClass(
                      status
                    )}`}
                  >
                    {status}
                  </span>
                </div>

                {overdue && (
                  <div className="mt-3 flex items-start gap-2 rounded-xl bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-700 ring-1 ring-orange-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    This seva is overdue. Please complete it at the earliest.
                  </div>
                )}

                {row.description && (
                  <p className="mt-3 whitespace-pre-line text-xs leading-relaxed text-slate-600">
                    {row.description}
                  </p>
                )}

                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
                  <Field label="Assigned Date" value={formatDate(row.assigned_at)} />
                  <Field label="Due Date" value={formatDate(row.due_date)} />
                  <Field label="Assigned By" value={row.assigned_by_name || '—'} />
                  {row.start_date && (
                    <Field label="Start Date" value={formatDate(row.start_date)} />
                  )}
                  {row.accepted_at && (
                    <Field label="Accepted" value={formatDateTime(row.accepted_at)} />
                  )}
                  {row.started_at && (
                    <Field label="Started" value={formatDateTime(row.started_at)} />
                  )}
                </div>

                {row.instructions && (
                  <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3.5 py-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                      Instructions
                    </p>
                    <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-700">
                      {row.instructions}
                    </p>
                  </div>
                )}

                {row.status === 'Completed' && (
                  <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/60 px-3.5 py-3">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Completed
                    </div>
                    {row.completed_at && (
                      <p className="mt-1 text-xs text-slate-700">
                        {formatDateTime(row.completed_at)}
                        {row.completed_by ? ` · by ${row.completed_by}` : ''}
                      </p>
                    )}
                    {row.completion_note && (
                      <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">
                        {row.completion_note}
                      </p>
                    )}
                  </div>
                )}

                {row.status === 'Rejected' && (
                  <div className="mt-4 rounded-xl border border-rose-100 bg-rose-50/60 px-3.5 py-3 text-xs text-rose-700">
                    <div className="flex items-center gap-1.5 font-bold">
                      <XCircle className="h-3.5 w-3.5" />
                      Rejected
                    </div>
                    {row.completion_note && (
                      <p className="mt-1 whitespace-pre-line leading-relaxed text-rose-700/80">
                        {row.completion_note}
                      </p>
                    )}
                  </div>
                )}

                {row.status === 'Cancelled' && (
                  <div className="mt-4 rounded-xl border border-rose-100 bg-rose-50/60 px-3.5 py-3 text-xs font-semibold text-rose-700">
                    <div className="flex items-center gap-1.5">
                      <XCircle className="h-3.5 w-3.5" />
                      Cancelled by the admin team
                    </div>
                    {row.completion_note && (
                      <p className="mt-1 whitespace-pre-line font-normal leading-relaxed text-rose-700/80">
                        {row.completion_note}
                      </p>
                    )}
                  </div>
                )}

                {/* Actions */}
                {(isAssigned || isAccepted || isInProgress) && (
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
                    {isAssigned && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleAccept(row)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
                        >
                          {busy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          Accept Seva
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setRejectTarget(row);
                            setRejectReason('');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      </>
                    )}
                    {isAccepted && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStart(row)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-amber-700 disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        Start Seva
                      </button>
                    )}
                    {isInProgress && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setCompleteTarget(row);
                          setCompletionNote('');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        Mark as Completed
                      </button>
                    )}
                    {overdue && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-600">
                        <Clock className="h-3.5 w-3.5" />
                        Past due date
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Completion note modal */}
      {completeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onClick={() => !busyId && setCompleteTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Complete Seva</h3>
                <p className="mt-1 text-xs text-slate-500">
                  {completeTarget.seva_title || 'Untitled Seva'} — add an optional note
                  about how the seva was completed.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => setCompleteTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              rows={4}
              value={completionNote}
              onChange={(e) => setCompletionNote(e.target.value)}
              placeholder="Completion note (optional)..."
              className="mt-4 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => setCompleteTarget(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={handleComplete}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busyId ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                {busyId ? 'Saving...' : 'Continue'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject reason modal */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onClick={() => !busyId && setRejectTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Reject Seva</h3>
                <p className="mt-1 text-xs text-slate-500">
                  {rejectTarget.seva_title || 'Untitled Seva'} — please tell us why you
                  cannot take up this seva.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => setRejectTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              rows={4}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Reason for rejection *"
              className="mt-4 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => setRejectTarget(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={handleReject}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busyId ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" />
                )}
                {busyId ? 'Saving...' : 'Continue'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
