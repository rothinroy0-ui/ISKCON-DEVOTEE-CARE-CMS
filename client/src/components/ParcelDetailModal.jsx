import React, { useEffect, useState } from 'react';
import {
  X,
  Truck,
  Bike,
  History,
  CheckCircle2,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import { apiRequest } from '../api';
import VerifiedBadge from './VerifiedBadge';

export const DELHIVERY_STATUSES = [
  'Registered',
  'Ready for Dispatch',
  'Handed Over',
  'In Transit',
  'Out for Delivery',
  'Delivered',
  'Returned',
  'Failed',
];

export const SELF_DELIVERY_STATUSES = [
  'Registered',
  'Ready for Delivery',
  'Volunteer Assigned',
  'Out for Delivery',
  'Delivered',
  'Failed',
  'Returned',
  'Rescheduled',
];

export default function ParcelDetailModal({
  parcel,
  isOpen,
  onClose,
  onUpdated,
  volunteers = [],
  canEdit = true,
}) {
  const [fullName, setFullName] = useState('');
  const [contactNo, setContactNo] = useState('');
  const [townCity, setTownCity] = useState('');
  const [fullAddress, setFullAddress] = useState('');
  const [area, setArea] = useState('');
  const [subArea, setSubArea] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [method, setMethod] = useState('self_delivery');
  const [category, setCategory] = useState('Birthday Parcel');
  const [status, setStatus] = useState('Registered');

  // Delhivery fields
  const [awbNumber, setAwbNumber] = useState('');
  const [courierPartner, setCourierPartner] = useState('Delhivery');
  const [trackingUrl, setTrackingUrl] = useState('');
  const [dispatchDate, setDispatchDate] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [deliveryProofUrl, setDeliveryProofUrl] = useState('');

  // Self Delivery fields
  const [volunteerId, setVolunteerId] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [recipientConfirmation, setRecipientConfirmation] = useState('');
  const [remarks, setRemarks] = useState('');
  const [podUrl, setPodUrl] = useState('');

  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !parcel) return;
    setFullName(parcel.full_name || '');
    setContactNo(parcel.contact_no || '');
    setTownCity(parcel.town_city || '');
    setFullAddress(parcel.full_address || '');
    setArea(parcel.area || parcel.devotee_area || '');
    setSubArea(parcel.sub_area || parcel.devotee_sub_area || '');
    setPinCode(parcel.pin_code || parcel.devotee_pin_code || '');
    setMethod(parcel.delivery_method || 'self_delivery');
    setCategory(parcel.parcel_category || 'Birthday Parcel');
    setStatus(parcel.workflow_status || 'Registered');
    setAwbNumber(parcel.awb_number || '');
    setCourierPartner(parcel.courier_partner || 'Delhivery');
    setTrackingUrl(parcel.tracking_url || '');
    setDispatchDate(parcel.dispatch_date ? String(parcel.dispatch_date).slice(0, 10) : '');
    setReceiptUrl(parcel.receipt_url || '');
    setDeliveryProofUrl(parcel.delivery_proof_url || '');
    setVolunteerId(parcel.assigned_volunteer_id ? String(parcel.assigned_volunteer_id) : '');
    setDeliveryDate(parcel.delivery_date ? String(parcel.delivery_date).slice(0, 10) : '');
    setRecipientConfirmation(parcel.recipient_confirmation || '');
    setRemarks(parcel.remarks || '');
    setPodUrl(parcel.pod_url || '');
    setError('');

    setLoadingHistory(true);
    apiRequest(`/api/parcels/${parcel.id}/history`)
      .then((res) => setHistory(res.history || []))
      .catch(() => setHistory([]))
      .finally(() => setLoadingHistory(false));
  }, [isOpen, parcel]);

  if (!isOpen || !parcel) return null;

  const statusOptions =
    method === 'delhivery' ? DELHIVERY_STATUSES : SELF_DELIVERY_STATUSES;

  const handleMethodSwitch = (nextMethod) => {
    setMethod(nextMethod);
    const valid =
      nextMethod === 'delhivery' ? DELHIVERY_STATUSES : SELF_DELIVERY_STATUSES;
    if (!valid.includes(status)) {
      setStatus('Registered');
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await apiRequest(`/api/parcels/${parcel.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: fullName,
          contact_no: contactNo,
          town_city: townCity,
          full_address: fullAddress,
          area,
          sub_area: subArea,
          pin_code: pinCode,
          delivery_method: method,
          parcel_category: category,
          workflow_status: status,
          awb_number: awbNumber,
          courier_partner: courierPartner,
          tracking_url: trackingUrl,
          dispatch_date: dispatchDate || null,
          receipt_url: receiptUrl,
          delivery_proof_url: deliveryProofUrl,
          assigned_volunteer_id: volunteerId || null,
          delivery_date: deliveryDate || null,
          recipient_confirmation: recipientConfirmation,
          remarks,
          pod_url: podUrl,
        }),
      });
      onUpdated(res.parcel);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to update parcel');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-indigo-50 px-2 py-0.5 font-mono text-xs font-bold text-indigo-700">
                {parcel.parcel_code || `PCL-${parcel.id}`}
              </span>
              <h2 className="text-base font-bold text-slate-900">
                {parcel.full_name}
              </h2>
              <VerifiedBadge
                verified={parcel.is_verified}
                verifiedBy={parcel.verified_by_name}
                verifiedAt={parcel.verified_at}
              />
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {parcel.devotee_code} · {parcel.contact_no} · {parcel.town_city || '—'}
              {parcel.trip_code ? ` · Trip: ${parcel.trip_code}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-5 p-6">
          {error && (
            <div className="rounded-xl bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
              {error}
            </div>
          )}

          {/* Recipient Details (Name, Phone, Address) */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Devotee Name *
              </label>
              <input
                required
                disabled={!canEdit}
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Phone Number
              </label>
              <input
                disabled={!canEdit}
                type="text"
                value={contactNo}
                onChange={(e) => setContactNo(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Town / City
              </label>
              <input
                disabled={!canEdit}
                type="text"
                value={townCity}
                onChange={(e) => setTownCity(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Address
              </label>
              <input
                disabled={!canEdit}
                type="text"
                value={fullAddress}
                onChange={(e) => setFullAddress(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Area / Locality
              </label>
              <input
                disabled={!canEdit}
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="e.g. Bidhannagar"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Sub-Area
              </label>
              <input
                disabled={!canEdit}
                type="text"
                value={subArea}
                onChange={(e) => setSubArea(e.target.value)}
                placeholder="e.g. Sector 2"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                PIN Code
              </label>
              <input
                disabled={!canEdit}
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="713212"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Delivery Method & Workflow Status */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Delivery Method
              </label>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => handleMethodSwitch('self_delivery')}
                  className={`flex flex-1 items-center justify-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                    method === 'self_delivery'
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Bike className="h-3.5 w-3.5" />
                  Self
                </button>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => handleMethodSwitch('delhivery')}
                  className={`flex flex-1 items-center justify-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                    method === 'delhivery'
                      ? 'border-amber-500 bg-amber-50 text-amber-800'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Truck className="h-3.5 w-3.5" />
                  Delhivery
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Parcel Category
              </label>
              <select
                disabled={!canEdit}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold focus:border-indigo-500 focus:outline-none"
              >
                {!['Birthday Parcel', 'Anniversary Parcel'].includes(category) && (
                  <option value={category} hidden>
                    {category}
                  </option>
                )}
                <option value="Birthday Parcel">Birthday Parcel</option>
                <option value="Anniversary Parcel">Anniversary Parcel</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Workflow Status
              </label>
              <select
                disabled={!canEdit}
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold focus:border-indigo-500 focus:outline-none"
              >
                {statusOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Method-Specific Fields */}
          {method === 'delhivery' ? (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-amber-200 bg-amber-50/40 p-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-amber-900">
                  AWB Number
                </label>
                <input
                  disabled={!canEdit}
                  type="text"
                  value={awbNumber}
                  onChange={(e) => setAwbNumber(e.target.value)}
                  className="w-full rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-amber-900">
                  Courier Partner
                </label>
                <input
                  disabled={!canEdit}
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
                <div className="flex gap-1.5">
                  <input
                    disabled={!canEdit}
                    type="url"
                    value={trackingUrl}
                    onChange={(e) => setTrackingUrl(e.target.value)}
                    className="w-full rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-sm focus:border-amber-500 focus:outline-none"
                  />
                  {trackingUrl && (
                    <a
                      href={trackingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center rounded-xl border border-amber-300 bg-white px-2.5 text-amber-700 hover:bg-amber-100"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-amber-900">
                  Dispatch Date
                </label>
                <input
                  disabled={!canEdit}
                  type="date"
                  value={dispatchDate}
                  onChange={(e) => setDispatchDate(e.target.value)}
                  className="w-full rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-amber-900">
                  Receipt Ref / URL
                </label>
                <input
                  disabled={!canEdit}
                  type="text"
                  value={receiptUrl}
                  onChange={(e) => setReceiptUrl(e.target.value)}
                  placeholder="Receipt number or URL"
                  className="w-full rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-amber-900">
                  Delivery Proof Ref / URL
                </label>
                <input
                  disabled={!canEdit}
                  type="text"
                  value={deliveryProofUrl}
                  onChange={(e) => setDeliveryProofUrl(e.target.value)}
                  placeholder="POD / signature link"
                  className="w-full rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-emerald-900">
                  Assigned Volunteer
                </label>
                <select
                  disabled={!canEdit}
                  value={volunteerId}
                  onChange={(e) => setVolunteerId(e.target.value)}
                  className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {volunteers.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-emerald-900">
                  Delivery Date
                </label>
                <input
                  disabled={!canEdit}
                  type="date"
                  value={deliveryDate}
                  onChange={(e) => setDeliveryDate(e.target.value)}
                  className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-emerald-900">
                  Recipient Confirmation
                </label>
                <input
                  disabled={!canEdit}
                  type="text"
                  value={recipientConfirmation}
                  onChange={(e) => setRecipientConfirmation(e.target.value)}
                  placeholder="e.g. Received by Mataji / Son"
                  className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-emerald-900">
                  Proof of Delivery (POD)
                </label>
                <input
                  disabled={!canEdit}
                  type="text"
                  value={podUrl}
                  onChange={(e) => setPodUrl(e.target.value)}
                  placeholder="Photo URL or confirmation note"
                  className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Remarks
            </label>
            <input
              disabled={!canEdit}
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {canEdit && (
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          )}

          {/* Parcel History Timeline */}
          <div className="border-t border-slate-100 pt-4">
            <div className="mb-2.5 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              <History className="h-3.5 w-3.5" />
              Parcel History ({history.length})
            </div>
            {loadingHistory ? (
              <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading history...
              </div>
            ) : history.length === 0 ? (
              <p className="rounded-xl bg-slate-50 py-4 text-center text-xs text-slate-500">
                No history entries yet.
              </p>
            ) : (
              <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                {history.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-800">{h.action}</span>
                      {h.to_status && (
                        <span className="ml-2 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                          {h.from_status ? `${h.from_status} → ` : ''}
                          {h.to_status}
                        </span>
                      )}
                      {h.details && (
                        <p className="mt-0.5 text-[11px] text-slate-600">{h.details}</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right text-[10px] text-slate-400">
                      <div>{h.changed_by_name || 'Staff'}</div>
                      <div>{new Date(h.created_at).toLocaleString()}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
