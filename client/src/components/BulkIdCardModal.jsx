import React, { useEffect, useMemo, useState } from 'react';
import {
  Layers,
  X,
  CheckCircle2,
  Clock,
  MinusCircle,
  AlertCircle,
} from 'lucide-react';

function todayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const REMARK_PRESETS = [
  'Handed over at temple',
  'Sent via parcel',
  'Printed & ready',
  'Re-issue requested',
];

export default function BulkIdCardModal({
  isOpen,
  onClose,
  onApply,
  selectedRows = [],
  filteredRows = [],
  isRowReady,
}) {
  const [scope, setScope] = useState('selected'); // 'selected' | 'filtered' | 'pending' | 'ready_pending'
  const [statusAction, setStatusAction] = useState('issued'); // 'keep' | 'issued' | 'pending'
  const [issueDate, setIssueDate] = useState(todayIsoDate);
  const [remarksMode, setRemarksMode] = useState('keep'); // 'keep' | 'set' | 'clear'
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const pendingRows = useMemo(
    () => filteredRows.filter((d) => !d.id_card_issued),
    [filteredRows]
  );

  const readyPendingRows = useMemo(
    () =>
      filteredRows.filter(
        (d) => !d.id_card_issued && (isRowReady ? isRowReady(d) : true)
      ),
    [filteredRows, isRowReady]
  );

  useEffect(() => {
    if (!isOpen) return;
    setScope(selectedRows.length > 0 ? 'selected' : 'pending');
    setStatusAction('issued');
    setIssueDate(todayIsoDate());
    setRemarksMode('keep');
    setRemarks('');
    setSaving(false);
    setError('');
  }, [isOpen, selectedRows.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !saving) onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, saving, onClose]);

  const targetRows = useMemo(() => {
    if (scope === 'selected') return selectedRows;
    if (scope === 'filtered') return filteredRows;
    if (scope === 'ready_pending') return readyPendingRows;
    return pendingRows;
  }, [scope, selectedRows, filteredRows, pendingRows, readyPendingRows]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setError('');

    if (targetRows.length === 0) {
      setError('No devotees match the selected target group.');
      return;
    }

    const payload = {
      ids: targetRows.map((d) => d.id),
      remarks_mode: remarksMode,
    };

    if (statusAction === 'issued') {
      payload.issued = true;
      if (issueDate) payload.issued_at = issueDate;
    } else if (statusAction === 'pending') {
      payload.issued = false;
    } else if (issueDate) {
      payload.issued_at = issueDate;
    }

    if (remarksMode === 'set') {
      if (!remarks.trim()) {
        setError('Please enter remarks or choose Keep / Clear.');
        return;
      }
      payload.remarks = remarks.trim();
    } else if (remarksMode === 'clear') {
      payload.clear_remarks = true;
    }

    const hasAnyChange =
      statusAction !== 'keep' ||
      Boolean(payload.issued_at) ||
      remarksMode !== 'keep';

    if (!hasAnyChange) {
      setError('Choose at least one field to update (Status, Issue Date, or Remarks).');
      return;
    }

    setSaving(true);
    try {
      await onApply(payload, targetRows.length);
      onClose();
    } catch (err) {
      setError(err.message || 'Bulk change failed');
    } finally {
      setSaving(false);
    }
  };

  const scopeOptions = [
    {
      key: 'selected',
      label: `Selected (${selectedRows.length})`,
      disabled: selectedRows.length === 0,
    },
    {
      key: 'pending',
      label: `All Pending (${pendingRows.length})`,
      disabled: pendingRows.length === 0,
    },
    {
      key: 'ready_pending',
      label: `Ready & Pending (${readyPendingRows.length})`,
      disabled: readyPendingRows.length === 0,
    },
    {
      key: 'filtered',
      label: `All Filtered (${filteredRows.length})`,
      disabled: filteredRows.length === 0,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-xs sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Bulk change ID card status"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white shadow-2xl ring-1 ring-slate-200 sm:rounded-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-cyan-50 to-teal-50 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-cyan-600 p-2 text-white shadow-xs">
              <Layers className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Bulk Change — ID Card Issue
              </h3>
              <p className="text-[11px] text-cyan-800">
                Update status, issue date, or remarks for multiple devotees at once
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !saving && onClose?.()}
            disabled={saving}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Target Scope */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Apply To
            </label>
            <div className="grid grid-cols-2 gap-2">
              {scopeOptions.map((opt) => {
                const active = scope === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => setScope(opt.key)}
                    className={`rounded-xl px-3 py-2 text-left text-xs font-bold ring-1 transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      active
                        ? 'bg-cyan-600 text-white ring-cyan-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 ring-slate-200 hover:bg-cyan-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {targetRows.length > 0 && (
              <p className="mt-1.5 text-[11px] text-slate-500">
                Targeting{' '}
                <span className="font-bold text-slate-800">{targetRows.length}</span>{' '}
                devotee(s):{' '}
                {targetRows
                  .slice(0, 3)
                  .map((d) => `${d.devotee_id || `#${d.id}`} (${d.full_name})`)
                  .join(', ')}
                {targetRows.length > 3 ? ` +${targetRows.length - 3} more` : ''}
              </p>
            )}
          </div>

          {/* ID Card Status */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              ID Card Status
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setStatusAction('keep')}
                className={`flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-xs font-bold ring-1 transition ${
                  statusAction === 'keep'
                    ? 'bg-slate-800 text-white ring-slate-800 shadow-xs'
                    : 'bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                <MinusCircle className="h-3.5 w-3.5" />
                No Change
              </button>
              <button
                type="button"
                onClick={() => {
                  setStatusAction('issued');
                  if (!issueDate) setIssueDate(todayIsoDate());
                }}
                className={`flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-xs font-bold ring-1 transition ${
                  statusAction === 'issued'
                    ? 'bg-emerald-600 text-white ring-emerald-600 shadow-xs'
                    : 'bg-slate-50 text-slate-600 ring-slate-200 hover:bg-emerald-50 hover:text-emerald-700'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Issued
              </button>
              <button
                type="button"
                onClick={() => {
                  setStatusAction('pending');
                  setIssueDate('');
                }}
                className={`flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-xs font-bold ring-1 transition ${
                  statusAction === 'pending'
                    ? 'bg-amber-500 text-white ring-amber-500 shadow-xs'
                    : 'bg-slate-50 text-slate-600 ring-slate-200 hover:bg-amber-50 hover:text-amber-700'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                Pending
              </button>
            </div>
          </div>

          {/* Issue Date */}
          {statusAction !== 'pending' && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Issue Date{' '}
                <span className="font-normal text-slate-400">
                  {statusAction === 'keep'
                    ? '(optional — updates date for Issued cards only)'
                    : '(defaults to today if blank)'}
                </span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-cyan-500 focus:outline-none"
                />
                {issueDate && (
                  <button
                    type="button"
                    onClick={() => setIssueDate('')}
                    className="rounded-xl border border-slate-200 px-2.5 py-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Clear Date
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Remarks */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Remarks
            </label>
            <div className="mb-2 grid grid-cols-3 gap-2">
              {[
                { key: 'keep', label: 'Keep Existing' },
                { key: 'set', label: 'Set Remarks' },
                { key: 'clear', label: 'Clear Remarks' },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setRemarksMode(opt.key)}
                  className={`rounded-xl px-2.5 py-1.5 text-xs font-bold ring-1 transition ${
                    remarksMode === opt.key
                      ? 'bg-cyan-600 text-white ring-cyan-600'
                      : 'bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {remarksMode === 'set' && (
              <div className="space-y-2">
                <textarea
                  rows={2}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Enter remarks to apply to all targeted devotees..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-cyan-500 focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {REMARK_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRemarks(preset)}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-cyan-300 hover:bg-cyan-50 hover:text-cyan-800"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => !saving && onClose?.()}
              disabled={saving}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || targetRows.length === 0}
              className="rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:from-cyan-700 hover:to-teal-700 disabled:opacity-50"
            >
              {saving ? 'Applying...' : `Apply to ${targetRows.length} Devotee(s)`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
