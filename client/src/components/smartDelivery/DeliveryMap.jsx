import React, { useEffect, useMemo } from 'react';
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  Circle,
  useMap,
} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, Maximize2, Navigation } from 'lucide-react';
import { TEMPLE } from '../../utils/geo';

function createStopMarkerIcon(stop, displayIndex) {
  const status = stop.status;
  let bg = '#dc2626'; // Red: Pending
  let border = '#ffffff';
  let ring = '';
  let content = String(displayIndex);
  let size = 28;

  if (status === 'delivered') {
    bg = '#059669'; // Green: Delivered
    content = '✓';
  } else if (status === 'current') {
    bg = '#2563eb'; // Blue: Current destination
    size = 34;
    ring = 'box-shadow:0 0 0 6px rgba(37,99,235,0.28), 0 4px 10px rgba(15,23,42,0.35);';
  } else if (status === 'skipped') {
    bg = '#ea580c'; // Orange: Skipped / postponed
    content = '!';
  }

  const baseShadow = ring || 'box-shadow:0 2px 6px rgba(15,23,42,0.35);';
  return L.divIcon({
    className: '',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:9999px;background:${bg};color:#fff;font-size:${
      status === 'current' ? 13 : 11
    }px;font-weight:800;border:2.5px solid ${border};${baseShadow}">${content}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

const gpsIcon = L.divIcon({
  className: '',
  html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;width:22px;height:22px;">
    <span style="position:absolute;width:22px;height:22px;border-radius:9999px;background:rgba(14,165,233,0.28);"></span>
    <span style="width:12px;height:12px;border-radius:9999px;background:#0284c7;border:2.5px solid #fff;box-shadow:0 1px 4px rgba(15,23,42,0.4);"></span>
  </div>`,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const originTempleIcon = L.divIcon({
  className: '',
  html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9px;background:#334155;color:#fff;font-size:13px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,0.35)">★</div>`,
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});

function MapViewportController({ points, fitSignal, centerTarget, centerSignal }) {
  const map = useMap();

  useEffect(() => {
    if (!points || points.length === 0) {
      map.setView([TEMPLE.lat, TEMPLE.lng], 12);
      return;
    }
    if (points.length === 1) {
      map.setView(points[0], 14);
      return;
    }
    map.fitBounds(points, { padding: [42, 42], maxZoom: 14 });
  }, [fitSignal]);

  useEffect(() => {
    if (centerSignal > 0 && centerTarget) {
      map.flyTo([centerTarget.lat, centerTarget.lng], 14, { duration: 0.6 });
    }
  }, [centerSignal]);

  return null;
}

function formatDist(meters) {
  const m = Number(meters) || 0;
  if (m < 1000) return `${m} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

function formatMins(seconds) {
  const s = Number(seconds) || 0;
  const mins = Math.max(1, Math.round(s / 60));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${hrs}h ${rem}m`;
}

export default function DeliveryMap({
  session,
  stops = [],
  gpsLocation = null,
  routeGeometry = [],
  onSelectStop,
  onNavigateStop,
  heightClass = 'h-[420px] sm:h-[480px]',
}) {
  const [fitSignal, setFitSignal] = React.useState(0);
  const [centerSignal, setCenterSignal] = React.useState(0);

  const mappableStops = useMemo(
    () =>
      stops.filter(
        (s) =>
          Number.isFinite(Number(s.latitude)) &&
          Number.isFinite(Number(s.longitude)) &&
          !(Number(s.latitude) === 0 && Number(s.longitude) === 0)
      ),
    [stops]
  );

  const originPoint = useMemo(() => {
    if (gpsLocation?.lat && gpsLocation?.lng) {
      return { lat: gpsLocation.lat, lng: gpsLocation.lng, label: 'Live GPS Location' };
    }
    if (session?.current_lat && session?.current_lng) {
      return {
        lat: Number(session.current_lat),
        lng: Number(session.current_lng),
        label: 'Current Position',
      };
    }
    return {
      lat: Number(session?.start_lat) || TEMPLE.lat,
      lng: Number(session?.start_lng) || TEMPLE.lng,
      label: session?.start_label || TEMPLE.label,
    };
  }, [gpsLocation, session]);

  const allFitPoints = useMemo(() => {
    const pts = mappableStops.map((s) => [Number(s.latitude), Number(s.longitude)]);
    if (originPoint?.lat && originPoint?.lng) {
      pts.push([originPoint.lat, originPoint.lng]);
    }
    return pts;
  }, [mappableStops, originPoint]);

  const stopsSignature = mappableStops
    .map((s) => `${s.id}:${s.status}:${s.sequence_order}`)
    .join('|');

  useEffect(() => {
    setFitSignal((v) => v + 1);
  }, [session?.id, mappableStops.length, stopsSignature]);

  const activePolyline = useMemo(() => {
    if (Array.isArray(routeGeometry) && routeGeometry.length > 1) {
      return routeGeometry;
    }
    const active = mappableStops.filter(
      (s) => s.status === 'current' || s.status === 'pending'
    );
    if (active.length === 0) return [];
    return [
      [originPoint.lat, originPoint.lng],
      ...active.map((s) => [Number(s.latitude), Number(s.longitude)]),
    ];
  }, [routeGeometry, mappableStops, originPoint]);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className={`w-full ${heightClass}`}>
        <MapContainer
          center={[originPoint.lat, originPoint.lng]}
          zoom={12}
          style={{ height: '100%', width: '100%' }}
          scrollWheelZoom={true}
        >
          <TileLayer
            attribution="&copy; OpenStreetMap contributors"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <MapViewportController
            points={allFitPoints}
            fitSignal={fitSignal}
            centerTarget={originPoint}
            centerSignal={centerSignal}
          />

          {/* Temple Start Pin */}
          {session?.start_lat && session?.start_lng && (
            <Marker
              position={[Number(session.start_lat), Number(session.start_lng)]}
              icon={originTempleIcon}
            >
              <Popup>
                <div className="text-xs font-semibold">
                  {session.start_label || 'Start Origin'}
                </div>
              </Popup>
            </Marker>
          )}

          {/* Live GPS Marker */}
          {originPoint && (
            <>
              <Marker position={[originPoint.lat, originPoint.lng]} icon={gpsIcon}>
                <Popup>
                  <div className="text-xs">
                    <div className="font-bold text-sky-700">{originPoint.label}</div>
                    <div className="text-slate-500">
                      {originPoint.lat.toFixed(5)}, {originPoint.lng.toFixed(5)}
                    </div>
                  </div>
                </Popup>
              </Marker>
              {gpsLocation?.accuracy && gpsLocation.accuracy < 1500 && (
                <Circle
                  center={[originPoint.lat, originPoint.lng]}
                  radius={gpsLocation.accuracy}
                  pathOptions={{
                    color: '#0284c7',
                    fillColor: '#38bdf8',
                    fillOpacity: 0.12,
                    weight: 1,
                  }}
                />
              )}
            </>
          )}

          {/* Real Road Route Polyline */}
          {activePolyline.length > 1 && (
            <>
              <Polyline
                positions={activePolyline}
                pathOptions={{ color: '#1d4ed8', weight: 6, opacity: 0.25 }}
              />
              <Polyline
                positions={activePolyline}
                pathOptions={{ color: '#2563eb', weight: 3.5, opacity: 0.92 }}
              />
            </>
          )}

          {/* Color-coded Devotee Stop Markers */}
          {mappableStops.map((stop, idx) => (
            <Marker
              key={stop.id}
              position={[Number(stop.latitude), Number(stop.longitude)]}
              icon={createStopMarkerIcon(stop, stop.sequence_order || idx + 1)}
            >
              <Popup>
                <div className="min-w-[190px] space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-slate-900">
                      #{stop.sequence_order || idx + 1} {stop.devotee_name}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        stop.status === 'delivered'
                          ? 'bg-emerald-100 text-emerald-800'
                          : stop.status === 'current'
                          ? 'bg-blue-100 text-blue-800'
                          : stop.status === 'skipped'
                          ? 'bg-orange-100 text-orange-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {stop.status}
                    </span>
                  </div>
                  <div className="text-slate-600">{stop.address}</div>
                  <div className="font-medium text-slate-700">
                    Parcel: {stop.parcel_details} ({stop.parcel_count || 1})
                  </div>
                  {stop.distance_from_prev_m > 0 && (
                    <div className="text-[11px] font-semibold text-blue-700">
                      Leg: {formatDist(stop.distance_from_prev_m)} ·{' '}
                      {formatMins(stop.duration_from_prev_s)}
                    </div>
                  )}
                  <div className="flex gap-1.5 pt-1">
                    {stop.status !== 'delivered' && stop.status !== 'current' && onSelectStop && (
                      <button
                        type="button"
                        onClick={() => onSelectStop(stop)}
                        className="rounded-lg bg-blue-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-blue-700"
                      >
                        Make Current
                      </button>
                    )}
                    {onNavigateStop && (
                      <button
                        type="button"
                        onClick={() => onNavigateStop(stop)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-[11px] font-bold text-white hover:bg-slate-900"
                      >
                        <Navigation className="h-3 w-3" />
                        Go
                      </button>
                    )}
                  </div>
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>

      {/* Map Floating Controls */}
      <div className="pointer-events-none absolute top-3 right-3 z-[400] flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => setFitSignal((v) => v + 1)}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-xl bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 shadow-md ring-1 ring-slate-200 backdrop-blur hover:bg-white"
          title="Fit all stops in view"
        >
          <Maximize2 className="h-3.5 w-3.5 text-blue-600" />
          Fit Route
        </button>
        <button
          type="button"
          onClick={() => setCenterSignal((v) => v + 1)}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-xl bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 shadow-md ring-1 ring-slate-200 backdrop-blur hover:bg-white"
          title="Center on current GPS"
        >
          <LocateFixed className="h-3.5 w-3.5 text-sky-600" />
          My GPS
        </button>
      </div>

      {/* Color-Coded Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/90 px-3.5 py-2 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-600 ring-2 ring-blue-200" />
            Current Destination
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <span className="h-2.5 w-2.5 rounded-full bg-red-600" />
            Pending
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
            Delivered
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <span className="h-2.5 w-2.5 rounded-full bg-orange-600" />
            Skipped
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <span className="h-2.5 w-2.5 rounded-full bg-sky-500 ring-2 ring-sky-200" />
            Live GPS
          </span>
        </div>
        <span className="text-[10px] font-medium text-slate-400">
          {mappableStops.length}/{stops.length} stops pinned
        </span>
      </div>
    </div>
  );
}
