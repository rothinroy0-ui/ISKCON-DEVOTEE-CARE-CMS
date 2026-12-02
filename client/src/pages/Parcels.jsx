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
import ParcelDetailModal, {
  DELHIVERY_STATUSES,
  SELF_DELIVERY_STATUSES,
} from '../components/ParcelDetailModal';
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

function statusBadgeClass(status) {
  if (status === 'Delivered') {
    return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  }
  if (status === 'In Transit' || status === 'Out for Delivery' || status === 'Handed Over') {
    return 'bg-amber-50 text-amber-700 ring-amber-200';
  }
  if (status === 'Dispatched') {
    return 'bg-sky-50 text-sky-700 ring-sky-200';
  }
  if (status === 'Failed' || status === 'Returned' || status === 'Return') {
    return 'bg-rose-50 text-rose-700 ring-rose-200';
  }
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

const PARCEL_STATUS_GROUPS = [
  'Pending',
  'Dispatched',
  'In Transit',
  'Delivered',
  'Returned or Failed',
];

// Compact set shown in the parcel table Status column.
const PARCEL_TABLE_STATUSES = [
  'Pending',
  'Dispatched',
  'In Transit',
  'Delivered',
  'Returned or Failed',
];

function statusForStorage(label) {
  if (label === 'Pending') return 'Ready for Dispatch';
  if (label === 'Returned or Failed' || label === 'Return') return 'Returned';
  return label;
}

function parcelStatusGroup(status) {
  const raw = String(status || '').trim().toLowerCase();
  if (raw === 'delivered') return 'Delivered';
  if (['returned', 'failed', 'rescheduled', 'returned or failed'].includes(raw)) return 'Returned or Failed';
  if (raw === 'in transit') return 'In Transit';
  if (['handed over', 'volunteer assigned', 'out for delivery', 'dispatched'].includes(raw)) {
    return 'Dispatched';
  }
  return 'Pending';
}

// Local Delivery work buckets shown as cards/chips above the table.
const LOCAL_BUCKETS = [
  { key: 'all', label: 'All Local', tone: 'indigo' },
  { key: 'ready', label: 'Ready', tone: 'sky' },
  { key: 'assigned', label: 'Assigned', tone: 'violet' },
  { key: 'pre_call_pending', label: 'Pre-Call Pending', tone: 'amber' },
  { key: 'out_for_delivery', label: 'Out for Delivery', tone: 'orange' },
  { key: 'delivered', label: 'Delivered', tone: 'emerald' },
  { key: 'failed', label: 'Failed', tone: 'rose' },
  { key: 'returned', label: 'Returned', tone: 'slate' },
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

// Exact self-delivery statuses that can be set from the Local Delivery table.
const LOCAL_TABLE_STATUSES = [
  'Registered',
  'Ready for Delivery',
  'Volunteer Assigned',
  'Out for Delivery',
  'Delivered',
  'Failed',
  'Rescheduled',
  'Returned',
];

function localParcelFlags(parcel) {
  const status = String(parcel.workflow_status || '').trim().toLowerCase();
  const group = parcelStatusGroup(parcel.workflow_status);
  const delivered = group === 'Delivered' || parcel.gift_status === 'delivered';
  const failed = status === 'failed';
  const returned = status === 'returned';
  const outForDelivery = status === 'out for delivery';
  const assigned = Boolean(
    parcel.assigned_volunteer_id ||
      (parcel.assigned_volunteer_name && String(parcel.assigned_volunteer_name).trim())
  );
  const terminal = delivered || failed || returned;
  const preCallPending = !terminal && !parcel.pre_call_completed;
  const ready = !terminal && !outForDelivery && !assigned;

  return {
    delivered,
    failed,
    returned,
    outForDelivery,
    assigned,
    preCallPending,
    ready,
    terminal,
  };
}

function matchesLocalBucket(parcel, bucket) {
  if (bucket === 'all') return true;
  const flags = localParcelFlags(parcel);
  if (bucket === 'delivered') return flags.delivered;
  if (bucket === 'failed') return flags.failed;
  if (bucket === 'returned') return flags.returned;
  if (bucket === 'out_for_delivery') return flags.outForDelivery && !flags.terminal;
  if (bucket === 'assigned') return flags.assigned && !flags.terminal && !flags.outForDelivery;
  if (bucket === 'ready') return flags.ready;
  if (bucket === 'pre_call_pending') return flags.preCallPending;
  return true;
}

export default function Parcels({ user }) {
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
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const canAllParcels = hasPermission(user, 'parcels');
  const canDurgapurCare = hasPermission(user, 'parcels_durgapur') || canAllParcels;
  const canCourierCare = hasPermission(user, 'parcels_courier') || canAllParcels;
  const canParcelSeva = hasPermission(user, 'parcels_seva') || canAllParcels;

  const defaultMethodFilter = canAllParcels
    ? 'all'
    : canDurgapurCare
    ? 'self_delivery'
    : canCourierCare
    ? 'delhivery'
    : canParcelSeva
    ? 'parcel_seva'
    : 'all';

  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState(defaultMethodFilter);
  const [verifiedFilter, setVerifiedFilter] = useState('all');
  const [cityFilter, setCityFilter] = useState('all');
  const [parcelSevaTab, setParcelSevaTab] = useState('pending');
  const [actionMenuId, setActionMenuId] = useState(null);

  // Local Delivery hierarchy filters
  const [localBucket, setLocalBucket] = useState('all');
  const [areaFilter, setAreaFilter] = useState('all');
  const [subAreaFilter, setSubAreaFilter] = useState('all');
  const [pinFilter, setPinFilter] = useState('all');
  const [sevakFilter, setSevakFilter] = useState('all');
  const [preCallFilter, setPreCallFilter] = useState('all');
  const [locationRows, setLocationRows] = useState([]);

  const localMode = methodFilter === 'self_delivery';

  // Selection & Bulk Assignment
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkMethod, setBulkMethod] = useState('');
  const [bulkVolunteer, setBulkVolunteer] = useState('');
  const [bulkStatus, setBulkStatus] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);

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
        const rawDate = p.delivery_date || p.dispatch_date || p.updated_at || p.created_at;
        if (!rawDate) return false;
        const d = new Date(rawDate);
        return !Number.isNaN(d.getTime()) && d.getMonth() + 1 === targetMonth;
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
      list = list.filter((p) => parcelStatusGroup(p.workflow_status) === statusFilter);
    }
    if (methodFilter === 'delhivery') {
      list = list.filter((p) => p.delivery_method === 'delhivery');
    } else if (methodFilter === 'self_delivery') {
      list = list.filter((p) => p.delivery_method !== 'delhivery');
    } else if (methodFilter === 'parcel_seva') {
      list = list.filter((p) => Boolean(p.is_parcel_seva));
      if (parcelSevaTab === 'pending') {
        list = list.filter((p) => parcelStatusGroup(p.workflow_status) !== 'Delivered');
      } else if (parcelSevaTab === 'completed') {
        list = list.filter((p) => parcelStatusGroup(p.workflow_status) === 'Delivered');
      }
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
          const flags = localParcelFlags(p);
          if (preCallFilter === 'completed') return Boolean(p.pre_call_completed);
          if (preCallFilter === 'not_started') return !p.pre_call_status && !p.pre_call_completed;
          if (preCallFilter === 'pending') {
            return !flags.terminal && !p.pre_call_completed;
          }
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
    dateFrom,
    dateTo,
    statusFilter,
    methodFilter,
    parcelSevaTab,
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

  const parcelSevaPendingCount = useMemo(
    () =>
      parcels.filter(
        (p) => Boolean(p.is_parcel_seva) && parcelStatusGroup(p.workflow_status) !== 'Delivered'
      ).length,
    [parcels]
  );

  const parcelSevaCompletedCount = useMemo(
    () =>
      parcels.filter(
        (p) => Boolean(p.is_parcel_seva) && parcelStatusGroup(p.workflow_status) === 'Delivered'
      ).length,
    [parcels]
  );

  const filteredParcels = useMemo(() => {
    if (!localMode || localBucket === 'all') return baseFilteredParcels;
    return baseFilteredParcels.filter((p) => matchesLocalBucket(p, localBucket));
  }, [baseFilteredParcels, localMode, localBucket]);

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

  const handleQuickMethodChange = async (parcel, nextMethod) => {
    try {
      await apiRequest(`/api/parcels/${parcel.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ delivery_method: nextMethod }),
      });
      toast.success(
        `${parcel.parcel_code || parcel.full_name} → ${
          nextMethod === 'delhivery' ? 'Delhivery Courier' : 'Self Delivery'
        }`
      );
      await loadAll();
    } catch (err) {
      toast.error(err.message || 'Failed to change delivery method');
    }
  };

  const handleQuickDateChange = async (parcel, dateStr) => {
    try {
      const payload =
        parcel.delivery_method === 'delhivery'
          ? { dispatch_date: dateStr || null }
          : { delivery_date: dateStr || null };
      await apiRequest(`/api/parcels/${parcel.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      toast.success(`Date updated for ${parcel.full_name}`);
      await loadAll();
    } catch (err) {
      toast.error(err.message || 'Failed to update date');
    }
  };

  const handleDeleteParcel = async (parcel) => {
    const ok = await confirm({
      title: 'Archive Parcel Record?',
      message: `Remove parcel ${parcel.parcel_code || ''} for "${parcel.full_name}" from active parcels?`,
      confirmText: 'Yes, Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/parcels/${parcel.id}`, { method: 'DELETE' });
      toast.success(`Parcel ${parcel.parcel_code || ''} deleted.`);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(parcel.id);
        return next;
      });
      await loadAll();
      window.dispatchEvent(new Event('cms:parcel-updated'));
    } catch (err) {
      toast.error(err.message || 'Failed to delete parcel');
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
          workflow_status: bulkStatus ? statusForStorage(bulkStatus) : undefined,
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

  const handleExportCsv = () => {
    if (filteredParcels.length === 0) return;
    const headers = [
      'Parcel Code',
      'Devotee ID',
      'Full Name',
      'Contact',
      'City',
      'Area / Locality',
      'Sub-Area',
      'PIN Code',
      'Address',
      'Distance (km)',
      'Category',
      'Delivery Method',
      'Workflow Status',
      'AWB Number',
      'Volunteer',
      'Trip Code',
    ];
    const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredParcels.map((p) => {
      const geo = locationMap.get(p.devotee_id);
      const dist = geo?.distance_km ?? getDevoteeDistanceKm(p);
      return [
        p.parcel_code || '',
        p.devotee_code || '',
        p.full_name || '',
        p.contact_no || '',
        p.town_city || '',
        getParcelLocation(p).area,
        getParcelLocation(p).subArea,
        getParcelLocation(p).pin,
        [p.full_address, p.town_city].filter(Boolean).join(', '),
        dist ?? '',
        p.parcel_category || '',
        p.delivery_method === 'delhivery' ? 'Delhivery Courier' : 'Self Delivery',
        p.workflow_status || '',
        p.awb_number || '',
        p.assigned_volunteer_name || '',
        p.trip_code || '',
      ]
        .map(escape)
        .join(',');
    });
    const csv = [headers.map(escape).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ISKCON_Parcels_All_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredParcels.length} parcel(s) to CSV.`);
  };

  const handleExportPdf = async () => {
    if (filteredParcels.length === 0) return;
    try {
      const monthName =
        monthFilter !== 'all' ? MONTHS[Number(monthFilter) - 1] : 'All Months';
      const tabName = 'All';
      const monthToken = monthName.replace(/\s+/g, '');
      const uniqueCats = [
        ...new Set(filteredParcels.map((p) => p.parcel_category).filter(Boolean)),
      ];
      const reportTitle =
        uniqueCats.length === 1 ? uniqueCats[0] : 'Birthday Parcel';
      await exportParcelsPdf(filteredParcels, {
        subtitle: `${filteredParcels.length} parcel(s) · Tab: ${tabName}${
          search ? ` · Search: ${search}` : ''
        }`,
        monthLabel: `Birthday Month: ${monthName}`,
        reportTitle,
        accent: 'green',
        filename: `ISKCON_Parcels_${tabName}_${monthToken}.pdf`,
      });
      toast.success(`Exported ${filteredParcels.length} parcel(s) to PDF.`);
    } catch (err) {
      toast.error(err.message || 'Failed to export PDF');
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

  const handleUpdateTripStatus = async (trip, nextStatus) => {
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
  const parcelSevaCount = useMemo(
    () => parcels.filter((p) => Boolean(p.is_parcel_seva)).length,
    [parcels]
  );

  return (
    <div className="space-y-6">
      {/* Sub-Tabs: All Parcels | Durgapur Care | Courier Care | Parcel Seva */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/80">
        {canAllParcels && (
          <button
            type="button"
            onClick={() => {
              setMethodFilter('all');
              setSelectedIds(new Set());
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold ring-1 transition active:scale-95 ${
              methodFilter === 'all'
                ? 'bg-gradient-to-r from-indigo-600 to-indigo-700 text-white ring-indigo-600 shadow-md'
                : 'bg-indigo-50/80 text-indigo-800 ring-indigo-200 hover:bg-indigo-100'
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            All Parcels ({parcels.length})
          </button>
        )}
        {canDurgapurCare && (
          <button
            type="button"
            onClick={() => {
              setMethodFilter('self_delivery');
              setStatusFilter('all');
              setSelectedIds(new Set());
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold ring-1 transition active:scale-95 ${
              methodFilter === 'self_delivery'
                ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white ring-emerald-600 shadow-md'
                : 'bg-emerald-50/80 text-emerald-800 ring-emerald-200 hover:bg-emerald-100'
            }`}
          >
            <Bike className="h-3.5 w-3.5" />
            Local Delivery (Home) ({durgapurCareCount})
          </button>
        )}
        {canCourierCare && (
          <button
            type="button"
            onClick={() => {
              setMethodFilter('delhivery');
              setSelectedIds(new Set());
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold ring-1 transition active:scale-95 ${
              methodFilter === 'delhivery'
                ? 'bg-gradient-to-r from-sky-600 to-blue-600 text-white ring-sky-600 shadow-md'
                : 'bg-sky-50/80 text-sky-800 ring-sky-200 hover:bg-sky-100'
            }`}
          >
            <Truck className="h-3.5 w-3.5" />
            Courier Care (Parcel Care) ({courierCareCount})
          </button>
        )}
        {canParcelSeva && (
          <button
            type="button"
            onClick={() => {
              setMethodFilter('parcel_seva');
              setSelectedIds(new Set());
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold ring-1 transition active:scale-95 ${
              methodFilter === 'parcel_seva'
                ? 'bg-gradient-to-r from-amber-500 to-orange-600 text-white ring-amber-500 shadow-md'
                : 'bg-amber-50/80 text-amber-800 ring-amber-200 hover:bg-amber-100'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Parcel Seva ({parcelSevaCount})
          </button>
        )}
      </div>

      {/* Local Delivery status cards / chips */}
      {localMode && (
        <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-2 flex items-center gap-2 px-1">
            <MapPin className="h-3.5 w-3.5 text-emerald-600" />
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              Local Delivery Status
            </span>
            <span className="text-[11px] text-slate-400">
              One area can hold many PIN codes; one PIN can serve many areas
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {LOCAL_BUCKETS.map((bucket) => {
              const active = localBucket === bucket.key;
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
                  <span>{bucket.label}</span>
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
      )}

      {/* 2. ALL PARCELS / LOCAL DELIVERY / COURIER CARE LIST */}
      <div className="space-y-4">
          {/* Filters & Reports */}
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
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
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Months</option>
                {MONTHS.map((mName, idx) => (
                  <option key={mName} value={String(idx + 1)}>
                    {mName}
                  </option>
                ))}
              </select>
              {!localMode && (
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="all">All Statuses</option>
                  {PARCEL_STATUS_GROUPS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              )}
              <select
                value={verifiedFilter}
                onChange={(e) => setVerifiedFilter(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Verification</option>
                <option value="verified">Verified</option>
                <option value="unverified">Unverified</option>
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
                    value={subAreaFilter}
                    onChange={(e) => {
                      setSubAreaFilter(e.target.value);
                      setPinFilter('all');
                    }}
                    disabled={subAreaOptions.length === 0}
                    title="Filter by Sub-Area"
                    className="w-full rounded-xl border border-emerald-300 bg-emerald-50/40 px-3 py-2 text-xs font-medium text-emerald-900 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                  >
                    <option value="all">All Sub-Areas</option>
                    {subAreaOptions.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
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
                    value={sevakFilter}
                    onChange={(e) => setSevakFilter(e.target.value)}
                    title="Filter by Assigned Sevak"
                    className="w-full rounded-xl border border-violet-300 bg-violet-50/40 px-3 py-2 text-xs font-medium text-violet-900 focus:border-violet-500 focus:outline-none"
                  >
                    <option value="all">All Assigned Sevaks</option>
                    {volunteers.map((vol) => (
                      <option key={vol.id} value={String(vol.id)}>
                        {vol.name || vol.username}
                      </option>
                    ))}
                  </select>
                  <select
                    value={preCallFilter}
                    onChange={(e) => setPreCallFilter(e.target.value)}
                    title="Filter by Pre-Delivery Calling Status"
                    className="w-full rounded-xl border border-amber-300 bg-amber-50/40 px-3 py-2 text-xs font-medium text-amber-900 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="all">All Pre-Call Statuses</option>
                    <option value="pending">Pre-Call Pending</option>
                    <option value="completed">Pre-Call Completed</option>
                    <option value="not_started">Pre-Call Not Started</option>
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
                    {LOCAL_BUCKETS.filter((b) => b.key !== 'all').map((b) => (
                      <option key={b.key} value={b.key}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                  {(areaFilter !== 'all' ||
                    subAreaFilter !== 'all' ||
                    pinFilter !== 'all' ||
                    sevakFilter !== 'all' ||
                    preCallFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setAreaFilter('all');
                        setSubAreaFilter('all');
                        setPinFilter('all');
                        setSevakFilter('all');
                        setPreCallFilter('all');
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
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Duplicate Detector
                </button>
                <button
                  type="button"
                  disabled={filteredParcels.length === 0}
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Export CSV
                </button>
                <button
                  type="button"
                  disabled={filteredParcels.length === 0}
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Export PDF
                </button>
                {canEdit && (
                  <button
                    type="button"
                    disabled={selectedIds.size === 0 || bulkBusy}
                    onClick={handleBulkDelete}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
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
                  {PARCEL_STATUS_GROUPS.map((s) => (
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
                    const transfer = methodFilter !== 'parcel_seva';
                    setBulkBusy(true);
                    try {
                      const res = await apiRequest('/api/parcels/bulk-parcel-seva', {
                        method: 'POST',
                        body: JSON.stringify({
                          ids: Array.from(selectedIds),
                          is_parcel_seva: transfer,
                        }),
                      });
                      toast.success(
                        transfer
                          ? `${res.updated || 0} parcel(s) transferred to Parcel Seva.`
                          : `${res.updated || 0} parcel(s) removed from Parcel Seva.`
                      );
                      setSelectedIds(new Set());
                      await loadAll();
                    } catch (err) {
                      toast.error(err.message || 'Failed to update Parcel Seva');
                    } finally {
                      setBulkBusy(false);
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${
                    methodFilter === 'parcel_seva'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {methodFilter === 'parcel_seva' ? 'REMOVE FROM PARCEL SEVA' : 'TRANSFER TO PARCEL SEVA'}
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={async () => {
                    if (selectedIds.size === 0) return;
                    try {
                      const res = await apiRequest('/api/calling/parcel/pre-call', {
                        method: 'POST',
                        body: JSON.stringify({ parcel_ids: Array.from(selectedIds) }),
                      });
                      toast.success(
                        `${res.created_count || 0} parcel(s) sent to Pre-Calling${res.skipped ? ` (${res.skipped} duplicate skipped)` : ''}.`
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

          {/* Parcel Seva Pending / Completed Toggle */}
          {methodFilter === 'parcel_seva' && (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setParcelSevaTab('pending');
                  setSelectedIds(new Set());
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold ring-1 transition ${
                  parcelSevaTab === 'pending'
                    ? 'border-amber-600 bg-amber-50 text-amber-900 ring-2 ring-amber-600'
                    : 'border-slate-200 bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
                }`}
              >
                Pending ({parcelSevaPendingCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setParcelSevaTab('completed');
                  setSelectedIds(new Set());
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold ring-1 transition ${
                  parcelSevaTab === 'completed'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-600'
                    : 'border-slate-200 bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
                }`}
              >
                Completed ({parcelSevaCompletedCount})
              </button>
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
            ) : methodFilter === 'parcel_seva' ? (
              <div className="max-h-[70vh] overflow-auto">
                <table className="w-full table-auto text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      {canEdit && (
                        <th className="w-9 px-3 py-2.5">
                          <span className="sr-only">Select</span>
                        </th>
                      )}
                      <th className="w-10 px-2 py-2.5 text-center">SL</th>
                      <th className="px-3 py-2.5">Name</th>
                      <th className="px-3 py-2.5">Phone</th>
                      <th className="px-3 py-2.5">DOB / Anniversary</th>
                      <th className="px-3 py-2.5">Address (Click for Map)</th>
                      <th className="px-3 py-2.5 text-center">Actions</th>
                      <th className="px-3 py-2.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredParcels.map((p, idx) => {
                      const geo = locationMap.get(p.devotee_id);
                      const navUrl = buildGoogleMapsDirectionsUrl(
                        geo ? { ...p, latitude: geo.latitude, longitude: geo.longitude } : p
                      );
                      const hasPhone = Boolean(getParcelDigits(p));
                      const photo = p.photo_url || p.photo_raw || '';
                      const isAnniversary = /anniv/i.test(
                        `${p.occasion || ''} ${p.parcel_category || ''}`
                      );
                      const occasionDate = formatOccasionDate(
                        isAnniversary
                          ? p.anniversary_iso || p.anniversary_raw || p.anniversary_date
                          : p.dob_iso || p.dob_raw || p.dob
                      );
                      const isDelivered = parcelStatusGroup(p.workflow_status) === 'Delivered';
                      const fullAddr = [p.full_address, p.town_city].filter(Boolean).join(', ');
                      return (
                        <tr key={p.id} className="hover:bg-slate-50/80">
                          {canEdit && (
                            <td className="px-3 py-2.5">
                              <input
                                type="checkbox"
                                checked={selectedIds.has(p.id)}
                                onChange={() => toggleSelectOne(p.id)}
                                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                              />
                            </td>
                          )}
                          <td className="px-2 py-2.5 text-center font-mono text-xs text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2.5">
                              {photo ? (
                                <img
                                  src={photo}
                                  alt={p.full_name}
                                  loading="lazy"
                                  className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-slate-200"
                                />
                              ) : (
                                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-[10px] font-bold text-amber-800">
                                  {(p.full_name || 'D').slice(0, 2).toUpperCase()}
                                </span>
                              )}
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-slate-900">{p.full_name}</span>
                                <VerifiedBadge verified={p.is_verified} showUnverified={false} />
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                            {p.contact_no ? (
                              <a href={`tel:${p.contact_no}`} className="inline-flex items-center gap-1 font-medium text-indigo-700 hover:underline">
                                <Phone className="h-3.5 w-3.5" />
                                {p.contact_no}
                              </a>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-700">
                            {occasionDate ? (
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                    isAnniversary
                                      ? 'bg-rose-50 text-rose-700'
                                      : 'bg-indigo-50 text-indigo-700'
                                  }`}
                                >
                                  {isAnniversary ? 'Anniv' : 'DOB'}
                                </span>
                                <span>{occasionDate}</span>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="max-w-[280px] px-3 py-2.5 text-xs">
                            {navUrl && fullAddr ? (
                              <a
                                href={navUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-start gap-1.5 font-medium text-indigo-700 hover:underline"
                                title="Open address in Google Maps"
                              >
                                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
                                <span className="break-words">{fullAddr}</span>
                              </a>
                            ) : (
                              <span className="text-slate-500">{fullAddr || '—'}</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-center">
                            <div className="inline-flex items-center justify-center gap-1.5">
                              {navUrl && (
                                <a
                                  href={navUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                                  title="Open Google Maps Directions"
                                >
                                  <Navigation className="h-3.5 w-3.5" />
                                  Navigate
                                </a>
                              )}
                              {hasPhone && (
                                <button
                                  type="button"
                                  onClick={() => openWaModal(p, 'out_for_delivery')}
                                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                                  title="Send WhatsApp reminder that we are coming"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                  WhatsApp
                                </button>
                              )}
                              {!navUrl && !hasPhone && (
                                <span className="text-xs text-slate-400">—</span>
                              )}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            {!isDelivered ? (
                              <button
                                type="button"
                                onClick={() => handleQuickStatusChange(p, 'Delivered')}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
                              >
                                Delivered
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleQuickStatusChange(p, 'Ready for Dispatch')}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
                              >
                                Move to Pending
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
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
                      <th className="px-2 py-2.5">DEVOTEE</th>
                      <th className="hidden w-[110px] px-2 py-2.5 lg:table-cell">
                        {localMode ? 'AREA / PIN' : 'CITY'}
                      </th>
                      <th className="w-[128px] px-2 py-2.5">DELIVERY</th>
                      <th className="w-[130px] px-2 py-2.5">PARCEL</th>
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
                      const statusValue = localMode
                        ? p.workflow_status || 'Registered'
                        : parcelStatusGroup(p.workflow_status);
                      const statusOptions =
                        localMode &&
                        p.workflow_status &&
                        !LOCAL_TABLE_STATUSES.includes(p.workflow_status)
                          ? [p.workflow_status, ...LOCAL_TABLE_STATUSES]
                          : localMode
                          ? LOCAL_TABLE_STATUSES
                          : PARCEL_TABLE_STATUSES;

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
                          <td className="max-w-[220px] px-2 py-2.5">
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
                            <div className="flex flex-col gap-1">
                              {canEdit ? (
                                <select
                                  value={p.delivery_method || 'self_delivery'}
                                  onChange={(e) =>
                                    handleQuickMethodChange(p, e.target.value)
                                  }
                                  title="Choose Delivery Method (Courier or Self Delivery)"
                                  className={`w-full rounded-lg border px-1.5 py-1 text-xs font-semibold focus:outline-none ${
                                    isDelhivery
                                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                                      : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                                  }`}
                                >
                                  <option value="self_delivery">Durgapur Care</option>
                                  <option value="delhivery">Courier Care</option>
                                </select>
                              ) : (
                                <span className="text-slate-700">
                                  {isDelhivery ? 'Courier Care' : 'Durgapur Care'}
                                </span>
                              )}
                              {canEdit && !isDelhivery && (
                                <input
                                  type="date"
                                  value={
                                    p.delivery_date
                                      ? String(p.delivery_date).slice(0, 10)
                                      : ''
                                  }
                                  onChange={(e) =>
                                    handleQuickDateChange(p, e.target.value)
                                  }
                                  title="Select Self Delivery Date"
                                  className="w-full rounded-lg border border-emerald-200 bg-emerald-50/50 px-1.5 py-1 text-[11px] font-medium text-emerald-900 focus:border-emerald-500 focus:outline-none"
                                />
                              )}
                            </div>
                          </td>
                          <td className="max-w-[140px] px-2 py-2.5">
                            <div className="truncate text-slate-700" title={p.parcel_category || ''}>
                              {p.parcel_category || '—'}
                            </div>
                            <div className="whitespace-nowrap text-[11px] text-slate-500">
                              {occasionDate}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2 py-2.5">
                            {canEdit ? (
                              <select
                                value={statusValue}
                                onChange={(e) =>
                                  handleQuickStatusChange(
                                    p,
                                    localMode
                                      ? e.target.value
                                      : statusForStorage(e.target.value)
                                  )
                                }
                                title="Update parcel status"
                                className={`w-full rounded-lg border px-1.5 py-1 text-[11px] font-semibold focus:outline-none ${statusBadgeClass(
                                  parcelStatusGroup(p.workflow_status)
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
                                  parcelStatusGroup(p.workflow_status)
                                )}`}
                              >
                                {parcelStatusGroup(p.workflow_status)}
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
                                  {canEdit && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActionMenuId(null);
                                        handleDeleteParcel(p);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      Delete Parcel
                                    </button>
                                  )}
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
                          <span className="text-slate-500">{p.workflow_status} · {p.delivery_method}</span>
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
                    Current Status: <strong>{waModalParcel.workflow_status}</strong>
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
                    {callModalParcel.contact_no || '—'} · {callModalParcel.workflow_status}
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
