import React, { useEffect, useState } from 'react';
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import { MapPin, Search, X, Loader2, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../../api';
import { TEMPLE } from '../../utils/geo';

const pickerPinIcon = L.divIcon({
  className: '',
  html: `<div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:#2563eb;color:#fff;font-size:14px;font-weight:800;border:3px solid #fff;box-shadow:0 3px 10px rgba(37,99,235,0.45)">📍</div>`,
  iconSize: [30, 30],
  iconAnchor: [15, 15],
});

function ClickToPick({ onPick }) {
  useMapEvents({
    click(e) {
      onPick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

function RecenterMap({ lat, lng }) {
  const map = useMap();
  useEffect(() => {
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      map.setView([lat, lng], Math.max(map.getZoom(), 14));
    }
  }, [lat, lng]);
  return null;
}

const STOP_DRAFT_KEY = 'smart_delivery_stop_draft';

const EMPTY_STOP_FORM = {
  devotee_name: '',
  phone: '',
  address: '',
  city: 'Durgapur',
  parcel_details: 'Prasadam & Spiritual Books',
  parcel_count: 1,
  special_instructions: '',
  latitude: '',
  longitude: '',
};

export default function DevoteeStopModal({
  open,
  initialStop = null,
  onClose,
  onSave,
}) {
  const isEdit = Boolean(initialStop?.id);
  const [form, setForm] = useState(EMPTY_STOP_FORM);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [geoMessage, setGeoMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setGeoMessage('');
    if (initialStop) {
      setForm({
        devotee_name: initialStop.devotee_name || '',
        phone: initialStop.phone || '',
        address: initialStop.address || '',
        city: initialStop.city || 'Durgapur',
        parcel_details: initialStop.parcel_details || 'Prasadam & Spiritual Books',
        parcel_count: initialStop.parcel_count || 1,
        special_instructions: initialStop.special_instructions || '',
        latitude:
          initialStop.latitude !== null && initialStop.latitude !== undefined
            ? String(initialStop.latitude)
            : '',
        longitude:
          initialStop.longitude !== null && initialStop.longitude !== undefined
            ? String(initialStop.longitude)
            : '',
      });
      setShowMapPicker(
        !Number.isFinite(Number(initialStop.latitude)) ||
          !Number.isFinite(Number(initialStop.longitude))
      );
    } else {
      let restored = EMPTY_STOP_FORM;
      try {
        const raw = sessionStorage.getItem(STOP_DRAFT_KEY);
        if (raw) restored = { ...EMPTY_STOP_FORM, ...JSON.parse(raw) };
      } catch {
        // ignore storage errors
      }
      setForm(restored);
      setShowMapPicker(false);
    }
  }, [open, initialStop]);

  useEffect(() => {
    if (!open || isEdit) return;
    try {
      sessionStorage.setItem(STOP_DRAFT_KEY, JSON.stringify(form));
    } catch {
      // ignore storage errors
    }
  }, [open, isEdit, form]);

  if (!open) return null;

  const hasPin =
    form.latitude !== '' &&
    form.longitude !== '' &&
    Number.isFinite(Number(form.latitude)) &&
    Number.isFinite(Number(form.longitude));

  const mapCenterLat = hasPin ? Number(form.latitude) : TEMPLE.lat;
  const mapCenterLng = hasPin ? Number(form.longitude) : TEMPLE.lng;

  const handleGeocode = async () => {
    if (!form.address.trim() && !form.city.trim()) {
      setError('Enter an address first to locate it on the map.');
      return;
    }
    setLocating(true);
    setError('');
    setGeoMessage('');
    try {
      const res = await apiRequest('/api/smart-delivery/geocode', {
        method: 'POST',
        body: JSON.stringify({
          address: form.address.trim(),
          city: form.city.trim(),
        }),
      });
      setForm((prev) => ({
        ...prev,
        latitude: String(res.latitude),
        longitude: String(res.longitude),
      }));
      setGeoMessage(`Located (${res.provider}): ${res.formattedAddress}`);
      setShowMapPicker(true);
    } catch (err) {
      setError(err.message || 'Address lookup failed — pick the pin on the map instead.');
      setShowMapPicker(true);
    } finally {
      setLocating(false);
    }
  };

  const handleMapPick = async (lat, lng) => {
    setForm((prev) => ({
      ...prev,
      latitude: lat.toFixed(6),
      longitude: lng.toFixed(6),
    }));
    setGeoMessage(`Pin placed at ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
    if (!form.address.trim()) {
      try {
        const rev = await apiRequest('/api/smart-delivery/geocode', {
          method: 'POST',
          body: JSON.stringify({ latitude: lat, longitude: lng }),
        });
        if (rev?.formattedAddress) {
          setForm((prev) => ({ ...prev, address: rev.formattedAddress }));
        }
      } catch {
        // ignore reverse geocode failure
      }
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.devotee_name.trim() || !form.address.trim()) {
      setError('Devotee name and delivery address are required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({
        devotee_name: form.devotee_name.trim(),
        phone: form.phone.trim() || 'N/A',
        address: form.address.trim(),
        city: form.city.trim(),
        parcel_details: form.parcel_details.trim() || 'Prasadam & Spiritual Books',
        parcel_count: Math.max(1, Number(form.parcel_count) || 1),
        special_instructions: form.special_instructions.trim(),
        latitude: hasPin ? Number(form.latitude) : null,
        longitude: hasPin ? Number(form.longitude) : null,
      });
      if (!isEdit) {
        try {
          sessionStorage.removeItem(STOP_DRAFT_KEY);
        } catch {
          // ignore
        }
      }
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save devotee stop');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200 sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              {isEdit ? 'Edit Delivery Stop' : 'Add Devotee Delivery Stop'}
            </h3>
            <p className="text-xs text-slate-500">
              Enter details and auto-geocode the address or pick the exact spot on the map.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {error && (
            <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Devotee Name *
              </span>
              <input
                type="text"
                required
                value={form.devotee_name}
                onChange={(e) => setForm({ ...form, devotee_name: e.target.value })}
                placeholder="e.g. Arjuna Das"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Phone Number *
              </span>
              <input
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="e.g. 9832100101"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Complete Delivery Address *
              </span>
              <input
                type="text"
                required
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="Street, Locality, Landmark, PIN Code"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">City</span>
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                placeholder="Durgapur"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200/80">
            <button
              type="button"
              onClick={handleGeocode}
              disabled={locating}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {locating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              Auto-Locate Address
            </button>
            <button
              type="button"
              onClick={() => setShowMapPicker((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <MapPin className="h-3.5 w-3.5 text-blue-600" />
              {showMapPicker ? 'Hide Map Picker' : 'Pick Location on Map'}
            </button>
            {hasPin && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                <CheckCircle2 className="h-3 w-3" />
                {Number(form.latitude).toFixed(4)}, {Number(form.longitude).toFixed(4)}
              </span>
            )}
            {geoMessage && (
              <p className="w-full text-[11px] text-slate-600">{geoMessage}</p>
            )}
          </div>

          {showMapPicker && (
            <div className="overflow-hidden rounded-2xl border border-blue-200">
              <div className="bg-blue-50 px-3 py-1.5 text-[11px] font-semibold text-blue-800">
                Click anywhere on the map to set the exact delivery pin.
              </div>
              <div className="h-56 w-full">
                <MapContainer
                  center={[mapCenterLat, mapCenterLng]}
                  zoom={13}
                  style={{ height: '100%', width: '100%' }}
                >
                  <TileLayer
                    attribution="&copy; OpenStreetMap"
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  />
                  <RecenterMap lat={mapCenterLat} lng={mapCenterLng} />
                  <ClickToPick onPick={handleMapPick} />
                  {hasPin && (
                    <Marker
                      position={[Number(form.latitude), Number(form.longitude)]}
                      icon={pickerPinIcon}
                    />
                  )}
                </MapContainer>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Parcel Details
              </span>
              <input
                type="text"
                value={form.parcel_details}
                onChange={(e) => setForm({ ...form, parcel_details: e.target.value })}
                placeholder="e.g. Mahaprasadam Box & Bhagavad Gita"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Parcel Count
              </span>
              <input
                type="number"
                min={1}
                max={99}
                value={form.parcel_count}
                onChange={(e) => setForm({ ...form, parcel_count: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-700">
              Special Delivery Instructions
            </span>
            <textarea
              rows={2}
              value={form.special_instructions}
              onChange={(e) =>
                setForm({ ...form, special_instructions: e.target.value })
              }
              placeholder="Gate code, landmark, call before arriving, leave with security..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {saving ? 'Saving & Locating...' : isEdit ? 'Save Changes' : 'Add Devotee Stop'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
