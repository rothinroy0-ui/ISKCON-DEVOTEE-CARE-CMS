import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, X, Loader2 } from 'lucide-react';
import { apiRequest } from '../api';
import {
  DELHIVERY_STATUSES,
  SELF_DELIVERY_STATUSES,
} from './ParcelDetailModal';

const CATEGORIES = ['Birthday Parcel', 'Anniversary Parcel'];
const STATUSES = Array.from(
  new Set([...DELHIVERY_STATUSES, ...SELF_DELIVERY_STATUSES])
);

export default function BulkEditParcelsModal({
  open,
  onClose,
  parcels = [],
  volunteers = [],
  onCompleted,
}) {
  const [category, setCategory] = useState('');
  const [method, setMethod] = useState('');
  const [volunteer, setVolunteer] = useState('');
  const [status, setStatus] = useState('');
  const [date, setDate] = useState('');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setCategory('');
    setMethod('');
    setVolunteer('');
    setStatus('');
    setDate('');
    setRemarks('');
    setBusy(false);
    setError('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  const count = parcels.length;
  const preview = useMemo(() => parcels.slice(0, 4), [parcels]);

  if (!open) return null;

  const closeIfIdle = () => {
    if (!busy) onClose?.();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy || count === 0) return;

    const payload = { ids: parcels.map((p) => p.id) };
    if (category) payload.parcel_category = category;
    if (method) payload.delivery_method = method;
    if (volunteer) payload.assigned_volunteer_id = volunteer;
    if (status) payload.workflow_status = status;
    if (date) payload.delivery_date = date;
    if (remarks.trim()) payload.remarks = remarks.trim();

    if (Object.keys(payload).length === 1) {
      setError('Choose at least one field to update.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const res = await apiRequest('/api/parcels/bulk-assign', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onCompleted?.(res);
    } catch (err) {
      setError(err.message || 'Bulk edit failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeIfIdle();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Bulk edit parcels"
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl ring-1 ring-slate-200 sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Pencil className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Bulk Edit Parcels
              </h3>
              <p className="text-xs text-slate-500">
                {count} parcel{count === 1 ? '' : 's'} selected
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeIfIdle}
            disabled={busy}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Editing
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {preview.map((p) => (
                  <span
                    key={p.id}
                    className="max-w-full truncate rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200"
                  >
                    {p.full_name}
                  </span>
                ))}
                {count > preview.length && (
                  <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                    +{count - preview.length} more
                  </span>
                )}
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                Blank fields are kept unchanged.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Category
                </span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">Keep existing</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Method
                </span>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">Keep existing</option>
                  <option value="delhivery">Delhivery Courier</option>
                  <option value="self_delivery">Self Delivery (Temple)</option>
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Volunteer
                </span>
                <select
                  value={volunteer}
                  onChange={(e) => setVolunteer(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">Keep existing</option>
                  {volunteers.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Status
                </span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">Keep existing</option>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Delivery Date
                </span>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Remarks
              </span>
              <textarea
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                rows={3}
                placeholder="Optional note for all selected parcels"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </label>

            {error && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {error}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
            <button
              type="button"
              onClick={closeIfIdle}
              disabled={busy}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || count === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {busy ? 'Applying...' : 'Apply Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
