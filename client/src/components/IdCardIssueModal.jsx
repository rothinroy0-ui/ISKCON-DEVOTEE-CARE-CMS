import React, { useEffect, useState } from 'react';
import { IdCard, X, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';

function todayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toDateInputValue(raw) {
  if (!raw) return todayIsoDate();
  const s = String(raw).trim();
  const isoMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return todayIsoDate();
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function IdCardIssueModal({
  isOpen,
  onClose,
  onSave,
  targetDevotee = null,
  bulkCount = 0,
  missingFields = [],
}) {
  const [issued, setIssued] = useState(true);
  const [issuedAt, setIssuedAt] = useState(todayIsoDate);
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (targetDevotee) {
      // Default to marking as Issued when opening from a Pending row so a
      // single click + Save marks it issued immediately.
      const currentlyIssued = Boolean(targetDevotee.id_card_issued);
      setIssued(true);
      setIssuedAt(
        currentlyIssued && targetDevotee.id_card_issued_at
          ? toDateInputValue(targetDevotee.id_card_issued_at)
          : todayIsoDate()
      );
      setRemarks(targetDevotee.id_card_remarks || '');
    } else {
      setIssued(true);
      setIssuedAt(todayIsoDate());
      setRemarks('');
    }
  }, [isOpen, targetDevotee]);

  if (!isOpen) return null;

  const isBulk = bulkCount > 0 && !targetDevotee;
  const title = isBulk
    ? `Update ID Card Status (${bulkCount} selected)`
    : `ID Card Issue — ${targetDevotee?.full_name || 'Devotee'}`;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        issued,
        issued_at: issued ? issuedAt : null,
        remarks: remarks.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
        <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-cyan-50 to-teal-50 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-cyan-600 p-2 text-white shadow-xs">
              <IdCard className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">{title}</h3>
              {targetDevotee?.devotee_id && (
                <p className="font-mono text-[11px] text-cyan-800">
                  {targetDevotee.devotee_id}
                  {targetDevotee.initiated_name ? ` · ${targetDevotee.initiated_name}` : ''}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {!isBulk && missingFields.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <span className="font-semibold">Missing ID card info: </span>
                {missingFields.join(', ')}. You can still update the issue status if needed.
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              ID Card Status
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIssued(true)}
                className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold ring-1 transition ${
                  issued
                    ? 'bg-emerald-600 text-white ring-emerald-600 shadow-xs'
                    : 'bg-slate-50 text-slate-600 ring-slate-200 hover:bg-emerald-50 hover:text-emerald-700'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                Issued
              </button>
              <button
                type="button"
                onClick={() => setIssued(false)}
                className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold ring-1 transition ${
                  !issued
                    ? 'bg-amber-500 text-white ring-amber-500 shadow-xs'
                    : 'bg-slate-50 text-slate-600 ring-slate-200 hover:bg-amber-50 hover:text-amber-700'
                }`}
              >
                <Clock className="h-4 w-4" />
                Pending
              </button>
            </div>
          </div>

          {issued && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Issue Date
              </label>
              <input
                type="date"
                value={issuedAt}
                onChange={(e) => setIssuedAt(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Remarks <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <textarea
              rows={2}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder={
                issued
                  ? 'e.g., Handed over at temple / Sent with parcel / Re-issued'
                  : 'e.g., Photo pending / Awaiting printing'
              }
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:from-cyan-700 hover:to-teal-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : issued ? 'Save as Issued' : 'Save as Pending'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
