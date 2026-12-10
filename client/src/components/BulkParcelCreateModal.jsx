import React, { useEffect, useMemo, useState } from 'react';
import {
  Package,
  X,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Truck,
  Bike,
  Info,
} from 'lucide-react';
import { apiRequest } from '../api';

const CATEGORIES = [
  { value: 'Birthday Parcel', label: 'Birthday Parcel' },
  { value: 'Anniversary Parcel', label: 'Anniversary Parcel' },
];

const METHODS = [
  {
    value: 'self_delivery',
    label: 'Durgapur Care (Home Delivery)',
    hint: 'Local Durgapur workflow — stays out of Prasadam Dispatch/Prapti Seva.',
    icon: Bike,
  },
  {
    value: 'delhivery',
    label: 'Courier Care (Courier)',
    hint: 'Enters Prasadam Prasthana Seva once marked Dispatched.',
    icon: Truck,
  },
  {
    value: 'auto',
    label: 'Auto — 8 km rule',
    hint: 'Within 8 km → Durgapur Care, otherwise Courier (Prasadam Prasthana on Dispatch).',
    icon: Info,
  },
];

export default function BulkParcelCreateModal({
  open,
  onClose,
  devotees = [],
  defaultOccasion = '',
  sourceLabel = 'Celebration',
  onCompleted,
}) {
  const defaultCategory = String(sourceLabel || '')
    .toLowerCase()
    .includes('anniversary')
    ? 'Anniversary Parcel'
    : CATEGORIES[0].value;
  const [category, setCategory] = useState(defaultCategory);
  const [method, setMethod] = useState('self_delivery');
  const [occasion, setOccasion] = useState(defaultOccasion);
  const [deliveryDate, setDeliveryDate] = useState('');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!open) return;
    setCategory(defaultCategory);
    setMethod('self_delivery');
    setOccasion(defaultOccasion);
    setDeliveryDate('');
    setRemarks('');
    setBusy(false);
    setError('');
    setResult(null);
  }, [open, defaultOccasion, defaultCategory]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  const count = devotees.length;
  const preview = useMemo(() => devotees.slice(0, 4), [devotees]);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy || count === 0) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest('/api/parcels/bulk-create', {
        method: 'POST',
        body: JSON.stringify({
          devotee_ids: devotees.map((d) => d.id),
          parcel_category: category,
          delivery_method: method,
          occasion: occasion.trim(),
          delivery_date: deliveryDate || null,
          remarks: remarks.trim(),
        }),
      });
      setResult(res);
      window.dispatchEvent(new Event('cms:parcel-updated'));
      onCompleted?.(res);
    } catch (err) {
      setError(err.message || 'Bulk parcel creation failed');
    } finally {
      setBusy(false);
    }
  };

  const closeIfIdle = () => {
    if (!busy) onClose?.();
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeIfIdle();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Bulk create parcels"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl ring-1 ring-slate-200 sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Package className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Bulk Create Parcels
              </h3>
              <p className="text-xs text-slate-500">
                {count} {sourceLabel.toLowerCase()} devotee{count === 1 ? '' : 's'} selected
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

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {result ? (
            <ResultPanel result={result} onDone={onClose} />
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Selected devotees
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {preview.map((d) => (
                    <span
                      key={d.id}
                      className="max-w-full truncate rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200"
                    >
                      {d.full_name}
                    </span>
                  ))}
                  {count > preview.length && (
                    <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                      +{count - preview.length} more
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Parcel Category
                  </span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Occasion
                  </span>
                  <input
                    type="text"
                    value={occasion}
                    onChange={(e) => setOccasion(e.target.value)}
                    maxLength={80}
                    placeholder="e.g. Birthday 2026"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </label>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Delivery Method
                </span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {METHODS.map((m) => {
                    const Icon = m.icon;
                    const active = method === m.value;
                    return (
                      <button
                        key={m.value}
                        type="button"
                        onClick={() => setMethod(m.value)}
                        className={`rounded-xl border px-3 py-2.5 text-left transition ${
                          active
                            ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-300'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                          <Icon
                            className={`h-3.5 w-3.5 ${
                              active ? 'text-indigo-600' : 'text-slate-400'
                            }`}
                          />
                          {m.label}
                        </span>
                        <span className="mt-1 block text-[10px] leading-snug text-slate-500">
                          {m.hint}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Planned Delivery Date{' '}
                    <span className="font-normal text-slate-400">(optional)</span>
                  </span>
                  <input
                    type="date"
                    value={deliveryDate}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Remarks <span className="font-normal text-slate-400">(optional)</span>
                  </span>
                  <input
                    type="text"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    maxLength={200}
                    placeholder="e.g. Birthday gift batch"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Every parcel starts at <b>Registered</b> — nothing is dispatched
                  automatically, and Courier parcels enter Prasadam Prasthana Seva
                  once marked Dispatched. Devotees who already have an active parcel
                  for this year and category are skipped.
                </span>
              </div>

              {error && (
                <div className="rounded-xl bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
                  {error}
                </div>
              )}

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={closeIfIdle}
                  disabled={busy}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || count === 0}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                >
                  {busy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Creating…
                    </>
                  ) : (
                    <>
                      <Package className="h-4 w-4" />
                      Create {count} Parcel{count === 1 ? '' : 's'}
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

function ResultPanel({ result, onDone }) {
  const created = result?.created || [];
  const skipped = result?.skipped || [];
  const failed = result?.failed || [];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-200">
        <div className="flex items-center gap-2 text-emerald-800">
          <CheckCircle2 className="h-5 w-5" />
          <p className="text-sm font-bold">
            {created.length} parcel{created.length === 1 ? '' : 's'} created
          </p>
        </div>
        <p className="mt-1 text-xs text-emerald-700">
          {result?.parcel_category}
          {result?.occasion ? ` · ${result.occasion}` : ''} · {result?.year}
        </p>
      </div>

      {skipped.length > 0 && (
        <div className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
          <div className="flex items-center gap-2 text-amber-800">
            <AlertTriangle className="h-4 w-4" />
            <p className="text-xs font-bold">
              {skipped.length} skipped (already have an active parcel)
            </p>
          </div>
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-[11px] text-amber-800">
            {skipped.map((row) => (
              <li key={`s-${row.devotee_id}`} className="flex justify-between gap-2">
                <span className="truncate font-semibold">{row.name || `#${row.devotee_id}`}</span>
                <span className="shrink-0 text-amber-700">{row.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {failed.length > 0 && (
        <div className="rounded-2xl bg-rose-50 p-4 ring-1 ring-rose-200">
          <div className="flex items-center gap-2 text-rose-800">
            <AlertTriangle className="h-4 w-4" />
            <p className="text-xs font-bold">{failed.length} failed</p>
          </div>
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-[11px] text-rose-700">
            {failed.map((row) => (
              <li key={`f-${row.devotee_id}`}>
                <span className="font-semibold">{row.name || `#${row.devotee_id}`}</span> — {row.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={onDone}
          className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
        >
          Done
        </button>
      </div>
    </div>
  );
}
