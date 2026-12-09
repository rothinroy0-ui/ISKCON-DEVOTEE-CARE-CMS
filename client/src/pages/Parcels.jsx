import React, { useEffect, useMemo, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Package,
  Truck,
  Bike,
  LayoutDashboard,
  Search,
  MapPin,
  Phone,
  Navigation,
  Map as MapIcon,
  FileSpreadsheet,
  FileText,
  Download,
  Trash2,
  MessageCircle,
  Pencil,
  MoreVertical,
  Users,
  Clock,
  AlertTriangle,
  Route as RouteIcon,
  Loader2,
  ExternalLink,
  X,
  Send,
  PhoneCall,
  History,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';
import { hasPermission } from '../utils/permissions';
import { exportParcelsPdf } from '../utils/pdfExport';
import ParcelDetailModal from '../components/ParcelDetailModal';
import {
  PARCEL_DISPLAY_STATUSES,
  PARCEL_SETTABLE_STATUSES,
  parcelDisplayStatus,
  parcelStageFlags,
  parcelStatusForStorage,
} from '../utils/parcelStatus';
import BulkEditParcelsModal from '../components/BulkEditParcelsModal';
import { useImagePreview } from '../components/ImagePreviewModal';
import {
  TEMPLE,
  haversineKm,
  getDevoteeDistanceKm,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsRouteUrl,
} from '../utils/geo';
import {
  getParcelLocation,
  buildLocationIndex,
  pinsForSelection,
  subAreasForSelection,
} from '../utils/location';

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-semibold text-slate-600">{label}</span>
      {children}
    </label>
  );
}

function numberedIcon(number, method = 'self_delivery') {
  const bg = method === 'delhivery' ? '#d97706' : '#059669';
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

function FitParcelBounds({ stops }) {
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

function formatOccasionDate(raw) {
  if (!raw) return '—';
  const s = String(raw).trim();
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const dt = iso
    ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    : new Date(s);
  if (Number.isNaN(dt.getTime())) return s;
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function extractMonthNumber(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    const m = Number(iso[2]);
    return m >= 1 && m <= 12 ? m : null;
  }
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    const m = Number(dmy[2]);
    return m >= 1 && m <= 12 ? m : null;
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) return dt.getMonth() + 1;
  return null;
}

function formatShortDate(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const dt = iso
    ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    : new Date(s);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function statusBadgeClass(status) {
  if (status === 'Delivered') {
    return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  }
  if (
    status === 'Dispatched' ||
    status === 'In Transit' ||
    status === 'Out for Delivery' ||
    status === 'Handed Over'
  ) {
    return 'bg-sky-50 text-sky-700 ring-sky-200';
  }
  if (status === 'Pre-Calling Pending') {
    return 'bg-amber-50 text-amber-700 ring-amber-200';
  }
  if (status === 'Rejected' || status === 'Returned' || status === 'Return') {
    return 'bg-rose-50 text-rose-700 ring-rose-200';
  }
  if (status === 'Failed') {
    return 'bg-rose-50 text-rose-700 ring-rose-200';
  }
  // Legacy stored value; assignment is no longer part of the status model.
  if (status === 'Volunteer Assigned') {
    return 'bg-indigo-50 text-indigo-700 ring-indigo-200';
  }
  return 'bg-slate-100 text-slate-700 ring-slate-200';
}

const PARCEL_WA_TEMPLATES = [
  {
    key: 'dispatched',
    label: 'Dispatched',
    build: (p) =>
      `Hare Krishna ${p.full_name || 'Devotee'}, Your parcel has been dispatched from ISKCON Durgapur (RADHAPUR Devotee Care).${p.awb_number ? ` AWB: ${p.awb_number}.` : ''}${p.tracking_url ? ` Track: ${p.tracking_url}` : ''}`,
  },
  {
    key: 'in_transit',
    label: 'In Transit',
    build: (p) =>
      `Hare Krishna ${p.full_name || 'Devotee'}, Your parcel is on the way (In Transit). Thank you for your patience! — ISKCON Durgapur${p.tracking_url ? ` Track: ${p.tracking_url}` : ''}`,
  },
  {
    key: 'out_for_delivery',
    label: 'Out for Delivery',
    build: (p) =>
      `Hare Krishna ${p.full_name || 'Devotee'}, Your parcel is Out for Delivery today!${p.assigned_volunteer_name ? ` Volunteer: ${p.assigned_volunteer_name}.` : ''} Please keep your phone reachable. — ISKCON Durgapur (RADHAPUR Devotee Care)`,
  },
  {
    key: 'delivered',
    label: 'Delivered',
    build: (p) =>
      `Hare Krishna ${p.full_name || 'Devotee'}, Your parcel has been delivered (${p.delivery_method === 'delhivery' ? 'via Delhivery Courier' : 'via Temple Self Delivery'}). Hope you received it safely! — ISKCON Durgapur`,
  },
  {
    key: 'returned',
    label: 'Returned',
    build: (p) =>
      `Hare Krishna ${p.full_name || 'Devotee'}, Your parcel was returned (${p.workflow_status}). Please contact ISKCON Durgapur (RADHAPUR Devotee Care) to confirm your delivery address.`,
  },
];

function templateKeyForStatus(workflowStatus) {
  if (workflowStatus === 'Delivered') return 'delivered';
  if (workflowStatus === 'Out for Delivery') return 'out_for_delivery';
  if (workflowStatus === 'In Transit' || workflowStatus === 'Handed Over') return 'in_transit';
  if (workflowStatus === 'Returned' || workflowStatus === 'Failed' || workflowStatus === 'Rescheduled') {
    return 'returned';
  }
  return 'dispatched';
}

function getParcelDigits(p) {
  const raw = String(p?.whatsapp_no || p?.contact_no || '').replace(/\D/g, '');
  if (!raw || raw.length < 10) return null;
  return raw.length === 10 ? `91${raw}` : raw.startsWith('0') ? `91${raw.slice(1)}` : raw;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const PARCEL_TAB_NAMES = {
  dashboard: 'Dashboard',
  all: 'All',
  delivered: 'Delivered',
  delhivery: 'Delhivery',
  self_delivery: 'Self Delivery',
};

const PARCEL_STATUS_GROUPS = PARCEL_DISPLAY_STATUSES;

// Status options offered in the table select. 'Pre-Calling Pending' is derived
// from the calling module, so it is displayed but never written back.
const PARCEL_STATUS_OPTIONS = PARCEL_SETTABLE_STATUSES;

// Local Delivery / Parcel Seva status cards shown above the table.
const LOCAL_BUCKETS = [
  { key: 'all', label: 'All Local', tone: 'indigo' },
  { key: 'pending', label: 'Pending', tone: 'sky' },
  { key: 'pre_call_pending', label: 'Pre-Calling Pending', tone: 'amber' },
  { key: 'dispatched', label: 'Dispatched', tone: 'orange' },
  { key: 'delivered', label: 'Delivered', tone: 'emerald' },
  { key: 'rejected', label: 'Rejected', tone: 'slate' },
  { key: 'failed', label: 'Failed', tone: 'rose' },
];

const LOCAL_BUCKET_CLASSES = {
  indigo: 'bg-indigo-600 text-white ring-indigo-600 shadow-md',
  sky: 'bg-sky-600 text-white ring-sky-600 shadow-md',
  violet: 'bg-violet-600 text-white ring-violet-600 shadow-md',
  amber: 'bg-amber-500 text-white ring-amber-500 shadow-md',
  orange: 'bg-orange-600 text-white ring-orange-600 shadow-md',
  emerald: 'bg-emerald-600 text-white ring-emerald-600 shadow-md',
  rose: 'bg-rose-600 text-white ring-rose-600 shadow-md',
  slate: 'bg-slate-700 text-white ring-slate-700 shadow-md',
};

function matchesLocalBucket(parcel, bucket) {
  if (bucket === 'all') return true;
  const flags = parcelStageFlags(parcel);
  if (bucket === 'delivered') return flags.delivered;
  if (bucket === 'failed') return flags.failed;
  if (bucket === 'rejected') return flags.rejected;
  if (bucket === 'dispatched') return flags.dispatched;
  if (bucket === 'pre_call_pending') return flags.preCallPending;
  if (bucket === 'pending') return flags.pending;
  return true;
}


const AWB_FIXED_PREFIX = '5636810';

function extractAwbSuffix(awb) {
  const raw = String(awb || '').trim();
  if (!raw) return '';
  if (raw.startsWith(AWB_FIXED_PREFIX)) {
    return raw.slice(AWB_FIXED_PREFIX.length).replace(/\D/g, '').slice(0, 6);
  }
  return raw.replace(/\D/g, '').slice(0, 6);
}

function AwbInlineInput({ parcel, onSave }) {
  const savedSuffix = extractAwbSuffix(parcel.awb_number);
  const [suffix, setSuffix] = useState(savedSuffix);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSuffix(extractAwbSuffix(parcel.awb_number));
  }, [parcel.awb_number]);

  const commit = async (val) => {
    const clean = String(val || '').replace(/\D/g, '').slice(0, 6);
    if (clean === savedSuffix) return;
    setSaving(true);
    try {
      await onSave(parcel, clean);
    } finally {
      setSaving(false);
    }
  };

  const trackUrl =
    suffix.length > 0
      ? parcel.tracking_url ||
        `https://www.delhivery.com/track/package/${AWB_FIXED_PREFIX}${suffix}`
      : '';

  return (
    <div className="inline-flex items-center gap-1">
      <div
        className={`inline-flex items-center overflow-hidden rounded-lg border bg-white text-xs shadow-xs ${
          saving ? 'border-indigo-400 opacity-70' : 'border-slate-300 focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500'
        }`}
        title="5636810 is fixed; enter up to 6 digits"
      >
        <span className="select-none border-r border-slate-200 bg-slate-100 px-1.5 py-1 font-mono text-[11px] font-bold text-slate-700">
          {AWB_FIXED_PREFIX}
        </span>
        <input
          type="text"
          inputMode="numeric"
          maxLength={6}
          value={suffix}
          disabled={saving}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
            setSuffix(digits);
          }}
          onBlur={() => commit(suffix)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.currentTarget.blur();
            }
          }}
          placeholder="______"
          aria-label={`AWB tracking 6-digit suffix for ${parcel.full_name}`}
          className="w-[62px] bg-transparent px-1.5 py-1 font-mono text-[11px] font-semibold tracking-wider text-slate-900 placeholder:text-slate-300 focus:outline-none"
        />
      </div>
      {trackUrl ? (
        <a
          href={trackUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={`Track ${AWB_FIXED_PREFIX}${suffix} on Delhivery`}
          aria-label={`Track ${AWB_FIXED_PREFIX}${suffix} on Delhivery`}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-sky-200 bg-sky-50 text-sky-700 transition hover:bg-sky-100"
        >
          <ExternalLink className="h-3 w-3" />
        </a>
      ) : (
        <span
          className="text-xs font-bold text-rose-600"
          title="AWB tracking number is mandatory for Courier Care"
        >
          *
        </span>
      )}
    </div>
  );
}

