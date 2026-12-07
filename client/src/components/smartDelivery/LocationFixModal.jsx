import React, { useEffect, useState } from 'react';
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import { MapPin, Search, X, Loader2, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../../api';
import { TEMPLE } from '../../utils/geo';

const pinIcon = L.divIcon({
  className: '',
  html: `<div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:#2563eb;color:#fff;font-size:14px;font-weight:800;border:3px solid #fff;box-shadow:0 3px 10px rgba(37,99,235,0.45)">📍</div>`,
  iconSize: [30, 30],
  iconAnchor: [15, 15],
});

function ClickToPin({ onPick }) {
  useMapEvents({
    click(e) {
      onPick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

function Recenter({ lat, lng }) {
  const map = useMap();
  useEffect(() => {
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      map.setView([lat, lng], Math.max(map.getZoom(), 14));
    }
  }, [lat, lng]);
  return null;
}

export default function LocationFixModal({ open, record, onClose, onSave }) {
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !record) return;
    setAddress(record.address || '');
    setCity(record.city || '');
    setLat(
      Number.isFinite(Number(record.latitude)) && Number(record.latitude) !== 0
        ? String(record.latitude)
        : ''
    );
    setLng(
      Number.isFinite(Number(record.longitude)) && Number(record.longitude) !== 0
        ? String(record.longitude)
        : ''
    );
    setError('');
  }, [open, record]);

  if (!open || !record) return null;

  const hasPin =
    lat !== '' &&
    lng !== '' &&
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng));
  const centerLat = hasPin ? Number(lat) : TEMPLE.lat;
  const centerLng = hasPin ? Number(lng) : TEMPLE.lng;

  const handleAutoLocate = async () => {
    if (!address.trim() && !city.trim()) {
      setError('Enter an address or city to locate.');
      return;
    }
    setLocating(true);
    setError('');
    try {
      const res = await apiRequest('/api/smart-delivery/geocode', {
        method: 'POST',
        body: JSON.stringify({ address: address.trim(), city: city.trim() }),
      });
      setLat(String(res.latitude));
      setLng(String(res.longitude));
    } catch (err) {
      setError(
        err.message || 'Could not geocode this address. Click on the map below to place the pin manually.'
      );
    } finally {
      setLocating(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!hasPin) {
      setError('Click on the map or use Auto-Locate to set valid coordinates.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({
        address: address.trim(),
        city: city.trim(),
        latitude: Number(lat),
        longitude: Number(lng),
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save location');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200 sm:p-6">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Correct Delivery Location — {record.devotee_name}
            </h3>
            <p className="text-xs text-slate-500">
              Update the address or click directly on the map to set the exact pin.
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

        <form onSubmit={handleSubmit} className="space-y-3">
          {error && (
            <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs font-semibold text-slate-700">Address</span>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">City</span>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-2.5 ring-1 ring-slate-200/80">
            <button
              type="button"
              disabled={locating}
              onClick={handleAutoLocate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              Auto-Locate Address
            </button>
            {hasPin ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                <CheckCircle2 className="h-3 w-3" />
                {Number(lat).toFixed(5)}, {Number(lng).toFixed(5)}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                <MapPin className="h-3.5 w-3.5" />
                Click map below to place pin
              </span>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200">
            <div className="h-64 w-full">
              <MapContainer center={[centerLat, centerLng]} zoom={13} style={{ height: '100%', width: '100%' }}>
                <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                <Recenter lat={centerLat} lng={centerLng} />
                <ClickToPin
                  onPick={(newLat, newLng) => {
                    setLat(newLat.toFixed(6));
                    setLng(newLng.toFixed(6));
                  }}
                />
                {hasPin && <Marker position={[Number(lat), Number(lng)]} icon={pinIcon} />}
              </MapContainer>
            </div>
          </div>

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
              disabled={saving || !hasPin}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Location
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
