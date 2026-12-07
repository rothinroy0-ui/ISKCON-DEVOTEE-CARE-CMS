import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Route as RouteIcon,
  Calendar,
  Users,
  Play,
  CheckCircle2,
  Sparkles,
  Trash2,
  ArrowUp,
  ArrowDown,
  Navigation,
  MapPin,
  Phone,
  AlertTriangle,
  Loader2,
  UserMinus,
} from 'lucide-react';
import { apiRequest } from '../../api';
import { useToast } from '../Toast';
import { useConfirm } from '../ConfirmModal';
import DeliveryMap from './DeliveryMap';
import LocationFixModal from './LocationFixModal';

function tripBadge(status) {
  if (status === 'Completed') return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  if (status === 'In Progress') return 'bg-blue-50 text-blue-700 ring-blue-200';
  return 'bg-amber-50 text-amber-800 ring-amber-200';
}

function memberBadge(status) {
  if (status === 'Delivered') return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  if (status === 'Not Delivered') return 'bg-rose-50 text-rose-700 ring-rose-200';
  return 'bg-amber-50 text-amber-800 ring-amber-200';
}

function formatKm(meters) {
  return `${((Number(meters) || 0) / 1000).toFixed(1)} km`;
}

function formatDuration(seconds) {
  const s = Number(seconds) || 0;
  if (s <= 0) return '0 min';
  const mins = Math.max(1, Math.round(s / 60));
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

function buildNavUrl(member) {
  const hasCoords =
    Number.isFinite(Number(member.latitude)) &&
    Number.isFinite(Number(member.longitude)) &&
    !(Number(member.latitude) === 0 && Number(member.longitude) === 0);
  const dest = hasCoords
    ? `${member.latitude},${member.longitude}`
    : encodeURIComponent([member.address, member.city, 'India'].filter(Boolean).join(', '));
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`;
}

export default function SmartTripsView({ selectedTripId = null, onSelectTripId }) {
  const toast = useToast();
  const confirm = useConfirm();

  const [trips, setTrips] = useState([]);
  const [tripDetail, setTripDetail] = useState(null); // { trip, members }
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [busy, setBusy] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [fixingMember, setFixingMember] = useState(null);

  const loadTrips = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await apiRequest('/api/smart-delivery/trips');
      const list = res.trips || [];
      setTrips(list);
      return list;
    } catch (err) {
      toast.error(err.message || 'Failed to load trips');
      return [];
    } finally {
      setLoadingList(false);
    }
  }, [toast]);

  const loadTripDetail = useCallback(
    async (tripId) => {
      if (!tripId) {
        setTripDetail(null);
        return;
      }
      setLoadingDetail(true);
      try {
        const res = await apiRequest(`/api/smart-delivery/trips/${tripId}`);
        setTripDetail(res);
      } catch (err) {
        toast.error(err.message || 'Failed to load trip details');
      } finally {
        setLoadingDetail(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    loadTrips().then((list) => {
      const targetId =
        selectedTripId && list.some((t) => t.id === Number(selectedTripId))
          ? Number(selectedTripId)
          : list[0]?.id || null;
      if (targetId) {
        onSelectTripId?.(targetId);
        loadTripDetail(targetId);
      }
    });
  }, []);

  useEffect(() => {
    if (selectedTripId && Number(selectedTripId) !== tripDetail?.trip?.id) {
      loadTripDetail(Number(selectedTripId));
    }
  }, [selectedTripId]);

  const filteredTrips = useMemo(() => {
    if (statusFilter === 'all') return trips;
    return trips.filter((t) => t.status === statusFilter);
  }, [trips, statusFilter]);

  const handleTripStatus = async (status) => {
    if (!tripDetail?.trip) return;
    setBusy(`status-${status}`);
    try {
      const res = await apiRequest(`/api/smart-delivery/trips/${tripDetail.trip.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setTripDetail(res);
      await loadTrips();
      toast.success(`Trip marked as ${status}.`);
    } catch (err) {
      toast.error(err.message || 'Failed to update trip status');
    } finally {
      setBusy('');
    }
  };

  const handleOptimizeTrip = async () => {
    if (!tripDetail?.trip) return;
    setBusy('optimize');
    try {
      const res = await apiRequest(
        `/api/smart-delivery/trips/${tripDetail.trip.id}/optimize`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setTripDetail(res);
      await loadTrips();
      toast.success('Visit sequence re-optimized!');
    } catch (err) {
      toast.error(err.message || 'Optimization failed');
    } finally {
      setBusy('');
    }
  };

  const handleMoveMember = async (index, dir) => {
    if (!tripDetail?.members) return;
    const nextIdx = index + dir;
    if (nextIdx < 0 || nextIdx >= tripDetail.members.length) return;
    const copy = [...tripDetail.members];
    [copy[index], copy[nextIdx]] = [copy[nextIdx], copy[index]];

    setBusy('reorder');
    try {
      const res = await apiRequest(
        `/api/smart-delivery/trips/${tripDetail.trip.id}/reorder`,
        {
          method: 'POST',
          body: JSON.stringify({ orderedMemberIds: copy.map((m) => m.id) }),
        }
      );
      setTripDetail(res);
    } catch (err) {
      toast.error(err.message || 'Reorder failed');
    } finally {
      setBusy('');
    }
  };

  const handleMemberDeliveryStatus = async (member, delivery_status) => {
    if (!tripDetail?.trip) return;
    setBusy(`member-${member.id}`);
    try {
      const res = await apiRequest(
        `/api/smart-delivery/trips/${tripDetail.trip.id}/devotees/${member.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ delivery_status }),
        }
      );
      setTripDetail(res);
      await loadTrips();
      toast.success(`${member.devotee_name} marked ${delivery_status}.`);
    } catch (err) {
      toast.error(err.message || 'Status update failed');
    } finally {
      setBusy('');
    }
  };

  const handleRemoveMember = async (member) => {
    if (!tripDetail?.trip) return;
    const ok = await confirm({
      title: 'Remove Devotee from Trip?',
      message: `Remove ${member.devotee_name} from trip ${tripDetail.trip.trip_code}? Original records in Local Seva and the Devotee Directory will NOT be deleted.`,
      confirmText: 'Remove from Trip',
      variant: 'danger',
    });
    if (!ok) return;

    setBusy(`rem-${member.id}`);
    try {
      const res = await apiRequest(
        `/api/smart-delivery/trips/${tripDetail.trip.id}/devotees/${member.id}`,
        { method: 'DELETE' }
      );
      setTripDetail(res);
      await loadTrips();
      toast.info(`Removed ${member.devotee_name} from trip.`);
    } catch (err) {
      toast.error(err.message || 'Failed to remove devotee');
    } finally {
      setBusy('');
    }
  };

  const handleDeleteTrip = async () => {
    if (!tripDetail?.trip) return;
    const target = tripDetail.trip;
    const ok = await confirm({
      title: `Delete Trip ${target.trip_code}?`,
      message: `Are you sure you want to delete "${target.trip_name}"? Original records in Local Seva and the Devotee Directory will remain completely safe.`,
      confirmText: 'Delete Trip',
      variant: 'danger',
    });
    if (!ok) return;

    setBusy('delete-trip');
    try {
      await apiRequest(`/api/smart-delivery/trips/${target.id}`, {
        method: 'DELETE',
      });
      toast.info(`Trip ${target.trip_code} deleted.`);
      const list = await loadTrips();
      const nextId = list[0]?.id || null;
      onSelectTripId?.(nextId);
      await loadTripDetail(nextId);
    } catch (err) {
      toast.error(err.message || 'Failed to delete trip');
    } finally {
      setBusy('');
    }
  };

  const handleSaveFixedLocation = async (coordsPayload) => {
    if (!fixingMember || !tripDetail?.trip) return;
    const res = await apiRequest(
      `/api/smart-delivery/trips/${tripDetail.trip.id}/devotees/${fixingMember.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(coordsPayload),
      }
    );
    setTripDetail(res);
    toast.success(`Location corrected for ${fixingMember.devotee_name}.`);
  };

  const trip = tripDetail?.trip || null;
  const members = tripDetail?.members || [];

  const mapStops = useMemo(
    () =>
      members.map((m) => ({
        ...m,
        status:
          m.delivery_status === 'Delivered'
            ? 'delivered'
            : m.delivery_status === 'Not Delivered'
            ? 'skipped'
            : 'pending',
        parcel_details: m.parcel_category || 'Home Delivery',
        parcel_count: 1,
      })),
    [members]
  );

  const missingCoordsCount = members.filter(
    (m) =>
      !Number.isFinite(Number(m.latitude)) ||
      !Number.isFinite(Number(m.longitude)) ||
      (Number(m.latitude) === 0 && Number(m.longitude) === 0)
  ).length;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left Sidebar: Saved Trips */}
      <div className="space-y-3 lg:col-span-4">
        <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
              Smart Delivery Trips ({filteredTrips.length})
            </h3>
            <div className="flex flex-wrap gap-1">
              {['all', 'Planned', 'In Progress', 'Completed'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                    statusFilter === st
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st === 'all' ? 'All' : st}
                </button>
              ))}
            </div>
          </div>

          {loadingList ? (
            <div className="flex items-center justify-center py-10 text-xs text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading trips...
            </div>
          ) : filteredTrips.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
              No trips yet. Select devotees in the <strong>Transferred Devotees</strong> tab and click <strong>Create New Trip</strong>.
            </div>
          ) : (
            <div className="max-h-[68vh] space-y-2 overflow-y-auto pr-1">
              {filteredTrips.map((t) => {
                const isSelected = trip?.id === t.id;
                const total = Number(t.member_count ?? t.total_devotees ?? 0);
                const done = Number(t.delivered_count || 0);
                const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      onSelectTripId?.(t.id);
                      loadTripDetail(t.id);
                    }}
                    className={`w-full rounded-2xl border p-3.5 text-left transition ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-600/20'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-extrabold text-slate-900">
                          {t.trip_name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                          <span className="font-mono font-bold text-slate-700">
                            {t.trip_code}
                          </span>
                          <span>· {String(t.trip_date || '').slice(0, 10)}</span>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${tripBadge(
                          t.status
                        )}`}
                      >
                        {t.status}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600">
                      <span>{total} devotee(s)</span>
                      <span className="font-semibold">
                        {done}/{total} delivered · {formatKm(t.total_distance_m)}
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

      {/* Right Panel: Trip Details Screen */}
      <div className="space-y-4 lg:col-span-8">
        {loadingDetail ? (
          <div className="flex items-center justify-center rounded-3xl bg-white py-20 text-xs text-slate-500 shadow-sm ring-1 ring-slate-200/80">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-600" />
            Loading Trip Details...
          </div>
        ) : !trip ? (
          <div className="rounded-3xl bg-white py-16 text-center shadow-sm ring-1 ring-slate-200/80">
            <RouteIcon className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-2 text-sm font-extrabold text-slate-800">
              Select a Trip to View Route &amp; Details
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Choose a trip from the left or create a new trip from the Transferred Devotees Dashboard.
            </p>
          </div>
        ) : (
          <>
            {/* Trip Details Header Card */}
            <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-extrabold text-slate-800">
                      {trip.trip_code}
                    </span>
                    <h2 className="text-lg font-black text-slate-900">{trip.trip_name}</h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${tripBadge(
                        trip.status
                      )}`}
                    >
                      {trip.status}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" />
                      Trip Date: <strong>{String(trip.trip_date || '').slice(0, 10)}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5 text-slate-400" />
                      Total Devotees: <strong>{members.length}</strong>
                    </span>
                    <span>
                      Route: <strong>{formatKm(trip.total_distance_m)}</strong> ·{' '}
                      <strong>{formatDuration(trip.total_duration_s)}</strong>
                    </span>
                  </div>
                  {trip.notes && (
                    <p className="mt-1.5 text-xs text-slate-500">Notes: {trip.notes}</p>
                  )}
                </div>

                {/* Start Trip, Complete Trip, Re-Optimize, Delete Trip */}
                <div className="flex flex-wrap items-center gap-2">
                  {trip.status === 'Planned' && (
                    <button
                      type="button"
                      disabled={busy === 'status-In Progress'}
                      onClick={() => handleTripStatus('In Progress')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-blue-700"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Start Trip
                    </button>
                  )}
                  {trip.status !== 'Completed' && (
                    <button
                      type="button"
                      disabled={busy === 'status-Completed'}
                      onClick={() => handleTripStatus('Completed')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Complete Trip
                    </button>
                  )}
                  {members.length > 1 && (
                    <button
                      type="button"
                      disabled={busy === 'optimize'}
                      onClick={handleOptimizeTrip}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Optimize Route
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy === 'delete-trip'}
                    onClick={handleDeleteTrip}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Trip
                  </button>
                </div>
              </div>

              {missingCoordsCount > 0 && (
                <div className="mt-4 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    {missingCoordsCount} devotee address(es) could not be geocoded automatically. Use <strong>Fix Location</strong> below to place their exact pin manually on the map.
                  </span>
                </div>
              )}
            </div>

            {/* Interactive Map */}
            <DeliveryMap
              session={{
                id: trip.id,
                start_lat: 23.5784335,
                start_lng: 87.296964,
                start_label: 'ISKCON Durgapur Temple',
              }}
              stops={mapStops}
              routeGeometry={trip.route_geometry || []}
              onNavigateStop={(stop) => window.open(buildNavUrl(stop), '_blank', 'noopener')}
              heightClass="h-[340px]"
            />

            {/* Optimized Visit Sequence Table */}
            <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Optimized Visit Sequence ({members.length} Stops)
                </h3>
                <span className="text-[11px] text-slate-500">
                  Use arrows to manually reorder if required
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase text-slate-500">
                      <th className="px-3 py-2.5">Seq</th>
                      <th className="px-3 py-2.5">Devotee Name</th>
                      <th className="px-3 py-2.5">Phone</th>
                      <th className="px-3 py-2.5">Complete Address</th>
                      <th className="px-3 py-2.5">Leg</th>
                      <th className="px-3 py-2.5">Delivery Status</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {members.map((m, idx) => {
                      const hasCoords =
                        Number.isFinite(Number(m.latitude)) &&
                        Number.isFinite(Number(m.longitude)) &&
                        !(Number(m.latitude) === 0 && Number(m.longitude) === 0);

                      return (
                        <tr key={m.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-1">
                              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-extrabold text-white">
                                {m.sequence_order || idx + 1}
                              </span>
                              <button
                                type="button"
                                disabled={idx === 0 || busy === 'reorder'}
                                onClick={() => handleMoveMember(idx, -1)}
                                className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-25"
                                title="Move Up"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === members.length - 1 || busy === 'reorder'}
                                onClick={() => handleMoveMember(idx, 1)}
                                className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-25"
                                title="Move Down"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="font-extrabold text-slate-900">
                              {m.devotee_name}
                            </div>
                            {m.parcel_code && (
                              <div className="font-mono text-[10px] text-slate-400">
                                {m.parcel_code}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            {m.phone ? (
                              <a
                                href={`tel:${String(m.phone).replace(/\D/g, '')}`}
                                className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
                              >
                                <Phone className="h-3 w-3" />
                                {m.phone}
                              </a>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="max-w-[230px] px-3 py-3 text-slate-700">
                            <div>{m.address}</div>
                            <button
                              type="button"
                              onClick={() => setFixingMember(m)}
                              className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${
                                hasCoords
                                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100'
                                  : 'bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100'
                              }`}
                            >
                              <MapPin className="h-2.5 w-2.5" />
                              {hasCoords ? 'Edit Pin' : 'Fix Location'}
                            </button>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-slate-600">
                            {m.distance_from_prev_m > 0
                              ? `${formatKm(m.distance_from_prev_m)} · ${formatDuration(
                                  m.duration_from_prev_s
                                )}`
                              : '—'}
                          </td>
                          <td className="px-3 py-3">
                            <select
                              value={m.delivery_status}
                              disabled={busy === `member-${m.id}`}
                              onChange={(e) => handleMemberDeliveryStatus(m, e.target.value)}
                              className={`rounded-xl px-2.5 py-1.5 text-xs font-bold ring-1 focus:outline-none ${memberBadge(
                                m.delivery_status
                              )}`}
                            >
                              <option value="Pending">Pending</option>
                              <option value="Delivered">Delivered</option>
                              <option value="Not Delivered">Not Delivered</option>
                            </select>
                          </td>
                          <td className="px-3 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <a
                                href={buildNavUrl(m)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                              >
                                <Navigation className="h-3 w-3" />
                                Navigate
                              </a>
                              <button
                                type="button"
                                disabled={busy === `rem-${m.id}`}
                                onClick={() => handleRemoveMember(m)}
                                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                                title="Remove devotee from this trip"
                              >
                                <UserMinus className="h-3 w-3" />
                                Remove
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Fix Location Modal */}
      <LocationFixModal
        open={Boolean(fixingMember)}
        record={fixingMember}
        onClose={() => setFixingMember(null)}
        onSave={handleSaveFixedLocation}
      />
    </div>
  );
}