export default function Parcels({ user, initialSubTab = null, onSubTabChange }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { openImage } = useImagePreview();

  const [parcels, setParcels] = useState([]);
  const [dashboard, setDashboard] = useState(null);
  const [monthlyData, setMonthlyData] = useState(null);
  const [monthlyYear, setMonthlyYear] = useState(new Date().getFullYear());
  const [volunteers, setVolunteers] = useState([]);
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState('all');
  const [deliveryMonthFilter, setDeliveryMonthFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const canAllParcels = hasPermission(user, 'parcels');
  const canDurgapurCare = hasPermission(user, 'parcels_durgapur') || canAllParcels;
  const canCourierCare = hasPermission(user, 'parcels_courier') || canAllParcels;

  const defaultMethodFilter = canAllParcels
    ? 'all'
    : canDurgapurCare
    ? 'self_delivery'
    : canCourierCare
    ? 'delhivery'
    : 'all';

  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState(() => {
    try {
      const m = new URLSearchParams(window.location.search).get('method');
      if (m && ['all', 'self_delivery', 'delhivery'].includes(m)) {
        return m;
      }
      if (initialSubTab === 'trip-plan') return 'self_delivery';
    } catch {
      // ignore
    }
    return defaultMethodFilter;
  });
  const [verifiedFilter, setVerifiedFilter] = useState('all');
  const [cityFilter, setCityFilter] = useState('all');
  const [actionMenuId, setActionMenuId] = useState(null);

  // Local Delivery hierarchy filters
  const [localBucket, setLocalBucket] = useState('all');
  const [areaFilter, setAreaFilter] = useState('all');
  const [subAreaFilter, setSubAreaFilter] = useState('all');
  const [pinFilter, setPinFilter] = useState('all');
  const [sevakFilter, setSevakFilter] = useState('all');
  const [preCallFilter, setPreCallFilter] = useState('all');
  const [locationRows, setLocationRows] = useState([]);

  // Local Home Delivery uses status/location filters.
  const localMode = methodFilter === 'self_delivery';

  const syncParcelUrl = (nextMethod) => {
    const sp = new URLSearchParams();
    if (nextMethod && nextMethod !== defaultMethodFilter) {
      sp.set('method', nextMethod);
    }
    onSubTabChange?.(null, sp);
  };

  // Selection & Bulk Assignment
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkMethod, setBulkMethod] = useState('');
  const [bulkVolunteer, setBulkVolunteer] = useState('');
  const [bulkStatus, setBulkStatus] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [exporting, setExporting] = useState('');

  // Duplicate scanner
  const [scanOpen, setScanOpen] = useState(false);
  const [scanGroups, setScanGroups] = useState([]);
  const [scanLoading, setScanLoading] = useState(false);

  // Modals
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [detailParcel, setDetailParcel] = useState(null);
  const [waModalParcel, setWaModalParcel] = useState(null);
  const [waTemplateKey, setWaTemplateKey] = useState('dispatched');
  const [waMessage, setWaMessage] = useState('');
  const [waSending, setWaSending] = useState(false);
  const [callModalParcel, setCallModalParcel] = useState(null);
  const [callOutcome, setCallOutcome] = useState('Completed');
  const [callNote, setCallNote] = useState('');
  const [callSaving, setCallSaving] = useState(false);

  // Route Trip Creation
  const [tripName, setTripName] = useState('');
  const [tripDate, setTripDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [tripVolunteer, setTripVolunteer] = useState('');
  const [tripNotes, setTripNotes] = useState('');
  const [creatingTrip, setCreatingTrip] = useState(false);

  // Geo resolution cache
  const [locationMap, setLocationMap] = useState(() => new Map());
  const [locatingMap, setLocatingMap] = useState(false);

  const canEdit =
    hasPermission(user, 'parcels') || hasPermission(user, 'devotees_edit');

  const loadAll = async (year = monthlyYear) => {
    setLoading(true);
    try {
      const [parcelsOut, dashOut, volOut, tripsOut, monthlyOut, locationsOut] =
        await Promise.allSettled([
          apiRequest('/api/parcels', { cache: false }),
          apiRequest('/api/parcels/dashboard', { cache: false }),
          apiRequest('/api/parcels/volunteers', { cache: true }),
          apiRequest('/api/parcels/trips', { cache: false }),
          apiRequest(`/api/analytics/monthly-parcels?year=${year}`, { cache: false }),
          apiRequest('/api/parcels/local-locations', { cache: false }),
        ]);

      let loadedParcels =
        parcelsOut.status === 'fulfilled' ? parcelsOut.value?.parcels || [] : [];

      if (parcelsOut.status === 'rejected') {
        toast.error(parcelsOut.reason?.message || 'Failed to load parcels');
        try {
          const devRes = await apiRequest('/api/devotees?sort=upcoming_birthday', {
            cache: false,
          });
          loadedParcels = (devRes.devotees || [])
            .filter(
              (d) =>
                !d.removed_categories?.includes('parcel') &&
                d.gift_status &&
                d.gift_status !== 'none'
            )
            .map((d) => ({
              id: d.id,
              devotee_id: d.id,
              devotee_code: d.devotee_id,
              parcel_code: `PCL-${new Date().getFullYear()}-${String(d.id).padStart(4, '0')}`,
              full_name: d.full_name,
              initiated_name: d.initiated_name,
              contact_no: d.contact_no || d.phone,
              whatsapp_no: d.whatsapp_no,
              town_city: d.town_city || d.city,
              full_address: d.full_address || d.address,
              latitude: d.latitude,
              longitude: d.longitude,
              distance_km: d.distance_km,
              delivery_method: 'self_delivery',
              parcel_category: 'Regular Devotee Parcel',
              workflow_status:
                d.gift_status === 'delivered'
                  ? 'Delivered'
                  : d.gift_status === 'in_transit'
                  ? 'In Transit'
                  : 'Ready for Dispatch',
            }));
        } catch {
          // ignore fallback error
        }
      }

      setParcels(loadedParcels);
      if (dashOut.status === 'fulfilled') setDashboard(dashOut.value);
      if (volOut.status === 'fulfilled') setVolunteers(volOut.value?.volunteers || []);
      if (tripsOut.status === 'fulfilled') setTrips(tripsOut.value?.trips || []);
      if (monthlyOut.status === 'fulfilled') setMonthlyData(monthlyOut.value);
      if (locationsOut.status === 'fulfilled') {
        setLocationRows(locationsOut.value?.locations || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!actionMenuId) return;
    const onDocClick = (e) => {
      if (!e.target.closest('[data-parcel-actions]')) setActionMenuId(null);
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [actionMenuId]);

  useEffect(() => {
    apiRequest(`/api/analytics/monthly-parcels?year=${monthlyYear}`, { cache: false })
      .then((res) => setMonthlyData(res))
      .catch(() => {});
  }, [monthlyYear]);

  useEffect(() => {
    loadAll();
    const onParcelUpdated = () => loadAll();
    window.addEventListener('cms:parcel-updated', onParcelUpdated);
    return () => window.removeEventListener('cms:parcel-updated', onParcelUpdated);
  }, []);

  // Resolve coordinates for any parcel devotee missing latitude/longitude
  useEffect(() => {
    const missingDevoteeIds = Array.from(
      new Set(
        parcels
          .filter(
            (p) =>
              !locationMap.has(p.devotee_id) &&
              getDevoteeDistanceKm(p) === null &&
              (p.full_address || p.town_city)
          )
          .map((p) => p.devotee_id)
      )
    ).slice(0, 100);
    if (missingDevoteeIds.length === 0) return;

    let cancelled = false;
    setLocatingMap(true);
    apiRequest('/api/devotees/visit-planner/locations', {
      method: 'POST',
      body: JSON.stringify({ ids: missingDevoteeIds }),
    })
      .then((res) => {
        if (cancelled) return;
        const locs = res?.locations || [];
        if (locs.length === 0) return;
        setLocationMap((prev) => {
          const next = new Map(prev);
          for (const loc of locs) {
            const lat = Number(loc.latitude);
            const lng = Number(loc.longitude);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
              next.set(loc.devotee_id, {
                latitude: lat,
                longitude: lng,
                distance_km: Number(haversineKm(TEMPLE, { lat, lng }).toFixed(1)),
              });
            }
          }
          return next;
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLocatingMap(false);
      });

    return () => {
      cancelled = true;
    };
  }, [parcels]);

  const locationIndex = useMemo(
    () => buildLocationIndex(parcels, locationRows),
    [parcels, locationRows]
  );

  const areaOptions = useMemo(
    () => locationIndex.map((entry) => entry.area),
    [locationIndex]
  );

  const subAreaOptions = useMemo(
    () => subAreasForSelection(locationIndex, areaFilter !== 'all' ? areaFilter : ''),
    [locationIndex, areaFilter]
  );

  const pinOptions = useMemo(
    () =>
      pinsForSelection(
        locationIndex,
        areaFilter !== 'all' ? areaFilter : '',
        subAreaFilter !== 'all' ? subAreaFilter : ''
      ),
    [locationIndex, areaFilter, subAreaFilter]
  );

  // Filters that apply to every tab, plus the Local Delivery hierarchy filters.
  // The status chip itself is applied afterwards so counts stay stable.
  const baseFilteredParcels = useMemo(() => {
    let list = parcels;
    if (monthFilter !== 'all') {
      const targetMonth = Number(monthFilter);
      list = list.filter((p) => {
        const isAnniv = /anniv/i.test(`${p.occasion || ''} ${p.parcel_category || ''}`);
        const rawOcc = isAnniv
          ? p.anniversary_iso || p.anniversary_raw || p.anniversary_date
          : p.dob_iso || p.dob_raw || p.dob;
        return extractMonthNumber(rawOcc) === targetMonth;
      });
    }
    if (deliveryMonthFilter !== 'all') {
      const targetDelMonth = Number(deliveryMonthFilter);
      list = list.filter((p) => {
        if (!p.delivered_at) return false;
        return extractMonthNumber(p.delivered_at) === targetDelMonth;
      });
    }
    if (dateFrom || dateTo) {
      list = list.filter((p) => {
        const rawDate =
          p.delivery_date || p.dispatch_date || p.updated_at || p.created_at;
        if (!rawDate) return false;
        const key = String(rawDate).slice(0, 10);
        if (dateFrom && key < dateFrom) return false;
        if (dateTo && key > dateTo) return false;
        return true;
      });
    }
    if (statusFilter !== 'all') {
      list = list.filter((p) => parcelDisplayStatus(p) === statusFilter);
    }
    if (methodFilter === 'delhivery') {
      list = list.filter((p) => p.delivery_method === 'delhivery');
    } else if (methodFilter === 'self_delivery') {
      list = list.filter((p) => p.delivery_method !== 'delhivery');
    }
    if (cityFilter !== 'all') {
      list = list.filter((p) => String(p.town_city || '').trim() === cityFilter);
    }
    if (verifiedFilter === 'verified') {
      list = list.filter((p) => Boolean(p.is_verified));
    } else if (verifiedFilter === 'unverified') {
      list = list.filter((p) => !p.is_verified);
    }

    if (localMode) {
      if (areaFilter !== 'all') {
        list = list.filter(
          (p) =>
            getParcelLocation(p).area.toLowerCase() === areaFilter.toLowerCase()
        );
      }
      if (subAreaFilter !== 'all') {
        list = list.filter(
          (p) =>
            getParcelLocation(p).subArea.toLowerCase() ===
            subAreaFilter.toLowerCase()
        );
      }
      if (pinFilter !== 'all') {
        list = list.filter((p) => getParcelLocation(p).pin === pinFilter);
      }
      if (sevakFilter !== 'all') {
        list = list.filter(
          (p) =>
            String(p.assigned_volunteer_id || '') === sevakFilter ||
            String(p.assigned_volunteer_name || '') === sevakFilter
        );
      }
      if (preCallFilter !== 'all') {
        list = list.filter((p) => {
          const flags = parcelStageFlags(p);
          if (preCallFilter === 'completed') return Boolean(p.pre_call_completed);
          if (preCallFilter === 'not_started') return !p.pre_call_status && !p.pre_call_completed;
          if (preCallFilter === 'pending') return flags.preCallPending;
          return true;
        });
      }
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (p) =>
          (p.parcel_code && p.parcel_code.toLowerCase().includes(q)) ||
          (p.devotee_code && p.devotee_code.toLowerCase().includes(q)) ||
          (p.full_name && p.full_name.toLowerCase().includes(q)) ||
          (p.initiated_name && p.initiated_name.toLowerCase().includes(q)) ||
          (p.contact_no && p.contact_no.toLowerCase().includes(q)) ||
          (p.town_city && p.town_city.toLowerCase().includes(q)) ||
          (p.awb_number && p.awb_number.toLowerCase().includes(q)) ||
          (p.assigned_volunteer_name &&
            p.assigned_volunteer_name.toLowerCase().includes(q)) ||
          getParcelLocation(p).pin.includes(q) ||
          getParcelLocation(p).area.toLowerCase().includes(q)
      );
    }
    return list;
  }, [
    parcels,
    monthFilter,
    deliveryMonthFilter,
    dateFrom,
    dateTo,
    statusFilter,
    methodFilter,
    cityFilter,
    verifiedFilter,
    localMode,
    areaFilter,
    subAreaFilter,
    pinFilter,
    sevakFilter,
    preCallFilter,
    search,
  ]);

  const cityOptions = useMemo(() => {
    const s = new Set();
    parcels.forEach((p) => {
      const c = String(p.town_city || '').trim();
      if (c) s.add(c);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [parcels]);

  const filteredParcels = useMemo(() => {
    if (localBucket === 'all') return baseFilteredParcels;
    return baseFilteredParcels.filter((p) => matchesLocalBucket(p, localBucket));
  }, [baseFilteredParcels, localBucket]);

  const localCounts = useMemo(() => {
    const counts = Object.fromEntries(LOCAL_BUCKETS.map((b) => [b.key, 0]));
    counts.all = baseFilteredParcels.length;
    for (const parcel of baseFilteredParcels) {
      for (const bucket of LOCAL_BUCKETS) {
        if (bucket.key === 'all') continue;
        if (matchesLocalBucket(parcel, bucket.key)) counts[bucket.key] += 1;
      }
    }
    return counts;
  }, [baseFilteredParcels]);

  const allSelected =
    filteredParcels.length > 0 &&
    filteredParcels.every((p) => selectedIds.has(p.id));

  const selectedParcels = useMemo(
    () => parcels.filter((p) => selectedIds.has(p.id)),
    [parcels, selectedIds]
  );

  // Export only selected rows when any are checked; otherwise export all filtered rows in the active division.
  const exportParcels = useMemo(() => {
    if (selectedIds.size > 0) {
      return filteredParcels.filter((p) => selectedIds.has(p.id));
    }
    return filteredParcels;
  }, [filteredParcels, selectedIds]);

  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) filteredParcels.forEach((p) => next.delete(p.id));
      else filteredParcels.forEach((p) => next.add(p.id));
      return next;
    });
  };

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openWaModal = (parcel, preferredKey) => {
    const key = preferredKey || templateKeyForStatus(parcel.workflow_status);
    const tpl = PARCEL_WA_TEMPLATES.find((t) => t.key === key) || PARCEL_WA_TEMPLATES[0];
    setWaModalParcel(parcel);
    setWaTemplateKey(key);
    setWaMessage(tpl.build(parcel));
  };

  const handleSelectWaTemplate = (key) => {
    if (!waModalParcel) return;
    const tpl = PARCEL_WA_TEMPLATES.find((t) => t.key === key) || PARCEL_WA_TEMPLATES[0];
    setWaTemplateKey(key);
    setWaMessage(tpl.build(waModalParcel));
  };

  const handleSendWa = async () => {
    if (!waModalParcel || !waMessage.trim()) return;
    const digits = getParcelDigits(waModalParcel);
    if (!digits) {
      toast.error('Valid WhatsApp / mobile number not found for this devotee.');
      return;
    }
    setWaSending(true);
    try {
      await apiRequest('/api/devotees/communicate', {
        method: 'POST',
        body: JSON.stringify({
          devoteeId: waModalParcel.devotee_id,
          phone: digits,
          message: waMessage.trim(),
          category: 'parcel',
          subType: waTemplateKey,
        }),
      }).catch(() => {});
      const url = `https://wa.me/${digits}?text=${encodeURIComponent(waMessage.trim())}`;
      window.open(url, '_blank', 'noopener,noreferrer');
      toast.success(`WhatsApp opened for ${waModalParcel.full_name}`);
      setWaModalParcel(null);
    } finally {
      setWaSending(false);
    }
  };

  const openCallModal = (parcel) => {
    setCallModalParcel(parcel);
    setCallOutcome('Completed');
    setCallNote('');
  };

  const handleSaveCallLog = async () => {
    if (!callModalParcel) return;
    setCallSaving(true);
    try {
      await apiRequest('/api/devotees/call-log', {
        method: 'POST',
        body: JSON.stringify({
          devoteeId: callModalParcel.devotee_id,
          devoteeName: callModalParcel.full_name,
          phone: callModalParcel.contact_no || '',
          purpose: 'Parcel Confirmation Call',
          outcome: callOutcome,
          notes: callNote,
        }),
      });
      toast.success(`Call logged (${callOutcome}) for ${callModalParcel.full_name}`);
      setCallModalParcel(null);
    } catch (err) {
      toast.error(err.message || 'Failed to log call');
    } finally {
      setCallSaving(false);
    }
  };

  const handleQuickStatusChange = async (parcel, nextStatus) => {
    try {
      await apiRequest(`/api/parcels/${parcel.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ workflow_status: nextStatus }),
      });
      toast.success(`${parcel.parcel_code || parcel.full_name} → ${nextStatus}`);
      await loadAll();
    } catch (err) {
      toast.error(err.message || 'Failed to update status');
    }
  };

  const handleQuickAwbSave = async (parcel, suffix) => {
    const nextAwb = suffix ? `${AWB_FIXED_PREFIX}${suffix}` : null;
    const nextTrackingUrl = nextAwb
      ? `https://www.delhivery.com/track/package/${nextAwb}`
      : null;
    try {
      await apiRequest(`/api/parcels/${parcel.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          awb_number: nextAwb,
          tracking_url: nextTrackingUrl,
        }),
      });
      toast.success(
        nextAwb
          ? `AWB updated: ${nextAwb}`
          : `AWB cleared for ${parcel.full_name}`
      );
      await loadAll();
    } catch (err) {
      toast.error(err.message || 'Failed to update AWB number');
    }
  };

  const handleBulkAssign = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (!bulkMethod && !bulkStatus) {
      toast.error('Choose a delivery method or status to apply.');
      return;
    }
    setBulkBusy(true);
    try {
      const res = await apiRequest('/api/parcels/bulk-assign', {
        method: 'POST',
        body: JSON.stringify({
          ids,
          delivery_method: bulkMethod || undefined,
          workflow_status: bulkStatus || undefined,
        }),
      });
      toast.success(`Updated ${res.updated} parcel(s).`);
      setSelectedIds(new Set());
      setBulkMethod('');
      setBulkVolunteer('');
      setBulkStatus('');
      await loadAll();
    } catch (err) {
      toast.error(err.message || 'Bulk assignment failed');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const ok = await confirm({
      title: 'Delete Selected Parcels?',
      message: `Remove ${ids.length} selected parcel${ids.length === 1 ? '' : 's'} from active parcels? This archives the records and keeps their history.`,
      confirmText: 'Yes, Delete',
      variant: 'danger',
    });
    if (!ok) return;
    setBulkBusy(true);
    try {
      const res = await apiRequest('/api/parcels/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      });
      toast.success(`Deleted ${res.deleted} parcel(s).`);
      setSelectedIds(new Set());
      await loadAll();
      window.dispatchEvent(new Event('cms:parcel-updated'));
    } catch (err) {
      toast.error(err.message || 'Bulk delete failed');
    } finally {
      setBulkBusy(false);
    }
  };

  const runDuplicateScan = async () => {
    setScanOpen(true);
    setScanLoading(true);
    try {
      const res = await apiRequest('/api/parcels/duplicates', { cache: false });
      setScanGroups(res.groups || []);
      toast.success(`Scan complete: ${res.groups?.length || 0} duplicate group(s) found.`);
    } catch (err) {
      toast.error(err.message || 'Duplicate scan failed');
    } finally {
      setScanLoading(false);
    }
  };

  const archiveDuplicateExtras = async (group) => {
    const ids = group.parcels.slice(1).map((p) => p.id);
    if (ids.length === 0) return;
    const ok = await confirm({
      title: 'Archive Duplicate Parcels?',
      message: `Keep ${group.parcels[0].parcel_code || 'the first parcel'} and archive ${ids.length} duplicate parcel(s)? History will be preserved.`,
      confirmText: 'Yes, Archive',
      variant: 'warning',
    });
    if (!ok) return;
    try {
      await apiRequest('/api/parcels/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      });
      toast.success(`${ids.length} duplicate parcel(s) archived.`);
      await runDuplicateScan();
      await loadAll();
    } catch (err) {
      toast.error(err.message || 'Failed to archive duplicates');
    }
  };

  const getExportContext = () => {
    const divisionLabel = localMode
      ? 'Local Seva'
      : methodFilter === 'delhivery'
      ? 'Courier Seva'
      : 'All Parcels';
    const divisionToken = localMode
      ? 'Local_Seva'
      : methodFilter === 'delhivery'
      ? 'Courier_Seva'
      : 'All';
    const isSelection = selectedIds.size > 0;
    const scopeSuffix = isSelection ? '_Selected' : '';
    const dateStamp = new Date().toISOString().slice(0, 10);
    return { divisionLabel, divisionToken, isSelection, scopeSuffix, dateStamp };
  };

  const buildParcelExportRecords = (rows) =>
    rows.map((p, idx) => {
      const geo = locationMap.get(p.devotee_id);
      const dist = geo?.distance_km ?? getDevoteeDistanceKm(p);
      const loc = getParcelLocation(p);
      const addr = String(p.full_address || '').trim();
      const city = String(p.town_city || '').trim();
      const fullAddr =
        addr && city && addr.toLowerCase().includes(city.toLowerCase())
          ? addr
          : [addr, city].filter(Boolean).join(', ');
      const isAnniv = /anniv/i.test(`${p.occasion || ''} ${p.parcel_category || ''}`);
      const rawOcc = isAnniv
        ? p.anniversary_iso || p.anniversary_raw || p.anniversary_date
        : p.dob_iso || p.dob_raw || p.dob;
      const occDate = rawOcc ? formatOccasionDate(rawOcc) : '';
      const dispRaw = p.dispatched_at || p.dispatch_date;
      return {
        SL: idx + 1,
        'Parcel Code': p.parcel_code || '',
        'Devotee ID': p.devotee_code || '',
        'Devotee Name': p.full_name || '',
        'Mobile Number': p.contact_no || p.whatsapp_no || '',
        City: city,
        'Area / Locality': loc.area || '',
        'Sub-Area': loc.subArea || '',
        'PIN Code': loc.pin || '',
        Address: fullAddr,
        'Distance (km)': dist ?? '',
        Category: p.parcel_category || '',
        'Occasion Date': occDate === '—' ? '' : occDate,
        'Delivery Method':
          p.delivery_method === 'delhivery'
            ? 'Courier Seva (Delhivery)'
            : 'Local Seva (Self Delivery)',
        Status: parcelDisplayStatus(p),
        'AWB Number': p.awb_number || '',
        'Dispatch Date': dispRaw ? formatShortDate(dispRaw) : '',
        'Delivered Date': p.delivered_at ? formatShortDate(p.delivered_at) : '',
        'Sevak / Volunteer': p.assigned_volunteer_name || '',
        'Trip Code': p.trip_code || '',
      };
    });

  const handleExportCsv = () => {
    if (exportParcels.length === 0) return;
    setExporting('csv');
    try {
      const records = buildParcelExportRecords(exportParcels);
      const headers = Object.keys(records[0]);
      const escape = (v) =>
        `"${String(v ?? '').replace(/\r?\n/g, ' ').replace(/"/g, '""')}"`;
      const lines = [
        headers.map(escape).join(','),
        ...records.map((rec) => headers.map((h) => escape(rec[h])).join(',')),
      ];
      const csv = `\uFEFF${lines.join('\r\n')}`;
      const { isSelection, divisionToken, scopeSuffix, dateStamp } = getExportContext();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ISKCON_Parcels_${divisionToken}${scopeSuffix}_${dateStamp}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(
        `Exported ${exportParcels.length} ${isSelection ? 'selected ' : ''}parcel(s) to CSV.`
      );
    } catch (err) {
      toast.error(err.message || 'Failed to export CSV');
    } finally {
      setExporting('');
    }
  };

  const handleExportExcel = async () => {
    if (exportParcels.length === 0) return;
    setExporting('xlsx');
    try {
      const mod = await import('xlsx');
      const XLSX = mod.default?.utils ? mod.default : mod;
      const records = buildParcelExportRecords(exportParcels);
      const headers = Object.keys(records[0]);
      const sheet = XLSX.utils.json_to_sheet(records);
      sheet['!cols'] = headers.map((h) => {
        const maxLen = records.reduce(
          (acc, row) => Math.max(acc, String(row[h] ?? '').length),
          h.length
        );
        return { wch: Math.min(Math.max(maxLen + 3, 10), 42) };
      });
      const { divisionLabel, divisionToken, isSelection, scopeSuffix, dateStamp } =
        getExportContext();
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, divisionLabel.slice(0, 31));
      XLSX.writeFile(
        book,
        `ISKCON_Parcels_${divisionToken}${scopeSuffix}_${dateStamp}.xlsx`
      );
      toast.success(
        `Exported ${exportParcels.length} ${isSelection ? 'selected ' : ''}parcel(s) to Excel.`
      );
    } catch (err) {
      toast.error(err.message || 'Failed to export Excel');
    } finally {
      setExporting('');
    }
  };

  const handleExportPdf = async () => {
    if (exportParcels.length === 0) return;
    setExporting('pdf');
    try {
      const monthName =
        monthFilter !== 'all' ? MONTHS[Number(monthFilter) - 1] : 'All Months';
      const monthToken = monthName.replace(/\s+/g, '');
      const { divisionLabel, divisionToken, isSelection, scopeSuffix, dateStamp } =
        getExportContext();
      const uniqueCats = [
        ...new Set(exportParcels.map((p) => p.parcel_category).filter(Boolean)),
      ];
      const reportTitle = localMode
        ? uniqueCats.length === 1
          ? `Local Seva — ${uniqueCats[0]}`
          : 'Local Seva Parcels'
        : uniqueCats.length === 1
        ? uniqueCats[0]
        : `${divisionLabel} Parcels`;
      await exportParcelsPdf(exportParcels, {
        subtitle: `${exportParcels.length} ${isSelection ? 'selected ' : ''}parcel(s) · ${divisionLabel}${
          localBucket !== 'all' ? ` · Status: ${LOCAL_BUCKETS.find((b) => b.key === localBucket)?.label || localBucket}` : ''
        }${search ? ` · Search: ${search}` : ''}`,
        monthLabel:
          deliveryMonthFilter !== 'all'
            ? `Delivered: ${MONTHS[Number(deliveryMonthFilter) - 1]}`
            : `Month: ${monthName}`,
        reportTitle,
        accent: 'green',
        filename: `ISKCON_Parcels_${divisionToken}${scopeSuffix}_${monthToken}_${dateStamp}.pdf`,
      });
      toast.success(
        `Exported ${exportParcels.length} ${isSelection ? 'selected ' : ''}parcel(s) to PDF.`
      );
    } catch (err) {
      toast.error(err.message || 'Failed to export PDF');
    } finally {
      setExporting('');
    }
  };

  // Route Map stops: selected parcels if any selected, otherwise all mapped parcels in filter
  const routeStops = useMemo(() => {
    const source =
      selectedIds.size > 0
        ? parcels.filter((p) => selectedIds.has(p.id))
        : filteredParcels;
    const stops = [];
    for (const p of source) {
      const geo = locationMap.get(p.devotee_id);
      const lat = geo?.latitude ?? Number(p.latitude);
      const lng = geo?.longitude ?? Number(p.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0) {
        const distKm =
          geo?.distance_km ??
          getDevoteeDistanceKm(p) ??
          Number(haversineKm(TEMPLE, { lat, lng }).toFixed(1));
        stops.push({ ...p, lat, lng, distKm });
      }
    }
    return stops;
  }, [parcels, filteredParcels, selectedIds, locationMap]);

  const routePositions = useMemo(() => {
    if (routeStops.length === 0) return [];
    return [[TEMPLE.lat, TEMPLE.lng], ...routeStops.map((s) => [s.lat, s.lng])];
  }, [routeStops]);

  const totalRouteKm = useMemo(() => {
    let prev = TEMPLE;
    let sum = 0;
    for (const s of routeStops) {
      sum += haversineKm(prev, s);
      prev = s;
    }
    return Number(sum.toFixed(1));
  }, [routeStops]);

  const fullRouteUrl = useMemo(() => buildGoogleMapsRouteUrl(routeStops), [routeStops]);

  const handleCreateTrip = async (e) => {
    e.preventDefault();
    const targetIds =
      selectedIds.size > 0
        ? Array.from(selectedIds)
        : routeStops.map((s) => s.id);
    if (targetIds.length === 0) {
      toast.error('Select at least one parcel to build a temple delivery trip.');
      return;
    }
    setCreatingTrip(true);
    try {
      const res = await apiRequest('/api/parcels/trips', {
        method: 'POST',
        body: JSON.stringify({
          trip_name: tripName.trim(),
          trip_date: tripDate,
          volunteer_id: tripVolunteer || null,
          parcel_ids: targetIds,
          total_distance_km: totalRouteKm,
          notes: tripNotes,
        }),
      });
      toast.success(`Trip ${res.trip.trip_code} created with ${targetIds.length} stop(s)!`);
      setTripName('');
      setTripNotes('');
      setSelectedIds(new Set());
      await loadAll();
    } catch (err) {
      toast.error(err.message || 'Failed to create trip');
    } finally {
      setCreatingTrip(false);
    }
  };

  const handleCreateTripFromPlanner = async (payload) => {
    try {
      const res = await apiRequest('/api/parcels/trips', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      toast.success(
        `Trip ${res.trip.trip_code} created with ${payload.parcel_ids?.length || 0} stop(s)!`
      );
      setSelectedIds(new Set());
      await loadAll();
      return res.trip;
    } catch (err) {
      toast.error(err.message || 'Failed to create trip');
      return null;
    }
  };

  const handleUpdateTripStatus = async (trip, nextStatus) => {
    if (nextStatus === 'Completed') {
      const total = Number(trip.stop_count || trip.total_stops || 0);
      const done = Number(trip.delivered_count || 0);
      if (total > done) {
        const ok = await confirm({
          title: `Complete Trip ${trip.trip_code}?`,
          message: `${total - done} parcel(s) in this trip are still not marked Delivered. Do you want to mark the trip Completed anyway?`,
          confirmText: 'Complete Trip',
        });
        if (!ok) return;
      }
    }
    try {
      await apiRequest(`/api/parcels/trips/${trip.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      toast.success(`Trip ${trip.trip_code} marked ${nextStatus}`);
      await loadAll();
    } catch (err) {
      toast.error(err.message || 'Failed to update trip');
    }
  };

  const dashSummary = dashboard?.summary || {};
  const durgapurCareCount = useMemo(
    () => parcels.filter((p) => p.delivery_method !== 'delhivery').length,
    [parcels]
  );
  const courierCareCount = useMemo(
    () => parcels.filter((p) => p.delivery_method === 'delhivery').length,
    [parcels]
  );

  return (
    <div className="space-y-6">
      {/* 3-Way Parcel Division: All Parcels | Local Seva | Courier Seva */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {canAllParcels && (
          <button
            type="button"
            onClick={() => {
              setMethodFilter('all');
              setSelectedIds(new Set());
              syncParcelUrl('all');
            }}
            className={`group flex items-center justify-between gap-3 rounded-2xl border p-4 text-left transition active:scale-[0.99] ${
              methodFilter === 'all'
                ? 'border-indigo-600 bg-gradient-to-br from-indigo-600 to-indigo-700 text-white shadow-md ring-2 ring-indigo-600/30'
                : 'border-slate-200 border-l-4 border-l-indigo-500 bg-white text-slate-800 hover:bg-indigo-50/40'
            }`}
          >
            <div className="flex items-center gap-3">
              <span
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  methodFilter === 'all'
                    ? 'bg-white/20 text-white'
                    : 'bg-indigo-50 text-indigo-600'
                }`}
              >
                <Package className="h-5 w-5" />
              </span>
              <div>
                <div className="text-sm font-extrabold tracking-tight">All Parcels</div>
                <div
                  className={`text-[11px] font-medium ${
                    methodFilter === 'all' ? 'text-indigo-100' : 'text-slate-500'
                  }`}
                >
                  Complete Parcel Overview
                </div>
              </div>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${
                methodFilter === 'all'
                  ? 'bg-white/20 text-white'
                  : 'bg-indigo-50 text-indigo-700'
              }`}
            >
              {parcels.length}
            </span>
          </button>
        )}

        {canDurgapurCare && (
          <button
            type="button"
            onClick={() => {
              setMethodFilter('self_delivery');
              setStatusFilter('all');
              setSelectedIds(new Set());
              syncParcelUrl('self_delivery');
            }}
            className={`group flex items-center justify-between gap-3 rounded-2xl border p-4 text-left transition active:scale-[0.99] ${
              methodFilter === 'self_delivery'
                ? 'border-emerald-600 bg-gradient-to-br from-emerald-600 to-teal-600 text-white shadow-md ring-2 ring-emerald-600/30'
                : 'border-slate-200 border-l-4 border-l-emerald-500 bg-white text-slate-800 hover:bg-emerald-50/40'
            }`}
          >
            <div className="flex items-center gap-3">
              <span
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  methodFilter === 'self_delivery'
                    ? 'bg-white/20 text-white'
                    : 'bg-emerald-50 text-emerald-600'
                }`}
              >
                <Bike className="h-5 w-5" />
              </span>
              <div>
                <div className="text-sm font-extrabold tracking-tight">Local Seva</div>
                <div
                  className={`text-[11px] font-medium ${
                    methodFilter === 'self_delivery' ? 'text-emerald-100' : 'text-slate-500'
                  }`}
                >
                  Home Delivery
                </div>
              </div>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${
                methodFilter === 'self_delivery'
                  ? 'bg-white/20 text-white'
                  : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              {durgapurCareCount}
            </span>
          </button>
        )}

        {canCourierCare && (
          <button
            type="button"
            onClick={() => {
              setMethodFilter('delhivery');
              setSelectedIds(new Set());
              syncParcelUrl('delhivery');
            }}
            className={`group flex items-center justify-between gap-3 rounded-2xl border p-4 text-left transition active:scale-[0.99] ${
              methodFilter === 'delhivery'
                ? 'border-sky-600 bg-gradient-to-br from-sky-600 to-blue-600 text-white shadow-md ring-2 ring-sky-600/30'
                : 'border-slate-200 border-l-4 border-l-sky-500 bg-white text-slate-800 hover:bg-sky-50/40'
            }`}
          >
            <div className="flex items-center gap-3">
              <span
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  methodFilter === 'delhivery'
                    ? 'bg-white/20 text-white'
                    : 'bg-sky-50 text-sky-600'
                }`}
              >
                <Truck className="h-5 w-5" />
              </span>
              <div>
                <div className="text-sm font-extrabold tracking-tight">Courier Seva</div>
                <div
                  className={`text-[11px] font-medium ${
                    methodFilter === 'delhivery' ? 'text-sky-100' : 'text-slate-500'
                  }`}
                >
                  Delhivery &amp; Courier Dispatch
                </div>
              </div>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${
                methodFilter === 'delhivery'
                  ? 'bg-white/20 text-white'
                  : 'bg-sky-50 text-sky-700'
              }`}
            >
              {courierCareCount}
            </span>
          </button>
        )}
      </div>

      {/* Parcel status cards / chips (All Parcels, Local Seva, Courier Seva) */}
      <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/80">
        <div className="mb-2 flex items-center gap-2 px-1">
          <MapPin
            className={`h-3.5 w-3.5 ${
              methodFilter === 'delhivery'
                ? 'text-sky-600'
                : methodFilter === 'all'
                ? 'text-indigo-600'
                : 'text-emerald-600'
            }`}
          />
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
            {methodFilter === 'delhivery'
              ? 'Courier Delivery Status'
              : methodFilter === 'all'
              ? 'All Parcels Status'
              : 'Local Delivery Status'}
          </span>
          {localMode && (
            <span className="text-[11px] text-slate-400">
              One area can hold many PIN codes; one PIN can serve many areas
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {LOCAL_BUCKETS.filter(
            (bucket) =>
              !localMode ||
              bucket.key !== 'pre_call_pending' ||
              (localCounts.pre_call_pending || 0) > 0
          ).map((bucket) => {
            const active = localBucket === bucket.key;
            const label =
              bucket.key === 'all'
                ? methodFilter === 'delhivery'
                  ? 'All Courier'
                  : methodFilter === 'all'
                  ? 'All Parcels'
                  : 'All Local'
                : bucket.label;
            return (
              <button
                key={bucket.key}
                type="button"
                onClick={() => {
                  setLocalBucket(bucket.key);
                  setSelectedIds(new Set());
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold ring-1 transition active:scale-95 ${
                  active
                    ? LOCAL_BUCKET_CLASSES[bucket.tone]
                    : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
                }`}
              >
                <span>{label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {localCounts[bucket.key] || 0}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. ALL PARCELS / LOCAL DELIVERY / COURIER CARE LIST */}
      <div className="space-y-4">
          {/* Filters & Reports (sticky while scrolling) */}
          <div className="sticky top-0 z-20 rounded-2xl bg-white/95 p-4 shadow-md ring-1 ring-slate-200/80 backdrop-blur-sm">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
              <div className="relative sm:col-span-2 lg:col-span-2">
                <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search parcel code, name, phone, city, AWB..."
                  className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-xs focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                title="Filter by Parcel (Birthday / Anniversary) Month"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">Parcel Month (All)</option>
                {MONTHS.map((mName, idx) => (
                  <option key={mName} value={String(idx + 1)}>
                    Parcel: {mName}
                  </option>
                ))}
              </select>

              <select
                value={deliveryMonthFilter}
                onChange={(e) => setDeliveryMonthFilter(e.target.value)}
                title="Filter by Delivery Month"
                className="w-full rounded-xl border border-emerald-300 bg-emerald-50/40 px-3 py-2 text-xs font-medium text-emerald-900 focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">Delivery Month (All)</option>
                {MONTHS.map((mName, idx) => (
                  <option key={mName} value={String(idx + 1)}>
                    Delivered: {mName}
                  </option>
                ))}
              </select>

              <select
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Cities</option>
                {cityOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              {localMode && (
                <>
                  <select
                    value={areaFilter}
                    onChange={(e) => {
                      setAreaFilter(e.target.value);
                      setSubAreaFilter('all');
                      setPinFilter('all');
                    }}
                    title="Filter by Area / Locality"
                    className="w-full rounded-xl border border-emerald-300 bg-emerald-50/40 px-3 py-2 text-xs font-medium text-emerald-900 focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="all">All Areas / Localities</option>
                    {areaOptions.map((area) => (
                      <option key={area} value={area}>
                        {area}
                      </option>
                    ))}
                  </select>
                  <select
                    value={pinFilter}
                    onChange={(e) => setPinFilter(e.target.value)}
                    disabled={pinOptions.length === 0}
                    title="Filter by PIN Code"
                    className="w-full rounded-xl border border-emerald-300 bg-emerald-50/40 px-3 py-2 text-xs font-medium text-emerald-900 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                  >
                    <option value="all">All PIN Codes</option>
                    {pinOptions.map((pin) => (
                      <option key={pin} value={pin}>
                        {pin}
                      </option>
                    ))}
                  </select>
                  <select
                    value={localBucket}
                    onChange={(e) => {
                      setLocalBucket(e.target.value);
                      setSelectedIds(new Set());
                    }}
                    title="Filter by Delivery Status"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="all">All Delivery Statuses</option>
                    {LOCAL_BUCKETS.filter(
                      (b) =>
                        b.key !== 'all' &&
                        (!localMode ||
                          b.key !== 'pre_call_pending' ||
                          (localCounts.pre_call_pending || 0) > 0)
                    ).map((b) => (
                      <option key={b.key} value={b.key}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                  {(areaFilter !== 'all' ||
                    subAreaFilter !== 'all' ||
                    pinFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setAreaFilter('all');
                        setSubAreaFilter('all');
                        setPinFilter('all');
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      <X className="h-3.5 w-3.5" /> Clear Local Filters
                    </button>
                  )}
                </>
              )}

              <div className="flex min-w-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-600 sm:col-span-2 lg:col-span-2">
                <span className="shrink-0 font-medium">Date</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  title="Delivery date from"
                  className="min-w-0 flex-1 bg-transparent text-xs focus:outline-none"
                />
                <span className="shrink-0 text-slate-400">to</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  title="Delivery date to"
                  className="min-w-0 flex-1 bg-transparent text-xs focus:outline-none"
                />
                {(dateFrom || dateTo) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDateFrom('');
                      setDateTo('');
                    }}
                    title="Clear date filter"
                    className="shrink-0 rounded-md px-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="flex items-center gap-2">
                {canEdit && filteredParcels.length > 0 && (
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                    />
                    Select All ({filteredParcels.length})
                  </label>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={runDuplicateScan}
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Duplicate Detector
                </button>
                <div
                  className="flex w-full flex-wrap items-center gap-2 rounded-2xl border border-slate-200/90 bg-slate-50/90 p-1.5 shadow-xs sm:w-auto"
                  role="group"
                  aria-label="Export options"
                >
                  <span className="inline-flex items-center gap-1.5 px-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Export
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold normal-case tracking-normal ${
                        selectedIds.size > 0
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-slate-200/80 text-slate-700'
                      }`}
                    >
                      {selectedIds.size > 0
                        ? `${exportParcels.length} selected`
                        : `${exportParcels.length} ${localMode ? 'Local' : 'all'}`}
                    </span>
                  </span>
                  <div className="grid w-full grid-cols-3 gap-1.5 sm:flex sm:w-auto sm:items-center">
                    <button
                      type="button"
                      disabled={exportParcels.length === 0 || Boolean(exporting)}
                      onClick={handleExportPdf}
                      title={
                        selectedIds.size > 0
                          ? `Export ${exportParcels.length} selected row(s) as PDF`
                          : `Export all ${exportParcels.length} record(s) as PDF`
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 shadow-xs transition hover:border-rose-300 hover:bg-rose-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {exporting === 'pdf' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileText className="h-3.5 w-3.5" />
                      )}
                      <span>Export PDF</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportParcels.length === 0 || Boolean(exporting)}
                      onClick={handleExportCsv}
                      title={
                        selectedIds.size > 0
                          ? `Export ${exportParcels.length} selected row(s) as CSV`
                          : `Export all ${exportParcels.length} record(s) as CSV`
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {exporting === 'csv' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      <span>Export CSV</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportParcels.length === 0 || Boolean(exporting)}
                      onClick={handleExportExcel}
                      title={
                        selectedIds.size > 0
                          ? `Export ${exportParcels.length} selected row(s) as Excel (.xlsx)`
                          : `Export all ${exportParcels.length} record(s) as Excel (.xlsx)`
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 shadow-xs transition hover:border-emerald-300 hover:bg-emerald-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {exporting === 'xlsx' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                      )}
                      <span>Export Excel</span>
                    </button>
                  </div>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    disabled={selectedIds.size === 0 || bulkBusy}
                    onClick={handleBulkDelete}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-700 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {bulkBusy ? 'Deleting...' : 'Delete Selected'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Bulk Assignment Toolbar */}
          {canEdit && selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/80 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-bold text-white">
                  {selectedIds.size} selected
                </span>
                <span className="text-xs font-semibold text-indigo-900">
                  Bulk Assign / Update
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={bulkMethod}
                  onChange={(e) => setBulkMethod(e.target.value)}
                  className="rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  <option value="">Method (Keep)</option>
                  <option value="self_delivery">Durgapur</option>
                  <option value="delhivery">Courier</option>
                </select>
                <button
                  type="button"
                  onClick={() => setBulkEditOpen(true)}
                  className="inline-flex items-center gap-1 rounded-xl border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </button>
                <select
                  value={bulkStatus}
                  onChange={(e) => setBulkStatus(e.target.value)}
                  className="rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  <option value="">Status (Keep)</option>
                  {PARCEL_STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={handleBulkAssign}
                  className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {bulkBusy ? 'Applying...' : 'Apply Bulk'}
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={async () => {
                    if (selectedIds.size === 0) return;
                    setBulkBusy(true);
                    try {
                      const res = await apiRequest('/api/smart-delivery/transfers', {
                        method: 'POST',
                        body: JSON.stringify({
                          parcel_ids: Array.from(selectedIds),
                        }),
                      });
                      const count = res.transferredCount || 0;
                      const dupes = res.skippedDuplicates || 0;
                      if (count > 0) {
                        toast.success(
                          `${count} devotee(s) sent to Smart Delivery${
                            dupes ? ` (${dupes} duplicate skipped)` : ''
                          }.`
                        );
                      } else if (dupes > 0) {
                        toast.info(
                          `All ${dupes} selected devotee(s) are already in Smart Delivery.`
                        );
                      }
                      setSelectedIds(new Set());
                    } catch (err) {
                      toast.error(err.message || 'Failed to send to Smart Delivery');
                    } finally {
                      setBulkBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Navigation className="h-3.5 w-3.5" />
                  SEND TO SMART DELIVERY
                </button>
                {!localMode && selectedParcels.some((p) => p.delivery_method === 'delhivery') && (
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={async () => {
                      if (selectedIds.size === 0) return;
                      const eligibleIds = selectedParcels
                        .filter((p) => p.delivery_method === 'delhivery')
                        .map((p) => p.id);
                      if (eligibleIds.length === 0) return;
                      try {
                        const res = await apiRequest('/api/calling/parcel/pre-call', {
                          method: 'POST',
                          body: JSON.stringify({ parcel_ids: eligibleIds }),
                        });
                        const skippedLocal = selectedIds.size - eligibleIds.length;
                        toast.success(
                          `${res.created_count || 0} parcel(s) sent to Pre-Calling${res.skipped ? ` (${res.skipped} duplicate skipped)` : ''}${skippedLocal ? ` (${skippedLocal} local skipped)` : ''}.`
                        );
                        setSelectedIds(new Set());
                      } catch (err) {
                        toast.error(err.message || 'Failed to send to pre-calling');
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <PhoneCall className="h-3.5 w-3.5" />
                    SEND TO PRE-CALLING
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {/* Parcel Rows */}
          <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                Loading parcels...
              </div>
            ) : filteredParcels.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                No parcels match your filters. Click <strong>Parcel</strong> on a devotee in Birthdays or Anniversaries to add them here.
              </div>
            ) : (
              <div className="max-h-[70vh] overflow-auto">
                <table className="w-full table-auto text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      {canEdit && (
                        <th className="w-9 px-2 py-2.5">
                          <span className="sr-only">Select</span>
                        </th>
                      )}
                      <th className="w-10 px-2 py-2.5 text-center">SL</th>
                      <th className="w-14 px-2 py-2.5">PHOTO</th>
                      <th className="w-[150px] max-w-[150px] px-2 py-2.5">DEVOTEE</th>
                      <th className="w-[145px] px-2 py-2.5">AWB / TRACKING</th>
                      <th className="hidden w-[110px] px-2 py-2.5 lg:table-cell">
                        {localMode ? 'AREA / PIN' : 'CITY'}
                      </th>
                      <th className="w-[128px] px-2 py-2.5">DELIVERY</th>
                      <th className="w-[130px] px-2 py-2.5">PARCEL</th>
                      <th className="w-[140px] px-2 py-2.5">DATES</th>
                      <th className="w-[110px] px-2 py-2.5">STATUS</th>
                      <th className="w-14 px-2 py-2.5 text-right">ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredParcels.map((p, idx) => {
                      const isDelhivery = p.delivery_method === 'delhivery';
                      const geo = locationMap.get(p.devotee_id);
                      const navUrl = buildGoogleMapsDirectionsUrl(
                        geo ? { ...p, latitude: geo.latitude, longitude: geo.longitude } : p
                      );
                      const hasPhone = Boolean(getParcelDigits(p));
                      const photo = p.photo_url || p.photo_raw || '';
                      const initials = (p.full_name || '?')
                        .split(/\s+/)
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((word) => word[0])
                        .join('')
                        .toUpperCase();
                      const isAnniversary = /anniv/i.test(
                        `${p.occasion || ''} ${p.parcel_category || ''}`
                      );
                      const occasionDate = formatOccasionDate(
                        isAnniversary
                          ? p.anniversary_iso || p.anniversary_raw || p.anniversary_date
                          : p.dob_iso || p.dob_raw || p.dob
                      );
                      const parcelLocation = getParcelLocation(p);
                      const displayStatus = parcelDisplayStatus(p);
                      const statusValue = displayStatus;
                      const statusOptions =
                        displayStatus === 'Pre-Calling Pending'
                          ? [displayStatus, ...PARCEL_STATUS_OPTIONS]
                          : PARCEL_STATUS_OPTIONS;

                      return (
                        <tr
                          key={p.id}
                          className={
                            selectedIds.has(p.id)
                              ? 'bg-indigo-50/40'
                              : 'hover:bg-slate-50/80'
                          }
                        >
                          {canEdit && (
                            <td className="px-2 py-2.5">
                              <input
                                type="checkbox"
                                checked={selectedIds.has(p.id)}
                                onChange={() => toggleSelectOne(p.id)}
                                aria-label={`Select ${p.full_name}`}
                                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                              />
                            </td>
                          )}
                          <td className="px-2 py-2.5 font-mono text-xs text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="px-2 py-2.5">
                            {photo ? (
                              <img
                                src={photo}
                                alt={p.full_name}
                                loading="lazy"
                                onClick={() =>
                                  openImage(photo, p.full_name, p.devotee_code)
                                }
                                title="Click to enlarge photo"
                                className="h-9 w-9 shrink-0 cursor-zoom-in rounded-full object-cover ring-1 ring-slate-200 transition hover:ring-2 hover:ring-indigo-400"
                              />
                            ) : (
                              <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                                {initials}
                              </span>
                            )}
                          </td>
                          <td className="w-[150px] max-w-[150px] px-2 py-2.5">
                            <div className="min-w-0">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span
                                  className="truncate font-semibold text-slate-900"
                                  title={p.full_name}
                                >
                                  {p.full_name}
                                </span>
                                {p.is_verified && (
                                  <span className="shrink-0 text-[11px] font-bold text-emerald-600" title="Verified">
                                    ✓
                                  </span>
                                )}
                              </div>
                              <div className="truncate font-mono text-[11px] text-slate-500">
                                {p.contact_no || '—'}
                              </div>
                            </div>
                          </td>
                          <td className="px-2 py-2.5">
                            {!isDelhivery ? (
                              <span className="inline-flex rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                Self
                              </span>
                            ) : canEdit ? (
                              <AwbInlineInput parcel={p} onSave={handleQuickAwbSave} />
                            ) : p.awb_number ? (
                              <a
                                href={
                                  p.tracking_url ||
                                  `https://www.delhivery.com/track/package/${p.awb_number}`
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-sky-700 hover:underline"
                              >
                                {p.awb_number}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="font-mono text-xs text-rose-600 font-bold" title="AWB required">
                                — *
                              </span>
                            )}
                          </td>
                          <td className="hidden max-w-[120px] px-2 py-2.5 lg:table-cell">
                            {localMode ? (
                              <div className="min-w-0">
                                <div
                                  className="truncate text-slate-700"
                                  title={parcelLocation.area || p.town_city || ''}
                                >
                                  {parcelLocation.area || p.town_city || '—'}
                                </div>
                                <div className="truncate font-mono text-[11px] text-slate-500">
                                  {parcelLocation.subArea
                                    ? `${parcelLocation.subArea} · `
                                    : ''}
                                  {parcelLocation.pin || 'No PIN'}
                                </div>
                              </div>
                            ) : (
                              <div className="truncate text-slate-700">
                                {p.town_city || '—'}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-2.5">
                            <span
                              className={`inline-flex whitespace-nowrap rounded-lg border px-2 py-1 text-xs font-semibold ${
                                isDelhivery
                                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                                  : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                              }`}
                            >
                              {isDelhivery ? (
                                <>
                                  Courier Care
                                  <span
                                    className="ml-0.5 font-bold text-rose-600"
                                    title="AWB tracking number is mandatory"
                                  >
                                    *
                                  </span>
                                </>
                              ) : (
                                'Durgapur Care'
                              )}
                            </span>
                          </td>
                          <td className="max-w-[140px] px-2 py-2.5">
                            <div className="truncate text-slate-700" title={p.parcel_category || ''}>
                              {p.parcel_category || '—'}
                            </div>
                            <div className="whitespace-nowrap text-[11px] text-slate-500">
                              {occasionDate}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2 py-2.5 text-[10px] leading-snug">
                            {(() => {
                              const addedDate = formatShortDate(p.created_at);
                              const preDate = formatShortDate(p.pre_call_at);
                              const dispDate = formatShortDate(
                                p.dispatched_at || p.dispatch_date
                              );
                              const delDate = formatShortDate(p.delivered_at);
                              const pendingDate = !delDate
                                ? formatShortDate(p.delivery_date)
                                : '';
                              const postDate = formatShortDate(p.post_call_at);
                              if (!addedDate && !preDate && !dispDate && !pendingDate && !delDate && !postDate) {
                                return <span className="text-slate-400">—</span>;
                              }
                              return (
                                <div className="flex flex-col gap-0.5">
                                  {addedDate && (
                                    <div className="text-slate-600">
                                      <span className="font-semibold">Added:</span>{' '}
                                      {addedDate}
                                    </div>
                                  )}
                                  {preDate && (
                                    <div className="text-amber-700">
                                      <span className="font-semibold">Pre-Call:</span>{' '}
                                      {preDate}
                                    </div>
                                  )}
                                  {dispDate && (
                                    <div className="text-sky-700">
                                      <span className="font-semibold">Dispatch:</span>{' '}
                                      {dispDate}
                                    </div>
                                  )}
                                  {pendingDate && (
                                    <div className="text-amber-700">
                                      <span className="font-semibold">Pending:</span>{' '}
                                      {pendingDate}
                                    </div>
                                  )}
                                  {delDate && (
                                    <div className="text-emerald-700">
                                      <span className="font-semibold">Delivered:</span>{' '}
                                      {delDate}
                                    </div>
                                  )}
                                  {postDate && (
                                    <div className="text-indigo-700">
                                      <span className="font-semibold">Post-Call:</span>{' '}
                                      {postDate}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2.5">
                            {canEdit ? (
                              <select
                                value={statusValue}
                                onChange={(e) =>
                                  handleQuickStatusChange(
                                    p,
                                    parcelStatusForStorage(
                                      e.target.value,
                                      p.delivery_method
                                    )
                                  )
                                }
                                title="Update parcel status"
                                className={`w-full rounded-lg border px-1.5 py-1 text-[11px] font-semibold focus:outline-none ${statusBadgeClass(
                                  displayStatus
                                )}`}
                              >
                                {statusOptions.map((s) => (
                                  <option key={s} value={s}>
                                    {s}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${statusBadgeClass(
                                  displayStatus
                                )}`}
                              >
                                {displayStatus}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2.5 text-right">
                            <div className="relative inline-block text-left" data-parcel-actions>
                              <button
                                type="button"
                                onClick={() =>
                                  setActionMenuId((prev) => (prev === p.id ? null : p.id))
                                }
                                title="Actions"
                                aria-label={`Actions for ${p.full_name}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700"
                              >
                                <MoreVertical className="h-4 w-4" />
                              </button>
                              {actionMenuId === p.id && (
                                <div className="absolute right-0 z-30 mt-1.5 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                                  {navUrl && (
                                    <a
                                      href={navUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      onClick={() => setActionMenuId(null)}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                                    >
                                      <Navigation className="h-3.5 w-3.5 text-indigo-600" />
                                      Navigate
                                    </a>
                                  )}
                                  {hasPhone && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActionMenuId(null);
                                        openWaModal(p);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-700"
                                    >
                                      <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                                      WhatsApp Message
                                    </button>
                                  )}
                                  {hasPhone && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActionMenuId(null);
                                        openCallModal(p);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-sky-50 hover:text-sky-700"
                                    >
                                      <PhoneCall className="h-3.5 w-3.5 text-sky-600" />
                                      Call &amp; Log
                                    </button>
                                  )}
                                  {!localMode && isDelhivery && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        setActionMenuId(null);
                                        try {
                                          const res = await apiRequest('/api/calling/parcel/pre-call', {
                                            method: 'POST',
                                            body: JSON.stringify({ parcel_id: p.id }),
                                          });
                                          toast.success(
                                            res.created
                                              ? 'Sent to Pre-Calling'
                                              : 'Pre-Calling entry already exists'
                                          );
                                        } catch (err) {
                                          toast.error(err.message || 'Failed to send to pre-calling');
                                        }
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-violet-50 hover:text-violet-700"
                                    >
                                      <Send className="h-3.5 w-3.5 text-violet-600" />
                                      Send to Pre-Calling
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActionMenuId(null);
                                      setDetailParcel(p);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100"
                                  >
                                    <Pencil className="h-3.5 w-3.5 text-slate-500" />
                                    Edit Details
                                  </button>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

      {scanOpen && (
        <div className="fixed inset-0 z-[68] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
          <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Sparkles className="h-4 w-4" /></span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Duplicate Detector</h3>
                  <p className="text-[11px] text-slate-500">Smart matching by name, phone and parcel year</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={runDuplicateScan} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600">Re-scan</button>
                <button type="button" onClick={() => setScanOpen(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
              </div>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {scanLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Scanning parcels...</div>
              ) : scanGroups.length === 0 ? (
                <div className="rounded-xl bg-emerald-50 px-4 py-6 text-center text-xs font-semibold text-emerald-700">No duplicate parcels found.</div>
              ) : (
                scanGroups.map((group, idx) => (
                  <div key={`${group.name_key}-${group.phone_key}-${idx}`} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-900">{group.parcels?.[0]?.full_name || 'Unknown'}</div>
                        <div className="text-[11px] text-slate-500">{group.reason} · {group.parcel_count} parcel(s)</div>
                      </div>
                      {canEdit && group.parcels.length > 1 && (
                        <button type="button" onClick={() => archiveDuplicateExtras(group)} className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700">
                          Archive {group.parcels.length - 1} duplicate(s)
                        </button>
                      )}
                    </div>
                    <div className="mt-2 space-y-1">
                      {group.parcels.map((p, pIdx) => (
                        <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-[11px] ring-1 ring-slate-200">
                          <span className="font-mono font-semibold text-slate-700">{p.parcel_code || `PCL-${p.id}`}</span>
                          <span className="text-slate-500">{parcelDisplayStatus(p)} · {p.delivery_method}</span>
                          <span className={pIdx === 0 ? 'font-bold text-emerald-700' : 'font-bold text-rose-700'}>
                            {pIdx === 0 ? 'Keep' : 'Duplicate'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="border-t border-slate-100 px-5 py-2.5 text-[10px] text-slate-400">
              Archiving keeps parcel history and audit records. No record is permanently deleted.
            </div>
          </div>
        </div>
      )}

      <BulkEditParcelsModal
        open={bulkEditOpen}
        onClose={() => setBulkEditOpen(false)}
        parcels={selectedParcels}
        volunteers={volunteers}
        onCompleted={(res) => {
          toast.success(`Updated ${res.updated} parcel(s).`);
          setBulkEditOpen(false);
          setSelectedIds(new Set());
          loadAll();
        }}
      />

      <ParcelDetailModal
        parcel={detailParcel}
        isOpen={Boolean(detailParcel)}
        onClose={() => setDetailParcel(null)}
        volunteers={volunteers}
        canEdit={canEdit}
        onUpdated={(p) => {
          toast.success(`Updated ${p.parcel_code || p.full_name}`);
          loadAll();
        }}
      />

      {/* Auto-Generated WhatsApp Message Modal */}
      {waModalParcel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <div className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
                  <MessageCircle className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    WhatsApp Message — {waModalParcel.full_name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Current Status: <strong>{parcelDisplayStatus(waModalParcel)}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWaModalParcel(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Message Template (Auto-selected by status)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {PARCEL_WA_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.key}
                      type="button"
                      onClick={() => handleSelectWaTemplate(tpl.key)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                        waTemplateKey === tpl.key
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Message Preview (Editable)
                </label>
                <textarea
                  rows={4}
                  value={waMessage}
                  onChange={(e) => setWaMessage(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-3 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setWaModalParcel(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={waSending || !waMessage.trim()}
                  onClick={handleSendWa}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {waSending ? 'Opening...' : 'Send on WhatsApp'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Call & Log Outcome Modal */}
      {callModalParcel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <div className="rounded-xl bg-sky-50 p-2 text-sky-600">
                  <PhoneCall className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Call — {callModalParcel.full_name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {callModalParcel.contact_no || '—'} · {parcelDisplayStatus(callModalParcel)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCallModalParcel(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              {callModalParcel.contact_no && (
                <a
                  href={`tel:${String(callModalParcel.contact_no).replace(/\D/g, '')}`}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 py-2.5 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  <Phone className="h-4 w-4" />
                  Call Now ({callModalParcel.contact_no})
                </a>
              )}

              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-700">
                  Call Outcome
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCallOutcome('Completed')}
                    className={`rounded-xl border py-2 text-xs font-bold transition ${
                      callOutcome === 'Completed'
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    }`}
                  >
                    Completed
                  </button>
                  <button
                    type="button"
                    onClick={() => setCallOutcome('Pending')}
                    className={`rounded-xl border py-2 text-xs font-bold transition ${
                      callOutcome === 'Pending'
                        ? 'border-rose-600 bg-rose-600 text-white'
                        : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                    }`}
                  >
                    Pending
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Optional Call Note
                </label>
                <input
                  type="text"
                  value={callNote}
                  onChange={(e) => setCallNote(e.target.value)}
                  placeholder="e.g. Confirmed delivery address"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCallModalParcel(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={callSaving}
                  onClick={handleSaveCallLog}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {callSaving ? 'Saving...' : 'Save Call Log'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
