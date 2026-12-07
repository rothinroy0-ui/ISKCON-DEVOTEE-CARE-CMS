import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchiveX,
  AlertTriangle,
  CheckCircle2,
  Heart,
  Link2,
  Loader2,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import { REMOVAL_REASONS, getRemovalReason } from '../utils/removalReasons';

const CATEGORY_META = {
  birthday: {
    label: 'Birthday',
    className: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  },
  anniversary: {
    label: 'Anniversary',
    className: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
  parcel: {
    label: 'Parcel',
    className: 'bg-amber-50 text-amber-700 ring-amber-200',
  },
};

function pad(value) {
  return String(value).padStart(2, '0');
}

function toDateInput(value) {
  if (!value) return '';
  const text = String(value).trim();
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) return `${match[1]}-${pad(match[2])}-${pad(match[3])}`;

  match = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (match) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    if (day <= 12 && month <= 12) {
      // The app stores day-first dates (24/09/1990), so prefer DD/MM/YYYY.
      return `${match[3]}-${pad(match[2])}-${pad(match[1])}`;
    }
    if (month <= 12) return `${match[3]}-${pad(month)}-${pad(day)}`;
  }

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
  }
  return '';
}

function memberName(member) {
  const initiated = String(member?.initiated_name || member?.spiritual_name || '').trim();
  const legal = String(member?.full_name || '').trim();
  if (initiated && legal) return `${initiated} (${legal})`;
  return initiated || legal || 'Member';
}

