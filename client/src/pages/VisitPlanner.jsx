import React, { useEffect, useMemo, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Search,
  MapPin,
  Phone,
  Route as RouteIcon,
  Navigation,
  FileDown,
  FileSpreadsheet,
  CheckCircle2,
  Clock,
  PackageCheck,
  Loader2,
  ListOrdered,
  Users,
  X,
  Map as MapIcon,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { hasPermission } from '../utils/permissions';

const TEMPLE = {
  lat: 23.5350475,
  lng: 87.3380425,
  label: 'ISKCON Durgapur (Start)',
};

const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending', Icon: Clock, className: 'bg-amber-50 text-amber-700 ring-amber-200' },
  { value: 'visited', label: 'Visited', Icon: CheckCircle2, className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  { value: 'delivered', label: 'Parcel Delivered', Icon: PackageCheck, className: 'bg-indigo-50 text-indigo-700 ring-indigo-200' },
];

function statusMeta(value) {
  return STATUS_OPTIONS.find((s) => s.value === value) || STATUS_OPTIONS[0];
}

function numberedIcon(number, active = false) {
  const bg = active ? '#059669' : '#4f46e5';
  return L.divIcon({
    className: '',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:${bg};color:#fff;font-size:12px;font-weight:700;border:2px solid #fff;box-shadow:0 1px 4px rgba(15,23,42,.35)">${number}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

const templeIcon = L.divIcon({
  className: '',
  html: `<div style="display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:10px;background:#b91c1c;color:#fff;font-size:15px;border:2px solid #fff;box-shadow:0 1px 5px rgba(15,23,42,.4)">★</div>`,
  iconSize: [32, 32],
  iconAnchor: [16, 16],
});

function haversineKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function optimizeOrder(points, start) {
  const remaining = [...points];
  const ordered = [];
  let current = start;

  while (remaining.length > 0) {
    let bestIndex = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < remaining.length; i += 1) {
      const distance = haversineKm(current, remaining[i]);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }
    const next = remaining.splice(bestIndex, 1)[0];
    ordered.push({ ...next, legKm: bestDistance });
    current = next;
  }

  // 2-opt improvement on the open path (fixed start).
  let improved = true;
  let guard = 0;
  while (improved && guard < 40) {
    improved = false;
    guard += 1;
    for (let i = 0; i < ordered.length - 1; i += 1) {
      for (let j = i + 1; j < ordered.length; j += 1) {
        const prev = i === 0 ? start : ordered[i - 1];
        const next = ordered[j + 1];
        const before =
          haversineKm(prev, ordered[i]) + (next ? haversineKm(ordered[j], next) : 0);
        const after =
          haversineKm(prev, ordered[j]) + (next ? haversineKm(ordered[i], next) : 0);
        if (after + 1e-9 < before) {
          const segment = ordered.slice(i, j + 1).reverse();
          ordered.splice(i, segment.length, ...segment);
          improved = true;
        }
      }
    }
  }

  let previous = start;
  let totalKm = 0;
  ordered.forEach((stop) => {
    stop.legKm = haversineKm(previous, stop);
    totalKm += stop.legKm;
    previous = stop;
  });

  return { ordered, totalKm };
}

function FitBounds({ stops }) {
  const map = useMap();
  // Only refit when the set of pins actually changes, not on every render
  // (otherwise typing in the search box or changing a status would snap the
  // map back and fight the user's pan/zoom).
  const signature = stops
    .map((stop) => `${stop.id}:${Number(stop.lat).toFixed(5)},${Number(stop.lng).toFixed(5)}`)
    .join('|');

  useEffect(() => {
    if (!stops.length) {
      map.setView([TEMPLE.lat, TEMPLE.lng], 12);
      return;
    }
    const points = [
      [TEMPLE.lat, TEMPLE.lng],
      ...stops.map((s) => [s.lat, s.lng]),
    ];
    map.fitBounds(points, { padding: [36, 36], maxZoom: 15 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, map]);
  return null;
}

function formatKm(value) {
  if (!Number.isFinite(value)) return '—';
  return `${value.toFixed(1)} km`;
}

function fullAddress(devotee) {
  const address = String(devotee.full_address || devotee.address || '').trim();
  const city = String(devotee.town_city || devotee.city || '').trim();
  if (address && city && !address.toLowerCase().includes(city.toLowerCase())) {
    return `${address}, ${city}`;
  }
  return address || city || 'No address on file';
}

export default function VisitPlanner({ user }) {
  const toast = useToast();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [candidates, setCandidates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(() => new Map());
  const [locations, setLocations] = useState({});
  const [route, setRoute] = useState([]);
  const [totalKm, setTotalKm] = useState(0);
  const [statuses, setStatuses] = useState({});
  const [locating, setLocating] = useState(false);
  const [attemptedLocate, setAttemptedLocate] = useState(false);
  const [error, setError] = useState('');

  const canEditStatus =
    hasPermission(user, 'devotees_edit') || hasPermission(user, 'parcels');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({
          search: debouncedSearch,
          sort: 'devotee_id',
          limit: '300',
        });
        const res = await apiRequest(`/api/devotees?${params.toString()}`, {
          cache: !debouncedSearch,
        });
        if (!cancelled) setCandidates(res.devotees || []);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to load devotees');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch]);

  useEffect(() => {
    apiRequest('/api/devotees/visit-planner/statuses')
      .then((res) => {
        const map = {};
        (res.statuses || []).forEach((row) => {
          map[row.devotee_id] = row.status;
        });
        setStatuses(map);
      })
      .catch(() => {});
  }, []);

  const selectedList = useMemo(() => [...selected.values()], [selected]);
  const orderedStops = route.length ? route : selectedList;
  const locatedCount = selectedList.filter((d) => locations[d.id]).length;

  const toggleSelected = (devotee) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(devotee.id)) next.delete(devotee.id);
      else next.set(devotee.id, devotee);
      return next;
    });
    setRoute([]);
    setTotalKm(0);
    setAttemptedLocate(false);
  };

  const selectFirst = (count) => {
    setSelected((prev) => {
      const next = new Map(prev);
      for (const devotee of candidates) {
        if (next.size >= count) break;
        if (!next.has(devotee.id)) next.set(devotee.id, devotee);
      }
      return next;
    });
    setRoute([]);
    setTotalKm(0);
    setAttemptedLocate(false);
  };

  const clearSelection = () => {
    setSelected(new Map());
    setRoute([]);
    setTotalKm(0);
    setAttemptedLocate(false);
  };

  const locateAndOptimize = async () => {
    if (selected.size === 0) {
      toast.error('Select at least one devotee first.');
      return;
    }
    setLocating(true);
    setError('');
    setAttemptedLocate(true);
    try {
      const ids = [...selected.keys()];
      const res = await apiRequest('/api/devotees/visit-planner/locations', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      });

      const nextLocations = { ...locations };
      (res.locations || []).forEach((row) => {
        nextLocations[row.devotee_id] = row;
      });
      setLocations(nextLocations);

      const points = selectedList
        .map((devotee) => {
          const location = nextLocations[devotee.id];
          if (!location) return null;
          return {
            ...devotee,
            lat: Number(location.latitude),
            lng: Number(location.longitude),
            geocoded_as: location.display_name,
          };
        })
        .filter((point) => point && Number.isFinite(point.lat) && Number.isFinite(point.lng));

      if (points.length === 0) {
        setRoute([]);
        setTotalKm(0);
        setError(
          'None of the selected addresses could be located. Add a full address or town to the devotee record and try again.'
        );
        return;
      }

      const { ordered, totalKm: distance } = optimizeOrder(points, TEMPLE);
      setRoute(ordered);
      setTotalKm(distance);

      if (points.length < selectedList.length) {
        toast.success(
          `Route ready for ${points.length} devotees. ${selectedList.length - points.length} address(es) could not be located.`
        );
      } else {
        toast.success(`Route optimized for ${points.length} devotees.`);
      }
    } catch (err) {
      setError(err.message || 'Failed to locate addresses');
    } finally {
      setLocating(false);
    }
  };

  const updateStatus = async (devoteeId, status) => {
    if (!canEditStatus) return;
    const previous = statuses[devoteeId] || 'pending';
    setStatuses((prev) => ({ ...prev, [devoteeId]: status }));
    try {
      await apiRequest(`/api/devotees/visit-planner/statuses/${devoteeId}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
    } catch (err) {
      setStatuses((prev) => ({ ...prev, [devoteeId]: previous }));
      toast.error(err.message || 'Failed to update visit status');
    }
  };

  const navigationUrl = (stop, index) => {
    const origin = index === 0 ? TEMPLE : route[index - 1];
    return `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${stop.lat},${stop.lng}&travelmode=driving`;
  };

  const fullRouteUrl = () => {
    if (!route.length) return null;
    // Google Maps directions links accept at most nine waypoints, so a longer
    // route is opened as the first ten stops; every stop still has its own
    // Navigate link for step-by-step travel.
    const capped = route.slice(0, 10);
    const origin = `${TEMPLE.lat},${TEMPLE.lng}`;
    const destination = `${capped[capped.length - 1].lat},${capped[capped.length - 1].lng}`;
    const waypoints = capped
      .slice(0, -1)
      .map((stop) => `${stop.lat},${stop.lng}`)
      .join('|');
    return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}${
      waypoints ? `&waypoints=${waypoints}` : ''
    }&travelmode=driving`;
  };

  const fullRouteCapped = route.length > 10;

  const exportRows = () =>
    orderedStops.map((stop, index) => ({
      order: index + 1,
      name: stop.full_name || '',
      devotee_id: stop.devotee_id || '',
      phone: stop.contact_no || stop.phone || '',
      address: fullAddress(stop),
      status: statusMeta(statuses[stop.id]).label,
      distance_km: stop.legKm ? stop.legKm.toFixed(1) : '',
    }));

  const exportPdf = async () => {
    if (!orderedStops.length) {
      toast.error('Select devotees to export.');
      return;
    }
    const [{ jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ]);
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 28;
    const maroon = [153, 27, 27];
    const slate900 = [15, 23, 42];
    const slate500 = [100, 116, 139];

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(...maroon);
    doc.text('ISKCON Durgapur — Visit Plan', margin, 36);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...slate500);
    doc.text(
      `${orderedStops.length} devotee${orderedStops.length === 1 ? '' : 's'} · Total route ${formatKm(totalKm)} · Generated ${new Date().toLocaleString()}`,
      margin,
      51
    );
    doc.setDrawColor(...maroon);
    doc.setLineWidth(1.2);
    doc.line(margin, 60, pageWidth - margin, 60);

    autoTable(doc, {
      startY: 70,
      head: [['#', 'DEVOTEE', 'DEVOTEE ID', 'PHONE', 'ADDRESS', 'STATUS', 'LEG (KM)']],
      body: exportRows().map((row) => [
        String(row.order),
        row.name,
        row.devotee_id,
        row.phone,
        row.address,
        row.status,
        row.distance_km,
      ]),
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8,
        cellPadding: { top: 5, right: 6, bottom: 5, left: 6 },
        textColor: slate900,
        lineColor: [203, 213, 225],
        lineWidth: 0.5,
        valign: 'middle',
        overflow: 'linebreak',
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: slate900,
        fontStyle: 'bold',
        fontSize: 8,
        halign: 'center',
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: 26, halign: 'center' },
        1: { cellWidth: 130 },
        2: { cellWidth: 96 },
        3: { cellWidth: 70 },
        4: { cellWidth: 220 },
        5: { cellWidth: 80, halign: 'center' },
        6: { cellWidth: 48, halign: 'center' },
      },
      margin: { left: margin, right: margin, bottom: 36 },
    });

    const date = new Date().toISOString().slice(0, 10);
    doc.save(`ISKCON_Durgapur_Visit_Plan_${date}.pdf`);
  };

  const exportExcel = async () => {
    if (!orderedStops.length) {
      toast.error('Select devotees to export.');
      return;
    }
    const XLSX = await import('xlsx');
    const worksheet = XLSX.utils.json_to_sheet(
      exportRows().map((row) => ({
        'S.No': row.order,
        'Devotee Name': row.name,
        'Devotee ID': row.devotee_id,
        Phone: row.phone,
        Address: row.address,
        Status: row.status,
        'Leg Distance (km)': row.distance_km,
      }))
    );
    worksheet['!cols'] = [
      { wch: 6 },
      { wch: 28 },
      { wch: 18 },
      { wch: 14 },
      { wch: 46 },
      { wch: 16 },
      { wch: 16 },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Visit Plan');
    const date = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `ISKCON_Durgapur_Visit_Plan_${date}.xlsx`);
  };

  const mapStops = route.length
    ? route
    : selectedList
        .map((devotee) => {
          const location = locations[devotee.id];
          if (!location) return null;
          return {
            ...devotee,
            lat: Number(location.latitude),
            lng: Number(location.longitude),
          };
        })
        .filter(Boolean);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-indigo-50 p-3 text-indigo-600">
            <RouteIcon className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-slate-900">Visit Planner</h3>
            <p className="text-xs text-slate-500">
              Select devotees, locate their addresses, optimise the route and track visits.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl bg-slate-50 px-4 py-2 ring-1 ring-slate-200/70">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Selected</p>
            <p className="text-xl font-bold text-slate-900">{selected.size}</p>
          </div>
          <div className="rounded-xl bg-slate-50 px-4 py-2 ring-1 ring-slate-200/70">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Located</p>
            <p className="text-xl font-bold text-indigo-700">{locatedCount}</p>
          </div>
          <div className="rounded-xl bg-slate-50 px-4 py-2 ring-1 ring-slate-200/70">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Route</p>
            <p className="text-xl font-bold text-emerald-700">{formatKm(totalKm)}</p>
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or Devotee ID..."
            className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
        </div>

        <div className="flex items-center gap-1.5">
          {[10, 20, 50].map((count) => (
            <button
              key={count}
              type="button"
              onClick={() => selectFirst(count)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Select {count}
            </button>
          ))}
          <button
            type="button"
            onClick={clearSelection}
            disabled={selected.size === 0}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
          >
            Clear
          </button>
        </div>

        <button
          type="button"
          onClick={locateAndOptimize}
          disabled={locating || selected.size === 0}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
        >
          {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <ListOrdered className="h-4 w-4" />}
          {locating ? 'Locating addresses...' : 'Locate & Optimize'}
        </button>

        {route.length > 0 && (
          <a
            href={fullRouteUrl()}
            target="_blank"
            rel="noreferrer"
            title={
              fullRouteCapped
                ? 'Google Maps accepts 10 stops per link; each stop also has its own Navigate link.'
                : 'Open the whole optimised route in Google Maps'
            }
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100"
          >
            <Navigation className="h-4 w-4" />
            {fullRouteCapped ? 'Open First 10 Stops' : 'Open Full Route'}
          </a>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={exportPdf}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <FileDown className="h-4 w-4" />
            PDF
          </button>
          <button
            type="button"
            onClick={exportExcel}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Excel
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[400px_1fr]">
        {/* Devotee picker */}
        <div className="flex max-h-[720px] flex-col overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-indigo-600" />
              <h4 className="text-sm font-bold text-slate-900">
                Devotees ({candidates.length})
              </h4>
            </div>
            <span className="text-[11px] font-semibold text-slate-500">
              {selected.size} selected
            </span>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
            {loading ? (
              <div className="py-10 text-center text-sm text-slate-500">Loading devotees...</div>
            ) : candidates.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                No devotees match your search.
              </div>
            ) : (
              candidates.map((devotee) => {
                const isSelected = selected.has(devotee.id);
                const location = locations[devotee.id];
                return (
                  <label
                    key={devotee.id}
                    className={`flex cursor-pointer items-start gap-3 px-4 py-3 transition ${
                      isSelected ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelected(devotee)}
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {devotee.full_name}
                        </p>
                        {attemptedLocate && isSelected && (
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${
                              location
                                ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                                : 'bg-rose-50 text-rose-700 ring-rose-200'
                            }`}
                          >
                            {location ? 'Located' : 'Not located'}
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-slate-500">{devotee.devotee_id}</p>
                      <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-500">
                        <Phone className="h-3 w-3" />
                        {devotee.contact_no || '—'}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">
                        {fullAddress(devotee)}
                      </p>
                    </div>
                  </label>
                );
              })
            )}
          </div>
        </div>

        {/* Map + route */}
        <div className="space-y-5">
          <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <MapIcon className="h-4 w-4 text-indigo-600" />
                <h4 className="text-sm font-bold text-slate-900">Route Map</h4>
              </div>
              <span className="text-[11px] font-semibold text-slate-500">
                {mapStops.length} pin{mapStops.length === 1 ? '' : 's'} · OpenStreetMap
              </span>
            </div>
            <div className="relative">
              <MapContainer
                center={[TEMPLE.lat, TEMPLE.lng]}
                zoom={12}
                scrollWheelZoom
                className="h-[380px] w-full"
              >
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                <Marker position={[TEMPLE.lat, TEMPLE.lng]} icon={templeIcon}>
                  <Popup>{TEMPLE.label}</Popup>
                </Marker>
                {mapStops.map((stop, index) => (
                  <Marker
                    key={stop.id}
                    position={[stop.lat, stop.lng]}
                    icon={numberedIcon(index + 1, statuses[stop.id] === 'visited' || statuses[stop.id] === 'delivered')}
                  >
                    <Popup>
                      <div className="text-xs">
                        <p className="font-bold text-slate-900">{stop.full_name}</p>
                        <p className="text-slate-500">{stop.devotee_id}</p>
                        <p className="mt-1">{fullAddress(stop)}</p>
                        <p className="mt-1 font-semibold">{statusMeta(statuses[stop.id]).label}</p>
                      </div>
                    </Popup>
                  </Marker>
                ))}
                {mapStops.length > 1 && (
                  <Polyline
                    positions={[
                      [TEMPLE.lat, TEMPLE.lng],
                      ...mapStops.map((stop) => [stop.lat, stop.lng]),
                    ]}
                    pathOptions={{ color: '#4f46e5', weight: 3, opacity: 0.7, dashArray: '6 8' }}
                  />
                )}
                <FitBounds stops={mapStops} />
              </MapContainer>

              {mapStops.length === 0 && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/70">
                  <div className="rounded-xl bg-white px-4 py-3 text-center shadow-sm ring-1 ring-slate-200">
                    <MapPin className="mx-auto h-5 w-5 text-indigo-500" />
                    <p className="mt-1 text-sm font-semibold text-slate-700">
                      No pins yet
                    </p>
                    <p className="text-xs text-slate-500">
                      Select devotees and click “Locate &amp; Optimize”.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Ordered stops */}
          <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <ListOrdered className="h-4 w-4 text-indigo-600" />
                <h4 className="text-sm font-bold text-slate-900">
                  {route.length ? 'Optimised Visit Order' : 'Selected Devotees'} ({orderedStops.length})
                </h4>
              </div>
              {route.length > 0 && (
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                  Approx. {formatKm(totalKm)} total
                </span>
              )}
            </div>

            {orderedStops.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-slate-500">
                No devotees selected yet. Use the list on the left or the Select 10/20/50 buttons.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {orderedStops.map((stop, index) => {
                  const meta = statusMeta(statuses[stop.id]);
                  const StatusIcon = meta.Icon;
                  return (
                    <li key={stop.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                          {index + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {stop.full_name}
                            </p>
                            <span className="font-mono text-[11px] text-slate-400">
                              {stop.devotee_id}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500">
                            <Phone className="mr-1 inline h-3 w-3" />
                            {stop.contact_no || '—'}
                          </p>
                          <p className="line-clamp-1 text-xs text-slate-400">{fullAddress(stop)}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        {route.length > 0 && stop.lat && (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                            {formatKm(stop.legKm)} leg
                          </span>
                        )}

                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${meta.className}`}
                        >
                          <StatusIcon className="h-3 w-3" />
                          {meta.label}
                        </span>

                        <select
                          value={statuses[stop.id] || 'pending'}
                          onChange={(e) => updateStatus(stop.id, e.target.value)}
                          disabled={!canEditStatus}
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
                        >
                          {STATUS_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>

                        {route.length > 0 && stop.lat && (
                          <a
                            href={navigationUrl(stop, index)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                          >
                            <Navigation className="h-3.5 w-3.5" />
                            Navigate
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {orderedStops.length > 0 && (
              <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-[11px] text-slate-500">
                <span>
                  Distances are straight-line estimates between geocoded addresses.
                </span>
                <button
                  type="button"
                  onClick={clearSelection}
                  className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-rose-600"
                >
                  <X className="h-3 w-3" /> Clear all
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
