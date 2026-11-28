import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Search,
  Package,
  Truck,
  Bike,
  AlertTriangle,
  Sparkles,
  MapPin,
  Loader2,
} from 'lucide-react';
import { apiRequest } from '../api';

const PARCEL_CATEGORIES = [
  'Regular Devotee Parcel',
  'Special Mahaprasad Gift Box',
];

export default function ParcelRegistrationModal({
  isOpen,
  onClose,
  onRegistered,
  volunteers = [],
}) {
  const [devotees, setDevotees] = useState([]);
  const [loadingDevotees, setLoadingDevotees] = useState(false);
  const [devoteeQuery, setDevoteeQuery] = useState('');
  const [selectedDevotee, setSelectedDevotee] = useState(null);

  const [parcelCategory, setParcelCategory] = useState(PARCEL_CATEGORIES[0]);
  const [occasion, setOccasion] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState('self_delivery');
  const [manualOverride, setManualOverride] = useState(false);

  const [checkingDup, setCheckingDup] = useState(false);
  const [dupInfo, setDupInfo] = useState(null);

  // Method-specific optional fields
  const [awbNumber, setAwbNumber] = useState('');
  const [courierPartner, setCourierPartner] = useState('Delhivery');
  const [trackingUrl, setTrackingUrl] = useState('');
  const [dispatchDate, setDispatchDate] = useState('');
  const [volunteerId, setVolunteerId] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [remarks, setRemarks] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setSelectedDevotee(null);
    setDevoteeQuery('');
    setParcelCategory(PARCEL_CATEGORIES[0]);
    setOccasion('');
    setDeliveryMethod('self_delivery');
    setManualOverride(false);
    setDupInfo(null);
    setAwbNumber('');
    setCourierPartner('Delhivery');
    setTrackingUrl('');
    setDispatchDate('');
    setVolunteerId('');
    setDeliveryDate('');
    setRemarks('');
    setError('');

    if (devotees.length === 0) {
      setLoadingDevotees(true);
      apiRequest('/api/devotees?limit=0&sort=devotee_id', { cache: true })
        .then((res) => setDevotees(res.devotees || []))
        .catch(() => {})
        .finally(() => setLoadingDevotees(false));
    }
  }, [isOpen]);

  useEffect(() => {
    if (!selectedDevotee) {
      setDupInfo(null);
      return;
    }
    let cancelled = false;
    setCheckingDup(true);
    apiRequest('/api/parcels/check-duplicate', {
      method: 'POST',
      body: JSON.stringify({
        devotee_id: selectedDevotee.id,
        parcel_category: parcelCategory,
        occasion,
      }),
    })
      .then((res) => {
        if (cancelled) return;
        setDupInfo(res);
        if (!manualOverride && res?.suggested_method) {
          setDeliveryMethod(res.suggested_method);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCheckingDup(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDevotee, parcelCategory, occasion]);

  const matchingDevotees = useMemo(() => {
    const q = devoteeQuery.trim().toLowerCase();
    if (!q) return devotees.slice(0, 20);
    return devotees
      .filter(
        (d) =>
          (d.full_name && d.full_name.toLowerCase().includes(q)) ||
          (d.devotee_id && d.devotee_id.toLowerCase().includes(q)) ||
          (d.initiated_name && d.initiated_name.toLowerCase().includes(q)) ||
          (d.contact_no && d.contact_no.toLowerCase().includes(q)) ||
          (d.town_city && d.town_city.toLowerCase().includes(q))
      )
      .slice(0, 25);
  }, [devotees, devoteeQuery]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedDevotee) {
      setError('Please select a devotee first.');
      return;
    }
    if (dupInfo?.duplicate) {
      setError(
        `Duplicate active parcel (${dupInfo.duplicate.parcel_code}) already exists for this devotee.`
      );
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const res = await apiRequest('/api/parcels', {
        method: 'POST',
        body: JSON.stringify({
          devotee_id: selectedDevotee.id,
          delivery_method: deliveryMethod,
          parcel_category: parcelCategory,
          occasion,
          awb_number: awbNumber,
          courier_partner: courierPartner,
          tracking_url: trackingUrl,
          dispatch_date: dispatchDate || null,
          assigned_volunteer_id: volunteerId || null,
          delivery_date: deliveryDate || null,
          remarks,
        }),
      });
      onRegistered(res.parcel);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to register parcel');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <Package className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Register New Parcel
              </h2>
              <p className="text-xs text-slate-500">
                Unified registration for Delhivery Courier &amp; Self Delivery
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {error && (
            <div className="rounded-xl bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
              {error}
            </div>
          )}

          {/* Devotee Selector */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              1. Select Devotee *
            </label>
            {selectedDevotee ? (
              <div className="flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900">
                    {selectedDevotee.full_name}{' '}
                    <span className="font-mono text-xs text-indigo-700">
                      ({selectedDevotee.devotee_id})
                    </span>
                  </div>
                  <div className="truncate text-xs text-slate-600">
                    {selectedDevotee.contact_no} · {selectedDevotee.town_city || '—'}
                    {selectedDevotee.full_address
                      ? ` · ${selectedDevotee.full_address}`
                      : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDevotee(null)}
                  className="ml-3 shrink-0 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  Change
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={devoteeQuery}
                    onChange={(e) => setDevoteeQuery(e.target.value)}
                    placeholder="Search devotee by name, ID, phone, or city..."
                    className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50">
                  {loadingDevotees ? (
                    <div className="flex items-center justify-center gap-2 py-4 text-xs text-slate-500">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Loading devotees...
                    </div>
                  ) : matchingDevotees.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-500">
                      No matching devotees found.
                    </p>
                  ) : (
                    matchingDevotees.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setSelectedDevotee(d)}
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-indigo-50"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-900">
                            {d.full_name}
                          </span>{' '}
                          <span className="font-mono text-[11px] text-indigo-600">
                            {d.devotee_id}
                          </span>
                          <div className="truncate text-[11px] text-slate-500">
                            {d.contact_no} · {d.town_city || '—'}
                          </div>
                        </div>
                        <span className="shrink-0 font-semibold text-indigo-600">
                          Select
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Duplicate Detection & Smart Distance Suggestion */}
          {selectedDevotee && (
            <div className="space-y-2">
              {checkingDup ? (
                <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Checking duplicate parcels &amp; distance from ISKCON Durgapur...
                </div>
              ) : (
                <>
                  {dupInfo?.duplicate && (
                    <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                      <div>
                        <p className="font-bold">
                          Duplicate Active Parcel Detected ({dupInfo.duplicate.parcel_code})
                        </p>
                        <p>
                          Status: {dupInfo.duplicate.workflow_status} · Category:{' '}
                          {dupInfo.duplicate.parcel_category}. Duplicate creation is blocked.
                        </p>
                      </div>
                    </div>
                  )}

                  {dupInfo && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs">
                      <div className="flex items-center gap-2 text-emerald-900">
                        <Sparkles className="h-4 w-4 text-emerald-600" />
                        <span>
                          <strong>Smart Suggestion:</strong>{' '}
                          {dupInfo.suggested_method === 'self_delivery'
                            ? 'Self Delivery (Temple Team — within 8 km / Durgapur local)'
                            : 'Delhivery Courier (Outside 8 km local delivery area)'}
                        </span>
                      </div>
                      {dupInfo.distance_km !== null && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 font-semibold text-emerald-700 ring-1 ring-emerald-200">
                          <MapPin className="h-3 w-3" />
                          {dupInfo.distance_km} km from Durgapur
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Category & Occasion */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                2. Parcel Category *
              </label>
              <select
                value={parcelCategory}
                onChange={(e) => setParcelCategory(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                {PARCEL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Occasion (Optional)
              </label>
              <input
                type="text"
                value={occasion}
                onChange={(e) => setOccasion(e.target.value)}
                placeholder="e.g. Birthday, Anniversary, Janmashtami"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Delivery Method Selector */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              3. Delivery Method (Manual Override Allowed) *
            </label>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setManualOverride(true);
                  setDeliveryMethod('self_delivery');
                }}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                  deliveryMethod === 'self_delivery'
                    ? 'border-emerald-500 bg-emerald-50/80 ring-2 ring-emerald-200'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="rounded-xl bg-emerald-100 p-2 text-emerald-700">
                  <Bike className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    Self Delivery
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Temple Delivery Team (≤ 8 km Durgapur)
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setManualOverride(true);
                  setDeliveryMethod('delhivery');
                }}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                  deliveryMethod === 'delhivery'
                    ? 'border-amber-500 bg-amber-50/80 ring-2 ring-amber-200'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="rounded-xl bg-amber-100 p-2 text-amber-700">
                  <Truck className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    Delhivery Courier
                  </div>
                  <div className="text-[11px] text-slate-500">
                    AWB &amp; Courier Tracking (&gt; 8 km)
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Method-Specific Details */}
          {deliveryMethod === 'delhivery' ? (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-amber-900">
                  AWB Number
                </label>
                <input
                  type="text"
                  value={awbNumber}
                  onChange={(e) => setAwbNumber(e.target.value)}
                  placeholder="Optional at registration"
                  className="w-full rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-amber-900">
                  Courier Partner
                </label>
                <input
                  type="text"
                  value={courierPartner}
                  onChange={(e) => setCourierPartner(e.target.value)}
                  className="w-full rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-amber-900">
                  Tracking URL
                </label>
                <input
                  type="url"
                  value={trackingUrl}
                  onChange={(e) => setTrackingUrl(e.target.value)}
                  placeholder="https://www.delhivery.com/track/..."
                  className="w-full rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-amber-900">
                  Planned Dispatch Date
                </label>
                <input
                  type="date"
                  value={dispatchDate}
                  onChange={(e) => setDispatchDate(e.target.value)}
                  className="w-full rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-emerald-900">
                  Assign Volunteer (Optional)
                </label>
                <select
                  value={volunteerId}
                  onChange={(e) => setVolunteerId(e.target.value)}
                  className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  <option value="">Assign later...</option>
                  {volunteers.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-emerald-900">
                  Planned Delivery Date
                </label>
                <input
                  type="date"
                  value={deliveryDate}
                  onChange={(e) => setDeliveryDate(e.target.value)}
                  className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Remarks / Packing Notes
            </label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Any special instruction for packing or delivery..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedDevotee || Boolean(dupInfo?.duplicate)}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? 'Registering...' : 'Register Parcel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
