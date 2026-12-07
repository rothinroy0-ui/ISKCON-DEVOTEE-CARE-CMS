import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import {
  X,
  Search,
  MapPin,
  LocateFixed,
  Navigation,
  Route as RouteIcon,
  Clock,
  Users,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ArrowUp,
  ArrowDown,
  Sparkles,
  Pencil,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Phone,
  CheckSquare,
  Square,
} from 'lucide-react';
import { apiRequest } from '../../api';
import { useToast } from '../Toast';
import { TEMPLE } from '../../utils/geo';
import DeliveryMap from './DeliveryMap';
import LocationFixModal from './LocationFixModal';

const originPinIcon = L.divIcon({
  className: '',
  html: `<div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:#7c3aed;color:#fff;font-size:14px;font-weight:800;border:3px solid #fff;box-shadow:0 3px 10px rgba(124,58,237,0.45)">🚀</div>`,
  iconSize: [30, 30],
  iconAnchor: [15, 15],
});

function StartClickPicker({ onPick }) {
  useMapEvents({
    click(e) {
      onPick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

function StartMapRecenter({ lat, lng }) {
  const map = useMap();
  useEffect(() => {
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      map.setView([lat, lng], Math.max(map.getZoom(), 13));
    }
  }, [lat, lng, map]);
  return null;
}

function formatKm(meters) {
  return `${((Number(meters) || 0) / 1000).toFixed(1)} km`;
}

function formatDuration(seconds) {
  const s = Number(seconds) || 0;
  if (s <= 0) return '0 min';
  const mins = Math.max(1, Math.round(s / 60));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${h} hr ${rem} min` : `${h} hr`;
}

function formatEta(iso) {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `trip-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function TripSchedulerModal({
  open,
  initialTransfers = [],
  initialSelectedIds = [],
  onClose,
  onTripScheduled,
  onTransfersUpdated,
}) {
  const toast = useToast();

  // Step 1 vs Step 2
  const [step, setStep] = useState('setup'); // 'setup' | 'preview'

  // Trip form fields
  const [tripName, setTripName] = useState('');
  const [tripDate, setTripDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [scheduledTime, setScheduledTime] = useState('09:00');
  const [tripNotes, setTripNotes] = useState('');

  // Starting location state
  const [originMode, setOriginMode] = useState('temple'); // 'temple' | 'gps' | 'manual'
  const [startLat, setStartLat] = useState(TEMPLE.lat);
  const [startLng, setStartLng] = useState(TEMPLE.lng);
  const [startLabel, setStartLabel] = useState(TEMPLE.label || 'ISKCON Radhapur Temple');
  const [manualSearch, setManualSearch] = useState('');
  const [detectingGps, setDetectingGps] = useState(false);
  const [searchingOrigin, setSearchingOrigin] = useState(false);
  const [originError, setOriginError] = useState('');

  // Devotee selection & overrides
  const [transfers, setTransfers] = useState(initialTransfers);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [devoteeSearch, setDevoteeSearch] = useState('');
  const [onlyPendingFilter, setOnlyPendingFilter] = useState(true);
  const [addressOverrides, setAddressOverrides] = useState({});
  const [fixingRecord, setFixingRecord] = useState(null);

  // Preview & editing state
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewData, setPreviewData] = useState(null);
  const [editRouteMode, setEditRouteMode] = useState(false);
  const [manualOrderIds, setManualOrderIds] = useState([]);
  const [allowDuplicateAssignment, setAllowDuplicateAssignment] = useState(false);

  // Confirmation & idempotency state
  const [scheduling, setScheduling] = useState(false);
  const [scheduleError, setScheduleError] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);

  // Initialize only when modal transitions open -> true
  useEffect(() => {
    if (!open) return;
    const today = new Date().toISOString().slice(0, 10);
    setStep('setup');
    setTripDate(today);
    setScheduledTime('09:00');
    setTripName(`Smart Delivery Trip (${today})`);
    setTripNotes('');
    setOriginMode('temple');
    setStartLat(TEMPLE.lat);
    setStartLng(TEMPLE.lng);
    setStartLabel(TEMPLE.label || 'ISKCON Radhapur Temple');
    setManualSearch('');
    setOriginError('');
    setSelectedIds(new Set((initialSelectedIds || []).map(Number)));
    setDevoteeSearch('');
    setOnlyPendingFilter(true);
    setAddressOverrides({});
    setPreviewError('');
    setPreviewData(null);
    setEditRouteMode(false);
    setManualOrderIds([]);
    setAllowDuplicateAssignment(false);
    setScheduleError('');
    setIdempotencyKey(newIdempotencyKey());
  }, [open, initialSelectedIds]);

  useEffect(() => {
    if (open) {
      setTransfers(initialTransfers || []);
    }
  }, [open, initialTransfers]);

  // Regenerate idempotency key when selection or order changes
  const resetIdempotency = useCallback(() => {
    setIdempotencyKey(newIdempotencyKey());
  }, []);

  const filteredTransfers = useMemo(() => {
    const q = devoteeSearch.trim().toLowerCase();
    return transfers.filter((r) => {
      if (onlyPendingFilter && r.delivery_status === 'Delivered') return false;
      if (!q) return true;
      return (
        (r.devotee_name || '').toLowerCase().includes(q) ||
        (r.phone || '').toLowerCase().includes(q) ||
        (r.address || '').toLowerCase().includes(q) ||
        (r.city || '').toLowerCase().includes(q) ||
        (r.parcel_code || '').toLowerCase().includes(q)
      );
    });
  }, [transfers, devoteeSearch, onlyPendingFilter]);

  const toggleSelect = (id) => {
    const numId = Number(id);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(numId)) next.delete(numId);
      else next.add(numId);
      return next;
    });
    setPreviewError('');
    resetIdempotency();
  };

  const toggleSelectAllFiltered = () => {
    const visibleIds = filteredTransfers.map((r) => Number(r.id));
    const allChecked = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      visibleIds.forEach((id) => {
        if (allChecked) next.delete(id);
        else next.add(id);
      });
      return next;
    });
    setPreviewError('');
    resetIdempotency();
  };

  const handleDetectGps = () => {
    setOriginMode('gps');
    setOriginError('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setOriginError('GPS geolocation is not supported in this browser. Select Temple or Manual location.');
      return;
    }
    setDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDetectingGps(false);
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setStartLat(lat);
        setStartLng(lng);
        setStartLabel(`Live GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
        resetIdempotency();
        toast?.success?.('Current GPS starting location detected');
      },
      (err) => {
        setDetectingGps(false);
        const msg =
          err.code === 1
            ? 'GPS permission denied. Enable location access or choose Manual / Temple start.'
            : err.code === 3
            ? 'GPS request timed out. Try again or pick starting point manually on the map.'
            : 'Unable to determine GPS position. Please pick a manual starting point.';
        setOriginError(msg);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  const handleGeocodeManualOrigin = async () => {
    if (!manualSearch.trim()) {
      setOriginError('Enter a starting address or landmark to search.');
      return;
    }
    setSearchingOrigin(true);
    setOriginError('');
    try {
      const geo = await apiRequest('/api/smart-delivery/geocode', {
        method: 'POST',
        body: JSON.stringify({ address: manualSearch.trim(), city: '' }),
      });
      setStartLat(Number(geo.latitude));
      setStartLng(Number(geo.longitude));
      setStartLabel(geo.display_name || manualSearch.trim());
      resetIdempotency();
    } catch (err) {
      setOriginError(err.message || 'Could not find that starting address. Click directly on the map below.');
    } finally {
      setSearchingOrigin(false);
    }
  };

  const runPreview = useCallback(
    async ({
      overrideMap = addressOverrides,
      orderedIds = [],
      preserveOrder = false,
      idsOverride = null,
    } = {}) => {
      const targetIds = idsOverride || Array.from(selectedIds);
      if (targetIds.length === 0) {
        setPreviewError('Please select at least one devotee to calculate the delivery route.');
        return;
      }
      setPreviewLoading(true);
      setPreviewError('');
      setScheduleError('');
      try {
        const res = await apiRequest('/api/smart-delivery/trips/preview', {
          method: 'POST',
          body: JSON.stringify({
            trip_name: tripName.trim(),
            trip_date: tripDate,
            scheduled_time: scheduledTime,
            transfer_ids: targetIds,
            ordered_transfer_ids: orderedIds,
            preserve_order: preserveOrder,
            start_lat: startLat,
            start_lng: startLng,
            start_label: startLabel,
            address_overrides: overrideMap,
            require_road_routing: true,
          }),
        });
        setPreviewData(res);
        setManualOrderIds((res.orderedStops || []).map((s) => Number(s.id)));
        setEditRouteMode(preserveOrder);
        setStep('preview');
      } catch (err) {
        setPreviewError(
          err.message || 'Failed to compute route preview. Check network & routing service.'
        );
      } finally {
        setPreviewLoading(false);
      }
    },
    [
      selectedIds,
      tripName,
      tripDate,
      scheduledTime,
      startLat,
      startLng,
      startLabel,
      addressOverrides,
    ]
  );

  const handleSaveFixedLocation = async ({ address, city, latitude, longitude }) => {
    if (!fixingRecord) return;
    const recId = Number(fixingRecord.id);
    const updated = await apiRequest(`/api/smart-delivery/transfers/${recId}`, {
      method: 'PATCH',
      body: JSON.stringify({ address, city, latitude, longitude }),
    });
    setTransfers((prev) => prev.map((r) => (Number(r.id) === recId ? { ...r, ...updated } : r)));
    onTransfersUpdated?.();
    const nextOverrides = {
      ...addressOverrides,
      [recId]: { address, city, latitude, longitude },
    };
    setAddressOverrides(nextOverrides);
    resetIdempotency();
    toast?.success?.(`Coordinates updated for ${fixingRecord.devotee_name}`);
    if (step === 'preview') {
      await runPreview({
        overrideMap: nextOverrides,
        orderedIds: editRouteMode ? manualOrderIds : [],
        preserveOrder: editRouteMode,
      });
    }
  };

  const handleMovePreviewStop = async (idx, dir) => {
    if (!previewData?.orderedStops) return;
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= previewData.orderedStops.length) return;
    const ids = previewData.orderedStops.map((s) => Number(s.id));
    [ids[idx], ids[swapIdx]] = [ids[swapIdx], ids[idx]];
    setManualOrderIds(ids);
    resetIdempotency();
    await runPreview({ orderedIds: ids, preserveOrder: true });
  };

  const handleRemoveUnresolvedStop = async (stopId) => {
    const nextIds = Array.from(selectedIds).filter((id) => Number(id) !== Number(stopId));
    setSelectedIds(new Set(nextIds));
    resetIdempotency();
    if (nextIds.length === 0) {
      setStep('setup');
      setPreviewData(null);
      return;
    }
    await runPreview({ idsOverride: nextIds });
  };

  const handleConfirmSchedule = async () => {
    if (scheduling) return;
    if (selectedIds.size === 0) {
      setScheduleError('Select at least one devotee before scheduling.');
      return;
    }
    if ((previewData?.unresolvedStops?.length || 0) > 0) {
      setScheduleError(
        'Please resolve or remove devotees whose addresses failed geocoding before scheduling.'
      );
      return;
    }

    setScheduling(true);
    setScheduleError('');
    try {
      const payload = await apiRequest('/api/smart-delivery/trips', {
        method: 'POST',
        body: JSON.stringify({
          trip_name: tripName.trim() || `Smart Delivery Trip (${tripDate})`,
          trip_date: tripDate,
          scheduled_time: scheduledTime,
          notes: tripNotes.trim(),
          transfer_ids: Array.from(selectedIds),
          ordered_transfer_ids: editRouteMode ? manualOrderIds : (previewData?.orderedStops || []).map((s) => Number(s.id)),
          preserve_order: true,
          start_lat: startLat,
          start_lng: startLng,
          start_label: startLabel,
          address_overrides: addressOverrides,
          require_road_routing: true,
          allow_duplicate_assignment: allowDuplicateAssignment,
          idempotency_key: idempotencyKey,
        }),
      });
      toast?.success?.(
        `Scheduled ${payload.trip?.trip_code || 'trip'} with ${payload.members?.length || 0} stop(s)!`
      );
      onTripScheduled?.(payload);
    } catch (err) {
      setScheduleError(
        err.message || 'Failed to schedule trip in database. Your selections have been preserved.'
      );
    } finally {
      setScheduling(false);
    }
  };

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-[1050] flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-xs">
        <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-slate-200">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/70 px-5 py-3.5 sm:px-6">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-blue-600 text-white">
                  <RouteIcon className="h-4 w-4" />
                </span>
                <h2 className="text-base font-extrabold text-slate-900 sm:text-lg">
                  {step === 'setup'
                    ? 'Schedule Smart Delivery Trip'
                    : 'Trip Preview & Route Confirmation'}
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {step === 'setup'
                  ? 'Step 1 of 2 · Select devotees, set starting location, and calculate optimal road route'
                  : 'Step 2 of 2 · Review stops, map, distances & ETAs before confirming trip schedule'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-200/70"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-6">
            {step === 'setup' ? (
              <div className="space-y-5">
                {previewError && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                    <div>
                      <div className="font-bold">Route Optimization Error</div>
                      <div className="mt-0.5">{previewError}</div>
                    </div>
                  </div>
                )}

                {/* Trip Metadata */}
                <div className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-4">
                  <label className="block sm:col-span-2">
                    <span className="mb-1 block text-xs font-bold text-slate-700">Trip Name *</span>
                    <input
                      type="text"
                      value={tripName}
                      onChange={(e) => {
                        setTripName(e.target.value);
                        resetIdempotency();
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-bold text-slate-700">Trip Date *</span>
                    <input
                      type="date"
                      value={tripDate}
                      onChange={(e) => {
                        setTripDate(e.target.value);
                        resetIdempotency();
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-bold text-slate-700">Start Time</span>
                    <input
                      type="time"
                      value={scheduledTime}
                      onChange={(e) => {
                        setScheduledTime(e.target.value);
                        resetIdempotency();
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                    />
                  </label>
                  <label className="block sm:col-span-4">
                    <span className="mb-1 block text-xs font-bold text-slate-700">
                      Notes / Volunteer Instructions (Optional)
                    </span>
                    <input
                      type="text"
                      value={tripNotes}
                      onChange={(e) => setTripNotes(e.target.value)}
                      placeholder="e.g. Van #2, insulated prasadam containers"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                    />
                  </label>
                </div>

                {/* Starting Location Selector */}
                <div className="rounded-2xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                        Starting Location
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Current start: <span className="font-semibold text-slate-800">{startLabel}</span> ({Number(startLat).toFixed(4)}, {Number(startLng).toFixed(4)})
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setOriginMode('temple');
                          setStartLat(TEMPLE.lat);
                          setStartLng(TEMPLE.lng);
                          setStartLabel(TEMPLE.label || 'ISKCON Radhapur Temple');
                          setOriginError('');
                          resetIdempotency();
                        }}
                        className={`rounded-xl px-3 py-1.5 text-xs font-bold ring-1 transition ${
                          originMode === 'temple'
                            ? 'bg-violet-600 text-white ring-violet-600'
                            : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        Temple Campus
                      </button>
                      <button
                        type="button"
                        onClick={handleDetectGps}
                        disabled={detectingGps}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ring-1 transition ${
                          originMode === 'gps'
                            ? 'bg-violet-600 text-white ring-violet-600'
                            : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {detectingGps ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <LocateFixed className="h-3.5 w-3.5" />
                        )}
                        {detectingGps ? 'Detecting GPS...' : 'Detect My GPS'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOriginMode('manual');
                          setOriginError('');
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ring-1 transition ${
                          originMode === 'manual'
                            ? 'bg-violet-600 text-white ring-violet-600'
                            : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <MapPin className="h-3.5 w-3.5" />
                        Pick Manual Location
                      </button>
                    </div>
                  </div>

                  {originError && (
                    <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      {originError}
                    </div>
                  )}

                  {originMode === 'manual' && (
                    <div className="mt-3 space-y-2.5">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={manualSearch}
                          onChange={(e) => setManualSearch(e.target.value)}
                          placeholder="Search starting address or click on the map..."
                          className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs focus:border-violet-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleGeocodeManualOrigin}
                          disabled={searchingOrigin}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                        >
                          {searchingOrigin ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Search className="h-3.5 w-3.5" />
                          )}
                          Find
                        </button>
                      </div>
                      <div className="h-44 overflow-hidden rounded-xl border border-slate-200">
                        <MapContainer
                          center={[startLat, startLng]}
                          zoom={13}
                          style={{ height: '100%', width: '100%' }}
                        >
                          <TileLayer
                            attribution="&copy; OpenStreetMap"
                            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                          />
                          <StartMapRecenter lat={startLat} lng={startLng} />
                          <StartClickPicker
                            onPick={(lat, lng) => {
                              setStartLat(Number(lat.toFixed(6)));
                              setStartLng(Number(lng.toFixed(6)));
                              setStartLabel(`Manual Pin (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
                              resetIdempotency();
                            }}
                          />
                          <Marker position={[startLat, startLng]} icon={originPinIcon} />
                        </MapContainer>
                      </div>
                    </div>
                  )}
                </div>

                {/* Devotee Selection List */}
                <div className="rounded-2xl border border-slate-200 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                        Select Devotees for Delivery
                      </h3>
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                        {selectedIds.size} selected
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                        <input
                          type="checkbox"
                          checked={onlyPendingFilter}
                          onChange={(e) => setOnlyPendingFilter(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        Pending only
                      </label>
                      <button
                        type="button"
                        onClick={toggleSelectAllFiltered}
                        className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                      >
                        Toggle All Visible
                      </button>
                    </div>
                  </div>

                  <div className="relative mb-3">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={devoteeSearch}
                      onChange={(e) => setDevoteeSearch(e.target.value)}
                      placeholder="Filter devotees by name, phone, address, city..."
                      className="w-full rounded-xl border border-slate-300 py-1.5 pl-8 pr-3 text-xs focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                    {filteredTransfers.length === 0 ? (
                      <div className="rounded-xl bg-slate-50 py-6 text-center text-xs text-slate-500">
                        No devotees match the filter. Transfer devotees from Local Seva or adjust filters.
                      </div>
                    ) : (
                      filteredTransfers.map((r) => {
                        const checked = selectedIds.has(Number(r.id));
                        const hasCoords =
                          Number.isFinite(Number(r.latitude)) &&
                          Number.isFinite(Number(r.longitude)) &&
                          Number(r.latitude) !== 0;
                        return (
                          <div
                            key={r.id}
                            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                              checked
                                ? 'border-blue-300 bg-blue-50/70'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleSelect(r.id)}
                              className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                            >
                              {checked ? (
                                <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                              ) : (
                                <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-slate-900">{r.devotee_name}</span>
                                  {r.phone && (
                                    <span className="text-[11px] text-slate-500">· {r.phone}</span>
                                  )}
                                  {r.trip_id && r.trip_status !== 'Completed' && (
                                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                      In {r.trip_code || r.trip_name}
                                    </span>
                                  )}
                                </div>
                                <div className="truncate text-[11px] text-slate-600">
                                  {r.address}
                                  {r.city ? `, ${r.city}` : ''}
                                </div>
                              </div>
                            </button>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {hasCoords ? (
                                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                  Pinned
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setFixingRecord(r)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100"
                                >
                                  <MapPin className="h-3 w-3" />
                                  Fix Pin
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {scheduleError && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                    <div>
                      <div className="font-bold">Could Not Schedule Trip</div>
                      <div className="mt-0.5">{scheduleError}</div>
                    </div>
                  </div>
                )}

                {previewError && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                    <div>{previewError}</div>
                  </div>
                )}

                {/* Unresolved Address Alert */}
                {(previewData?.unresolvedStops?.length || 0) > 0 && (
                  <div className="rounded-2xl border border-rose-300 bg-rose-50/90 p-4 text-xs text-rose-900">
                    <div className="flex items-center gap-2 font-extrabold text-rose-800">
                      <AlertTriangle className="h-4 w-4 text-rose-600" />
                      {previewData.unresolvedStops.length} Selected Devotee(s) Could Not Be Geocoded
                    </div>
                    <p className="mt-1 text-[11px] text-rose-700">
                      Coordinates are never guessed. Fix each address or drop a map pin (or remove the devotee from this trip) before scheduling.
                    </p>
                    <div className="mt-2.5 space-y-1.5">
                      {previewData.unresolvedStops.map((u) => (
                        <div
                          key={u.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-rose-200"
                        >
                          <div>
                            <div className="font-bold text-slate-900">{u.devotee_name}</div>
                            <div className="text-[11px] text-rose-700">
                              {u.address || 'Missing address'} · {u.geocode_error || 'Lookup failed'}
                            </div>
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => setFixingRecord(u)}
                              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-700"
                            >
                              <MapPin className="h-3 w-3" />
                              Fix Address / Pin
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveUnresolvedStop(u.id)}
                              className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Duplicate Active Trip Warning */}
                {(previewData?.duplicateAssignments?.length || 0) > 0 && (
                  <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
                    <div className="font-bold">
                      Duplicate Trip Notice: {previewData.duplicateAssignments.length} devotee(s) are already pending in an active trip:
                    </div>
                    <div className="mt-1 text-[11px]">
                      {previewData.duplicateAssignments
                        .map((d) => `${d.devotee_name} (${d.trip_code || d.trip_name})`)
                        .join(', ')}
                    </div>
                    <label className="mt-2 inline-flex items-center gap-2 font-semibold">
                      <input
                        type="checkbox"
                        checked={allowDuplicateAssignment}
                        onChange={(e) => {
                          setAllowDuplicateAssignment(e.target.checked);
                          resetIdempotency();
                        }}
                      />
                      Allow scheduling anyway (assign to this trip too)
                    </label>
                  </div>
                )}

                {/* Trip Summary Strip */}
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                    <div className="text-[11px] font-semibold text-slate-500">Starting Location</div>
                    <div className="mt-0.5 truncate text-xs font-extrabold text-slate-900">
                      {previewData?.origin?.label || startLabel}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                    <div className="text-[11px] font-semibold text-slate-500">Total Stops</div>
                    <div className="mt-0.5 text-sm font-extrabold text-slate-900">
                      {previewData?.orderedStops?.length || 0} / {previewData?.totalSelected || 0} ready
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                    <div className="text-[11px] font-semibold text-slate-500">Total Road Distance</div>
                    <div className="mt-0.5 text-sm font-extrabold text-blue-700">
                      {formatKm(previewData?.totalDistanceM)}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Est. Total Duration
                    </div>
                    <div className="mt-0.5 text-sm font-extrabold text-emerald-700">
                      {formatDuration(previewData?.totalDurationS)}
                      <span className="ml-1.5 text-[10px] font-semibold uppercase text-slate-500">
                        ({previewData?.routingProvider || 'osrm'})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Map + Ordered Sequence */}
                <div className="grid gap-4 lg:grid-cols-12">
                  <div className="lg:col-span-6">
                    <DeliveryMap
                      session={{
                        start_lat: previewData?.origin?.latitude ?? startLat,
                        start_lng: previewData?.origin?.longitude ?? startLng,
                        start_label: previewData?.origin?.label || startLabel,
                      }}
                      stops={previewData?.orderedStops || []}
                      routeGeometry={previewData?.routeGeometry || []}
                      heightClass="h-[340px]"
                    />
                  </div>
                  <div className="lg:col-span-6 flex flex-col rounded-2xl border border-slate-200 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5">
                      <span className="text-xs font-extrabold text-slate-800">
                        Optimized Visit Order ({previewData?.orderedStops?.length || 0})
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditRouteMode((v) => !v)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ring-1 ${
                            editRouteMode
                              ? 'bg-blue-600 text-white ring-blue-600'
                              : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <Pencil className="h-3 w-3" />
                          {editRouteMode ? 'Done Editing' : 'Edit Route'}
                        </button>
                        {editRouteMode && (
                          <button
                            type="button"
                            disabled={previewLoading}
                            onClick={() => runPreview({ orderedIds: [], preserveOrder: false })}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-slate-800"
                          >
                            <Sparkles className="h-3 w-3" />
                            Auto-Optimize
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="max-h-[296px] divide-y divide-slate-100 overflow-y-auto">
                      {(previewData?.orderedStops || []).map((s, idx) => (
                        <div key={s.id} className="flex items-start justify-between gap-2 px-3.5 py-2.5 text-xs">
                          <div className="flex min-w-0 items-start gap-2.5">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-extrabold text-white">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900">{s.devotee_name}</div>
                              <div className="truncate text-[11px] text-slate-500">
                                {s.address}
                                {s.city ? `, ${s.city}` : ''}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                                <span>{formatKm(s.distance_from_prev_m)}</span>
                                <span>· {formatDuration(s.duration_from_prev_s)}</span>
                                {s.estimated_arrival_at && (
                                  <span className="font-semibold text-blue-700">
                                    ETA {formatEta(s.estimated_arrival_at)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          {editRouteMode && (
                            <div className="flex shrink-0 flex-col gap-1">
                              <button
                                type="button"
                                disabled={idx === 0 || previewLoading}
                                onClick={() => handleMovePreviewStop(idx, -1)}
                                className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={
                                  idx === (previewData?.orderedStops?.length || 1) - 1 ||
                                  previewLoading
                                }
                                onClick={() => handleMovePreviewStop(idx, 1)}
                                className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5 sm:px-6">
            {step === 'setup' ? (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={previewLoading}
                  onClick={() => runPreview({ preserveOrder: false })}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
                >
                  {previewLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {previewLoading
                    ? 'Calculating Real Road Route...'
                    : `Calculate Route & Preview (${selectedIds.size})`}
                  <ChevronRight className="h-4 w-4" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setStep('setup')}
                  disabled={scheduling}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <ChevronLeft className="h-4 w-4" />
                  Back to Selection
                </button>
                <button
                  type="button"
                  disabled={
                    scheduling ||
                    previewLoading ||
                    (previewData?.unresolvedStops?.length || 0) > 0 ||
                    (previewData?.orderedStops?.length || 0) === 0
                  }
                  onClick={handleConfirmSchedule}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                >
                  {scheduling ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  {scheduling ? 'Saving Scheduled Trip...' : 'Confirm & Schedule Trip'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <LocationFixModal
        open={Boolean(fixingRecord)}
        record={fixingRecord}
        onClose={() => setFixingRecord(null)}
        onSave={handleSaveFixedLocation}
      />
    </>
  );
}