export default function RemoveMemberModal({
  open,
  member,
  category = 'anniversary',
  onClose,
  onCompleted,
}) {
  const [reasonCode, setReasonCode] = useState('');
  const [customReason, setCustomReason] = useState('');
  const [notes, setNotes] = useState('');
  const [targetQuery, setTargetQuery] = useState('');
  const [targetResults, setTargetResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState(null);
  const [anniversaryDate, setAnniversaryDate] = useState('');
  const [confirmedLink, setConfirmedLink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const searchRequestRef = useRef(0);

  const categoryMeta = CATEGORY_META[category] || CATEGORY_META.anniversary;
  const selectedReason = getRemovalReason(reasonCode);
  const needsTarget =
    reasonCode === 'married_consolidation' ||
    reasonCode === 'duplicate' ||
    reasonCode === 'info_updated';
  const targetRequired = reasonCode === 'married_consolidation' || reasonCode === 'duplicate';

  useEffect(() => {
    if (!open) return;
    setReasonCode('');
    setCustomReason('');
    setNotes('');
    setTargetQuery('');
    setTargetResults([]);
    setSearching(false);
    setSelectedTarget(null);
    setAnniversaryDate(toDateInput(member?.anniversary_date));
    setConfirmedLink(false);
    setBusy(false);
    setError('');
  }, [open, member?.id, member?.anniversary_date]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event) => {
      if (event.key === 'Escape' && !busy) onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  useEffect(() => {
    if (!open || !needsTarget) return;
    const query = targetQuery.trim();
    if (query.length < 2) {
      setTargetResults([]);
      setSearching(false);
      return;
    }

    const requestId = searchRequestRef.current + 1;
    searchRequestRef.current = requestId;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest(
          `/api/devotees?search=${encodeURIComponent(query)}&limit=10&sort=devotee_id`,
          { cache: false }
        );
        if (searchRequestRef.current !== requestId) return;
        const rows = (res.devotees || []).filter(
          (row) =>
            Number(row.id) !== Number(member?.id) &&
            !(row.removed_categories || []).includes(category)
        );
        setTargetResults(rows);
      } catch {
        if (searchRequestRef.current === requestId) setTargetResults([]);
      } finally {
        if (searchRequestRef.current === requestId) setSearching(false);
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [open, needsTarget, targetQuery, member?.id, category]);

  const canSubmit = useMemo(() => {
    if (!reasonCode) return false;
    if (reasonCode === 'other' && !customReason.trim()) return false;
    if (targetRequired && !selectedTarget) return false;
    if (reasonCode === 'married_consolidation' && !anniversaryDate) return false;
    if (reasonCode === 'married_consolidation' && !confirmedLink) return false;
    return true;
  }, [reasonCode, customReason, targetRequired, selectedTarget, anniversaryDate, confirmedLink]);

  if (!open || !member) return null;

  const handleReasonChange = (value) => {
    setReasonCode(value);
    setError('');
    if (value !== 'married_consolidation' && value !== 'duplicate' && value !== 'info_updated') {
      setSelectedTarget(null);
      setTargetQuery('');
      setTargetResults([]);
    }
    if (value !== 'married_consolidation') {
      setConfirmedLink(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (!reasonCode) {
      setError('Please select a reason for removal.');
      return;
    }
    if (reasonCode === 'other' && !customReason.trim()) {
      setError('Please describe the custom removal reason.');
      return;
    }
    if (targetRequired && !selectedTarget) {
      setError(
        reasonCode === 'married_consolidation'
          ? 'Please select the primary member to merge this anniversary with.'
          : 'Please select the existing member this duplicate should merge into.'
      );
      return;
    }
    if (reasonCode === 'married_consolidation' && !anniversaryDate) {
      setError('Please provide the couple’s wedding anniversary date.');
      return;
    }
    if (reasonCode === 'married_consolidation' && !confirmedLink) {
      setError('Please confirm that both members are being linked as a married couple.');
      return;
    }

    setBusy(true);
    try {
      const res = await apiRequest(`/api/devotees/${member.id}/remove-from-tab`, {
        method: 'POST',
        body: JSON.stringify({
          category,
          reason_code: reasonCode,
          reason:
            reasonCode === 'other' ? customReason.trim() : selectedReason?.label || reasonCode,
          notes: notes.trim(),
          merged_devotee_id: needsTarget && selectedTarget ? selectedTarget.id : undefined,
          anniversary_date:
            reasonCode === 'married_consolidation' ? anniversaryDate : undefined,
        }),
      });
      window.dispatchEvent(new Event('cms:parcel-updated'));
      onCompleted?.(res);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Failed to remove member');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[115] flex items-end justify-center bg-slate-900/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Remove member"
    >
      <div className="flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl ring-1 ring-slate-200 sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <ArchiveX className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900">Remove Member</h3>
              <p className="text-xs text-slate-500">
                The profile stays in the main Devotees database. Only this list entry is moved.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !busy && onClose?.()}
            disabled={busy}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
            {member.photo_url ? (
              <img
                src={member.photo_url}
                alt={member.full_name || 'Member'}
                className="h-11 w-11 shrink-0 rounded-full object-cover ring-1 ring-slate-200"
              />
            ) : (
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-100 text-xs font-bold text-rose-700 ring-1 ring-rose-200">
                {(member.full_name || 'M').slice(0, 2).toUpperCase()}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-slate-900">{memberName(member)}</p>
              <p className="font-mono text-[11px] text-slate-500">
                {member.devotee_id || `#${member.id}`}
              </p>
            </div>
            <span
              className={`inline-flex shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${categoryMeta.className}`}
            >
              {categoryMeta.label}
            </span>
          </div>

          <div className="mt-4 space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                Reason for Removal <span className="text-rose-500">*</span>
              </span>
              <select
                value={reasonCode}
                onChange={(event) => handleReasonChange(event.target.value)}
                disabled={busy}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-rose-500 focus:outline-none disabled:bg-slate-50"
              >
                <option value="">Select a reason…</option>
                {REMOVAL_REASONS.map((reason) => (
                  <option
                    key={reason.value}
                    value={reason.value}
                    disabled={reason.anniversaryOnly && category !== 'anniversary'}
                  >
                    {reason.label}
                    {reason.anniversaryOnly && category !== 'anniversary'
                      ? ' (Anniversary only)'
                      : ''}
                  </option>
                ))}
              </select>
              {selectedReason && (
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                  {selectedReason.description}
                </p>
              )}
            </label>

            {reasonCode === 'other' && (
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Custom Reason <span className="text-rose-500">*</span>
                </span>
                <input
                  type="text"
                  value={customReason}
                  onChange={(event) => setCustomReason(event.target.value)}
                  maxLength={200}
                  placeholder="Describe why this member is being removed"
                  disabled={busy}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                />
              </label>
            )}

            {needsTarget && (
              <div className="space-y-2">
                <div className="flex items-end justify-between gap-2">
                  <span className="block text-xs font-semibold text-slate-700">
                    {reasonCode === 'married_consolidation'
                      ? 'Primary Anniversary Recipient (Member A)'
                      : reasonCode === 'duplicate'
                      ? 'Existing Correct Member'
                      : 'Link to Updated Profile (optional)'}{' '}
                    {targetRequired && <span className="text-rose-500">*</span>}
                  </span>
                </div>

                {selectedTarget ? (
                  <div className="flex items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
                    {selectedTarget.photo_url ? (
                      <img
                        src={selectedTarget.photo_url}
                        alt={selectedTarget.full_name}
                        className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-indigo-200"
                      />
                    ) : (
                      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                        {(selectedTarget.full_name || 'M').slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {selectedTarget.full_name}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {selectedTarget.devotee_id || `#${selectedTarget.id}`}
                        {selectedTarget.anniversary_date
                          ? ` · Anniversary: ${selectedTarget.anniversary_date}`
                          : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedTarget(null)}
                      disabled={busy}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-rose-600"
                      aria-label="Change selected member"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      value={targetQuery}
                      onChange={(event) => setTargetQuery(event.target.value)}
                      placeholder="Search by name, devotee ID, phone or city…"
                      disabled={busy}
                      className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                )}

                {!selectedTarget && targetQuery.trim().length >= 2 && (
                  <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200">
                    {searching ? (
                      <div className="flex items-center gap-2 px-3 py-3 text-xs text-slate-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Searching…
                      </div>
                    ) : targetResults.length === 0 ? (
                      <div className="px-3 py-3 text-xs text-slate-500">
                        No matching member found.
                      </div>
                    ) : (
                      targetResults.map((row) => (
                        <button
                          key={row.id}
                          type="button"
                          onClick={() => {
                            setSelectedTarget(row);
                            setTargetQuery('');
                            setTargetResults([]);
                            if (reasonCode === 'married_consolidation') {
                              setAnniversaryDate((current) => current || toDateInput(row.anniversary_date));
                            }
                          }}
                          className="flex w-full items-center gap-3 border-b border-slate-100 px-3 py-2.5 text-left transition last:border-b-0 hover:bg-slate-50"
                        >
                          {row.photo_url ? (
                            <img
                              src={row.photo_url}
                              alt={row.full_name}
                              className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-slate-200"
                            />
                          ) : (
                            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-500">
                              {(row.full_name || 'M').slice(0, 2).toUpperCase()}
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {row.full_name}
                            </p>
                            <p className="truncate font-mono text-[10px] text-slate-500">
                              {row.devotee_id || `#${row.id}`}
                              {row.spouses_name ? ` · Spouse: ${row.spouses_name}` : ''}
                              {row.anniversary_date ? ` · ${row.anniversary_date}` : ''}
                            </p>
                          </div>
                          <UserRound className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                        </button>
                      ))
                    )}
                  </div>
                )}

                {reasonCode === 'married_consolidation' && (
                  <>
                    <label className="block">
                      <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Wedding Anniversary Date <span className="text-rose-500">*</span>
                      </span>
                      <input
                        type="date"
                        value={anniversaryDate}
                        onChange={(event) => setAnniversaryDate(event.target.value)}
                        disabled={busy}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                      />
                    </label>

                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-rose-50 p-3 ring-1 ring-rose-200">
                      <input
                        type="checkbox"
                        checked={confirmedLink}
                        onChange={(event) => setConfirmedLink(event.target.checked)}
                        disabled={busy}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                      />
                      <span className="text-[11px] leading-relaxed text-rose-800">
                        I confirm that <b>{member.full_name}</b> and{' '}
                        <b>{selectedTarget?.full_name || 'the selected member'}</b> are married and
                        should share one anniversary record. The selected member stays the primary
                        parcel recipient.
                      </span>
                    </label>
                  </>
                )}

                {reasonCode === 'duplicate' && (
                  <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    Only empty fields on the selected member will be filled. Existing data is never
                    overwritten, and still-pending parcels are consolidated to avoid duplicates.
                  </p>
                )}
              </div>
            )}

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                Additional Notes <span className="font-normal text-slate-400">(optional)</span>
              </span>
              <textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="Anything the care team should know about this removal…"
                disabled={busy}
                className="w-full resize-none rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
              />
            </label>

            {reasonCode === 'married_consolidation' && (
              <div className="flex items-start gap-2 rounded-xl bg-indigo-50 px-3 py-2.5 text-[11px] font-medium text-indigo-800 ring-1 ring-indigo-200">
                <Heart className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Both profiles stay in the main database. The spouse is linked to the primary
                  member, pending duplicate anniversary parcels are consolidated, and only one
                  shared anniversary parcel will be scheduled.
                </span>
              </div>
            )}

            {reasonCode && reasonCode !== 'married_consolidation' && !needsTarget && (
              <div className="flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
                <Link2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  The devotee profile, parcel delivery history, and other category records are
                  kept. Only the {categoryMeta.label.toLowerCase()} list entry is archived.
                </span>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => !busy && onClose?.()}
              disabled={busy}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !canSubmit}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Confirm Removal
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
