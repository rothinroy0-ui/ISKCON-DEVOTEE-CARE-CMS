import React, { useEffect, useMemo, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import {
  Route as RouteIcon,
  Play,
  CheckCircle2,
  Clock,
  PhoneCall,
  Phone,
  Navigation,
  Map as MapIcon,
  Plus,
  ArrowUp,
  ArrowDown,
  Sparkles,
  Trash2,
  ExternalLink,
  AlertTriangle,
  Search,
  UserCheck,
  Calendar,
  MapPin,
} from 'lucide-react';
import {
  TEMPLE,
  haversineKm,
  getDevoteeDistanceKm,
  buildGoogleMapsNavigationUrl,
  buildGoogleMapsRouteUrl,
} from '../utils/geo';
import {
  parcelDisplayStatus,
  parcelStageFlags,
  parcelStatusForStorage,
} from '../utils/parcelStatus';

function numberedIcon(number, isDelivered = false) {
  const bg = isDelivered ? '#059669' : '#4f46e5';
  return L.divIcon({
    className: '',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:9999px;background:${bg};color:#fff;font-size:11px;font-weight:700;border:2px solid #fff;box-shadow:0 1px 4px rgba(15,23,42,.35)">${number}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

const templeIcon = L.divIcon({
  className: '',
  html: `<div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:10px;background:#b91c1c;color:#fff;font-size:14px;border:2px solid #fff;box-shadow:0 1px 5px rgba(15,23,42,.4)">★</div>`,
  iconSize: [30, 30],
  iconAnchor: [15, 15],
});

function FitTripBounds({ stops }) {
  const map = useMap();
  const signature = stops
    .map((s) => `${s.id}:${Number(s.lat).toFixed(4)},${Number(s.lng).toFixed(4)}`)
    .join('|');

  useEffect(() => {
    if (!stops.length) {
      map.setView([TEMPLE.lat, TEMPLE.lng], 12);
      return;
    }
    const points = [
      [TEMPLE.lat, TEMPLE.lng],
      ...stops.map((s) => [Number(s.lat), Number(s.lng)]),
    ];
    map.fitBounds(points, { padding: [36, 36], maxZoom: 13 });
  }, [signature, map]);

  return null;
}

function tripStatusBadge(status) {
  if (status === 'Completed') {
    return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  }
  if (status === 'In Progress') {
    return 'bg-sky-50 text-sky-700 ring-sky-200';
  }
  return 'bg-amber-50 text-amber-700 ring-amber-200';
}

function stopStatusBadge(status) {
  if (status === 'Delivered') return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  if (status === 'Dispatched') return 'bg-sky-50 text-sky-700 ring-sky-200';
  if (status === 'Failed' || status === 'Rejected') return 'bg-rose-50 text-rose-700 ring-rose-200';
  return 'bg-amber-50 text-amber-700 ring-amber-200';
}

export default function LocalTripPlanner({
  parcels = [],
  trips = [],
  volunteers = [],
  selectedIds,
  locationMap,
  canEdit = false,
  onCreateTrip,
  onUpdateTripStatus,
  onUpdateParcelStatus,
  onCallStop,
  onClearSelection,
}) {
  const [tripFilter, setTripFilter] = useState('all');
  const [activeTripId, setActiveTripId] = useState(null);
  const [builderOpen, setBuilderOpen] = useState(() => selectedIds?.size > 0);

  // Builder form state
  const [tripName, setTripName] = useState('');
  const [tripDate, setTripDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [tripVolunteer, setTripVolunteer] = useState('');
  const [tripNotes, setTripNotes] = useState('');
  const [stopSearch, setStopSearch] = useState('');
  const [draftStopIds, setDraftStopIds] = useState(() =>
    selectedIds?.size > 0 ? Array.from(selectedIds) : []
  );
  const [creating, setCreating] = useState(false);

  // Sync incoming selection from Local Seva table
  useEffect(() => {
    if (selectedIds && selectedIds.size > 0) {
      setDraftStopIds(Array.from(selectedIds));
      setBuilderOpen(true);
    }
  }, [selectedIds]);

  // Auto-select first active/latest trip if none selected
  useEffect(() => {
    if (trips.length === 0) {
      setActiveTripId(null);
      return;
    }
    if (!activeTripId || !trips.some((t) => t.id === activeTripId)) {
      const inProgress = trips.find((t) => t.status === 'In Progress');
      const planned = trips.find((t) => t.status === 'Planned');
      setActiveTripId((inProgress || planned || trips[0]).id);
    }
  }, [trips, activeTripId]);

  const localParcels = useMemo(
    () => parcels.filter((p) => p.delivery_method !== 'delhivery'),
    [parcels]
  );

  const parcelById = useMemo(() => {
    const map = new Map();
    for (const p of localParcels) map.set(p.id, p);
    return map;
  }, [localParcels]);

  const resolveCoords = (p) => {
    const geo = locationMap?.get(p.devotee_id);
    const lat = geo?.latitude ?? Number(p.latitude);
    const lng = geo?.longitude ?? Number(p.longitude);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0;
    const distKm =
      geo?.distance_km ??
      getDevoteeDistanceKm(p) ??
      (hasCoords ? Number(haversineKm(TEMPLE, { lat, lng }).toFixed(1)) : null);
    return { lat: hasCoords ? lat : null, lng: hasCoords ? lng : null, distKm };
  };

  // Candidate parcels available to add to a new trip (pending / not delivered)
  const candidateParcels = useMemo(() => {
    const q = stopSearch.trim().toLowerCase();
    const draftSet = new Set(draftStopIds);
    return localParcels.filter((p) => {
      if (draftSet.has(p.id)) return false;
      const flags = parcelStageFlags(p);
      if (flags.delivered) return false;
      if (!q) return true;
      return (
        String(p.full_name || '').toLowerCase().includes(q) ||
        String(p.parcel_code || '').toLowerCase().includes(q) ||
        String(p.area || p.devotee_area || '').toLowerCase().includes(q) ||
        String(p.pin_code || '').toLowerCase().includes(q) ||
        String(p.full_address || '').toLowerCase().includes(q)
      );
    });
  }, [localParcels, draftStopIds, stopSearch]);

  const draftStops = useMemo(
    () =>
      draftStopIds
        .map((id) => parcelById.get(id))
        .filter(Boolean)
        .map((p) => ({ ...p, ...resolveCoords(p) })),
    [draftStopIds, parcelById, locationMap]
  );

  const draftTotalKm = useMemo(() => {
    let prev = TEMPLE;
    let sum = 0;
    for (const s of draftStops) {
      if (s.lat !== null && s.lng !== null) {
        sum += haversineKm(prev, { lat: s.lat, lng: s.lng });
        prev = { lat: s.lat, lng: s.lng };
      }
    }
    return Number(sum.toFixed(1));
  }, [draftStops]);

  const handleOptimizeDraftRoute = () => {
    const withCoords = [];
    const withoutCoords = [];
    for (const s of draftStops) {
      if (s.lat !== null && s.lng !== null) withCoords.push(s);
      else withoutCoords.push(s);
    }
    const ordered = [];
    let current = TEMPLE;
    const remaining = [...withCoords];
    while (remaining.length > 0) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < remaining.length; i += 1) {
        const d = haversineKm(current, { lat: remaining[i].lat, lng: remaining[i].lng });
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const [next] = remaining.splice(bestIdx, 1);
      ordered.push(next);
      current = { lat: next.lat, lng: next.lng };
    }
    setDraftStopIds([...ordered.map((s) => s.id), ...withoutCoords.map((s) => s.id)]);
  };

  const moveDraftStop = (index, dir) => {
    const nextIdx = index + dir;
    if (nextIdx < 0 || nextIdx >= draftStopIds.length) return;
    const copy = [...draftStopIds];
    [copy[index], copy[nextIdx]] = [copy[nextIdx], copy[index]];
    setDraftStopIds(copy);
  };

  const handleSubmitTrip = async (e) => {
    e.preventDefault();
    if (!tripName.trim() || draftStopIds.length === 0) return;
    setCreating(true);
    try {
      const created = await onCreateTrip({
        trip_name: tripName.trim(),
        trip_date: tripDate,
        volunteer_id: tripVolunteer || null,
        parcel_ids: draftStopIds,
        total_distance_km: draftTotalKm,
        notes: tripNotes,
      });
      setTripName('');
      setTripNotes('');
      setDraftStopIds([]);
      setBuilderOpen(false);
      onClearSelection?.();
      if (created?.id) setActiveTripId(created.id);
    } finally {
      setCreating(false);
    }
  };

  // Filtered trips list
  const filteredTrips = useMemo(() => {
    if (tripFilter === 'all') return trips;
    return trips.filter((t) => t.status === tripFilter);
  }, [trips, tripFilter]);

  const activeTrip = useMemo(
    () => trips.find((t) => t.id === activeTripId) || null,
    [trips, activeTripId]
  );

  // Stops belonging to the active trip, sorted by route_order
  const activeTripStops = useMemo(() => {
    if (!activeTrip) return [];
    return localParcels
      .filter((p) => Number(p.trip_id) === Number(activeTrip.id))
      .sort((a, b) => (Number(a.route_order) || 9999) - (Number(b.route_order) || 9999))
      .map((p) => ({ ...p, ...resolveCoords(p) }));
  }, [activeTrip, localParcels, locationMap]);

  const activeMapStops = useMemo(
    () => activeTripStops.filter((s) => s.lat !== null && s.lng !== null),
    [activeTripStops]
  );

  const activePolyline = useMemo(() => {
    if (activeMapStops.length === 0) return [];
    return [[TEMPLE.lat, TEMPLE.lng], ...activeMapStops.map((s) => [s.lat, s.lng])];
  }, [activeMapStops]);

  const googleRouteUrl = useMemo(
    () => buildGoogleMapsRouteUrl(activeMapStops),
    [activeMapStops]
  );

  const deliveredStopCount = activeTripStops.filter(
    (s) => parcelDisplayStatus(s) === 'Delivered'
  ).length;
  const pendingStopCount = activeTripStops.length - deliveredStopCount;

  return (
    <div className="space-y-5">
      {/* Top Bar: Trip Planner Header + Create New Trip Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
            <RouteIcon className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">
              Local Seva — Trip Plan &amp; Route Duty
            </h2>
            <p className="text-xs text-slate-500">
              Plan local delivery trips, start trip, call duty, navigate on Google Maps, mark delivery or pending &amp; complete trip.
            </p>
          </div>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => setBuilderOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            {builderOpen ? 'Close Trip Builder' : 'New Trip Plan'}
          </button>
        )}
      </div>

      {/* Trip Builder Drawer */}
      {builderOpen && canEdit && (
        <form
          onSubmit={handleSubmitTrip}
          className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-emerald-950">
              Create New Trip Plan ({draftStops.length} stop{draftStops.length === 1 ? '' : 's'} · {draftTotalKm} km)
            </h3>
            {draftStops.length > 1 && (
              <button
                type="button"
                onClick={handleOptimizeDraftRoute}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Optimize Route (Nearest First)
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-700">Trip Name *</span>
              <input
                type="text"
                required
                value={tripName}
                onChange={(e) => setTripName(e.target.value)}
                placeholder="e.g. Benachity Morning Route"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-700">Trip Date</span>
              <input
                type="date"
                value={tripDate}
                onChange={(e) => setTripDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-700">Assign Sevak</span>
              <select
                value={tripVolunteer}
                onChange={(e) => setTripVolunteer(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              >
                <option value="">Select Sevak (Optional)</option>
                {volunteers.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name || v.username}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-700">Notes</span>
              <input
                type="text"
                value={tripNotes}
                onChange={(e) => setTripNotes(e.target.value)}
                placeholder="Optional route instructions"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              />
            </label>
          </div>

          {/* Two columns: Selected Stops | Add Local Parcels */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">
                  Selected Trip Stops ({draftStops.length})
                </span>
                {draftStops.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDraftStopIds([])}
                    className="text-[11px] font-semibold text-rose-600 hover:underline"
                  >
                    Clear All
                  </button>
                )}
              </div>
              {draftStops.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  Add pending Local Seva parcels from the right panel to build your route.
                </p>
              ) : (
                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                  {draftStops.map((s, idx) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-bold text-white">
                            {idx + 1}
                          </span>
                          <span className="truncate">{s.full_name}</span>
                          <span className="text-[10px] font-mono text-slate-400">
                            {s.parcel_code}
                          </span>
                        </div>
                        <p className="truncate pl-6 text-[11px] text-slate-500">
                          {s.area || s.devotee_area || s.town_city || s.full_address || '—'}
                          {s.distKm !== null ? ` · ${s.distKm} km` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveDraftStop(idx, -1)}
                          disabled={idx === 0}
                          className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30"
                          title="Move Up"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveDraftStop(idx, 1)}
                          disabled={idx === draftStops.length - 1}
                          className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30"
                          title="Move Down"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDraftStopIds((prev) => prev.filter((id) => id !== s.id))
                          }
                          className="rounded p-1 text-rose-500 hover:bg-rose-50"
                          title="Remove Stop"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
              <div className="mb-2 flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={stopSearch}
                    onChange={(e) => setStopSearch(e.target.value)}
                    placeholder="Search pending local parcels by name, area, PIN..."
                    className="w-full rounded-lg border border-slate-200 py-1.5 pr-2.5 pl-8 text-xs focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {candidateParcels.slice(0, 40).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-2.5 py-1.5 text-xs hover:bg-emerald-50/40"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-slate-800">
                        {p.full_name}{' '}
                        <span className="font-mono text-[10px] text-slate-400">
                          {p.parcel_code}
                        </span>
                      </div>
                      <div className="truncate text-[11px] text-slate-500">
                        {p.area || p.devotee_area || p.town_city || '—'} ·{' '}
                        {p.pin_code || 'No PIN'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDraftStopIds((prev) => [...prev, p.id])}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                    >
                      <Plus className="h-3 w-3" />
                      Add
                    </button>
                  </div>
                ))}
                {candidateParcels.length === 0 && (
                  <p className="py-6 text-center text-xs text-slate-400">
                    No matching pending local parcels.
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setBuilderOpen(false)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating || draftStopIds.length === 0 || !tripName.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <RouteIcon className="h-3.5 w-3.5" />
              {creating ? 'Creating Trip...' : 'Create Trip Plan'}
            </button>
          </div>
        </form>
      )}

      {/* Main Split: Trip Plans Sidebar + Active Trip Execution */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Saved Trip Plans */}
        <div className="space-y-3 lg:col-span-4">
          <div className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/80">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Trip Plans ({filteredTrips.length})
              </span>
              <div className="flex gap-1">
                {['all', 'Planned', 'In Progress', 'Completed'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setTripFilter(st)}
                    className={`rounded-lg px-2 py-1 text-[10px] font-bold transition ${
                      tripFilter === st
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {st === 'all' ? 'All' : st}
                  </button>
                ))}
              </div>
            </div>

            {filteredTrips.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
                No trip plans yet. Click <strong>New Trip Plan</strong> to create one.
              </div>
            ) : (
              <div className="max-h-[65vh] space-y-2 overflow-y-auto pr-1">
                {filteredTrips.map((trip) => {
                  const isActive = activeTrip?.id === trip.id;
                  const total = Number(trip.stop_count || trip.total_stops || 0);
                  const done = Number(trip.delivered_count || 0);
                  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                  return (
                    <button
                      key={trip.id}
                      type="button"
                      onClick={() => setActiveTripId(trip.id)}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        isActive
                          ? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/30'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-extrabold text-slate-900">
                            {trip.trip_name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                            <span className="font-mono font-semibold">{trip.trip_code}</span>
                            <span>· {String(trip.trip_date || '').slice(0, 10)}</span>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${tripStatusBadge(
                            trip.status
                          )}`}
                        >
                          {trip.status}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600">
                        <span>{trip.volunteer_name || 'Unassigned Sevak'}</span>
                        <span className="font-semibold">
                          {done}/{total} delivered
                          {trip.total_distance_km ? ` · ${trip.total_distance_km} km` : ''}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Active Trip Execution (Start Trip, Call Duty, Navigation, Google Map, Marking, Complete Trip) */}
        <div className="space-y-4 lg:col-span-8">
          {!activeTrip ? (
            <div className="flex flex-col items-center justify-center rounded-2xl bg-white py-16 text-center shadow-sm ring-1 ring-slate-200/80">
              <RouteIcon className="h-10 w-10 text-slate-300" />
              <p className="mt-2 text-sm font-bold text-slate-700">Select or Create a Trip Plan</p>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Choose a trip plan on the left to start the trip, call devotees, open Google Maps navigation, and mark deliveries.
              </p>
            </div>
          ) : (
            <>
              {/* Active Trip Control Header */}
              <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-extrabold text-slate-900">
                        {activeTrip.trip_name}
                      </h3>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${tripStatusBadge(
                          activeTrip.status
                        )}`}
                      >
                        {activeTrip.status}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-700">
                        {activeTrip.trip_code}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        {String(activeTrip.trip_date || '').slice(0, 10)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <UserCheck className="h-3.5 w-3.5" />
                        {activeTrip.volunteer_name || 'Unassigned'}
                      </span>
                      <span>
                        <strong>{deliveredStopCount}</strong> Delivered ·{' '}
                        <strong>{pendingStopCount}</strong> Pending ({activeTripStops.length} total)
                      </span>
                    </div>
                  </div>

                  {/* Primary Trip Actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    {canEdit && activeTrip.status === 'Planned' && (
                      <button
                        type="button"
                        onClick={() => onUpdateTripStatus(activeTrip, 'In Progress')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Start Trip
                      </button>
                    )}

                    {googleRouteUrl && (
                      <a
                        href={googleRouteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-800 hover:bg-sky-100"
                      >
                        <MapIcon className="h-3.5 w-3.5" />
                        View Route on Google Map
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}

                    {canEdit && activeTrip.status !== 'Completed' && (
                      <button
                        type="button"
                        onClick={() => onUpdateTripStatus(activeTrip, 'Completed')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Complete Trip
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Interactive Route Map */}
              {activeMapStops.length > 0 && (
                <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
                  <div className="h-60 w-full">
                    <MapContainer
                      center={[TEMPLE.lat, TEMPLE.lng]}
                      zoom={12}
                      style={{ height: '100%', width: '100%' }}
                      scrollWheelZoom={false}
                    >
                      <TileLayer
                        attribution="&copy; OpenStreetMap"
                        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                      />
                      <FitTripBounds stops={activeMapStops} />
                      <Marker position={[TEMPLE.lat, TEMPLE.lng]} icon={templeIcon}>
                        <Popup>{TEMPLE.label}</Popup>
                      </Marker>
                      {activeMapStops.map((s, idx) => (
                        <Marker
                          key={s.id}
                          position={[s.lat, s.lng]}
                          icon={numberedIcon(idx + 1, parcelDisplayStatus(s) === 'Delivered')}
                        >
                          <Popup>
                            <div className="text-xs">
                              <strong>
                                #{idx + 1} {s.full_name}
                              </strong>
                              <div>{s.parcel_code}</div>
                              <div>{s.full_address || s.area || ''}</div>
                            </div>
                          </Popup>
                        </Marker>
                      ))}
                      {activePolyline.length > 1 && (
                        <Polyline
                          positions={activePolyline}
                          pathOptions={{ color: '#4f46e5', weight: 3, dashArray: '6 6' }}
                        />
                      )}
                    </MapContainer>
                  </div>
                </div>
              )}

              {/* Trip Stops: Call Duty, Navigation, Delivery / Pending Marking */}
              <div className="space-y-2.5">
                {activeTripStops.length === 0 ? (
                  <div className="rounded-2xl bg-white p-8 text-center text-xs text-slate-500 ring-1 ring-slate-200/80">
                    No parcels are currently linked to this trip.
                  </div>
                ) : (
                  activeTripStops.map((stop, idx) => {
                    const displaySt = parcelDisplayStatus(stop);
                    const isDelivered = displaySt === 'Delivered';
                    const isFailed = displaySt === 'Failed' || displaySt === 'Rejected';
                    const navUrl = buildGoogleMapsNavigationUrl(stop);
                    const phoneDigits = String(stop.contact_no || '').replace(/\D/g, '');

                    return (
                      <div
                        key={stop.id}
                        className={`rounded-2xl border bg-white p-4 shadow-sm transition ${
                          isDelivered
                            ? 'border-emerald-200 bg-emerald-50/30'
                            : isFailed
                            ? 'border-rose-200 bg-rose-50/30'
                            : 'border-slate-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <span
                              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold text-white ${
                                isDelivered ? 'bg-emerald-600' : 'bg-indigo-600'
                              }`}
                            >
                              #{idx + 1}
                            </span>
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-slate-900">
                                  {stop.full_name}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                                  {stop.parcel_code}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${stopStatusBadge(
                                    displaySt
                                  )}`}
                                >
                                  {displaySt}
                                </span>
                              </div>
                              <p className="mt-1 flex items-start gap-1 text-xs text-slate-600">
                                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                                <span>
                                  {stop.full_address || stop.address || 'No address'}
                                  {stop.area || stop.devotee_area
                                    ? ` · ${stop.area || stop.devotee_area}`
                                    : ''}
                                  {stop.pin_code ? ` (${stop.pin_code})` : ''}
                                  {stop.distKm !== null ? ` · ${stop.distKm} km` : ''}
                                </span>
                              </p>
                              {stop.contact_no && (
                                <p className="mt-0.5 text-xs font-semibold text-slate-700">
                                  Phone: {stop.contact_no}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Stop Duty Action Buttons */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {/* Call Duty */}
                            {phoneDigits && (
                              <a
                                href={`tel:${phoneDigits}`}
                                className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100"
                                title="Dial Phone"
                              >
                                <Phone className="h-3.5 w-3.5" />
                                Call
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => onCallStop(stop)}
                              className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                            >
                              <PhoneCall className="h-3.5 w-3.5" />
                              Call Duty
                            </button>

                            {/* Navigation */}
                            {navUrl && (
                              <a
                                href={navUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-xs font-bold text-violet-700 hover:bg-violet-100"
                              >
                                <Navigation className="h-3.5 w-3.5" />
                                Navigation
                              </a>
                            )}

                            {/* Delivery / Pending Marking */}
                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  disabled={isDelivered}
                                  onClick={() => onUpdateParcelStatus(stop, 'Delivered')}
                                  className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition ${
                                    isDelivered
                                      ? 'bg-emerald-600 text-white opacity-75'
                                      : 'border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white'
                                  }`}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Delivered
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateParcelStatus(
                                      stop,
                                      parcelStatusForStorage('Pending', 'self_delivery')
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition ${
                                    displaySt === 'Pending'
                                      ? 'bg-amber-500 text-white'
                                      : 'border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-500 hover:text-white'
                                  }`}
                                >
                                  <Clock className="h-3.5 w-3.5" />
                                  Pending
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onUpdateParcelStatus(stop, 'Failed')}
                                  className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition ${
                                    isFailed
                                      ? 'bg-rose-600 text-white'
                                      : 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-600 hover:text-white'
                                  }`}
                                  title="Mark Failed"
                                >
                                  <AlertTriangle className="h-3.5 w-3.5" />
                                  Failed
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
