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
  Users,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Route as RouteIcon,
  Loader2,
  ExternalLink,
  X,
  Send,
  PhoneCall,
  CalendarDays,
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
import VerifiedBadge from '../components/VerifiedBadge';
import {
  TEMPLE,
  haversineKm,
  getDevoteeDistanceKm,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsRouteUrl,
} from '../utils/geo';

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

function statusBadgeClass(status) {
  if (status === 'Delivered') {
    return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  }
  if (status === 'In Transit' || status === 'Out for Delivery' || status === 'Handed Over') {
    return 'bg-amber-50 text-amber-700 ring-amber-200';
  }
  if (status === 'Failed' || status === 'Returned') {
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
  self_plan: 'Self Delivery Within Durgapur',
  route_map: 'Route Map',
};

function toLocalDateKey(value) {
  if (!value) return '';
  const raw = String(value);
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return '';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return match[1];
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function getParcelRelevantDate(p) {
  return p.delivery_date || p.dispatch_date || p.created_at || p.updated_at;
}

const PARCEL_STATUS_GROUPS = [
  'Ready to Dispatched',
  'Dispatched',
  'In Transit',
  'Delivered',
  'Return',
];

function parcelStatusGroup(status) {
  const raw = String(status || '').trim().toLowerCase();
  if (raw === 'delivered') return 'Delivered';
  if (['returned', 'failed', 'rescheduled'].includes(raw)) return 'Return';
  if (raw === 'in transit') return 'In Transit';
  if (['handed over', 'volunteer assigned', 'out for delivery', 'dispatched'].includes(raw)) {
    return 'Dispatched';
  }
  return 'Ready to Dispatched';
}

const PLAN_AREAS = [
  'Benachity',
  'City Centre',
  'Bidhannagar',
  'Muchipara',
  'Other Areas',
];

function parcelPlanArea(p) {
  const text = `${p?.town_city || p?.city || ''} ${p?.full_address || p?.address || ''}`
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return 'Other Areas';
  if (text.includes('benachity')) return 'Benachity';
  if (text.includes('city centre') || text.includes('citycenter')) return 'City Centre';
  if (text.includes('bidhan nagar') || text.includes('bidhannagar')) return 'Bidhannagar';
  if (text.includes('muchipara')) return 'Muchipara';
  return 'Other Areas';
}

function planCoords(p, locationMap) {
  const geo = locationMap.get(p?.devotee_id);
  const lat = geo?.latitude ?? Number(p?.latitude);
  const lng = geo?.longitude ?? Number(p?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat === 0 || lng === 0) {
    return null;
  }
  return { lat, lng };
}

export default function Parcels({ user }) {
  const toast = useToast();
  const confirm = useConfirm();

  const [activeTab, setActiveTab] = useState('all'); // dashboard | all | delivered | delhivery | self_delivery | route_map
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
  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [verifiedFilter, setVerifiedFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [dateDraft, setDateDraft] = useState('');
  const [dateOpen, setDateOpen] = useState(false);

  // Selection & Bulk Assignment
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkMethod, setBulkMethod] = useState('');
  const [bulkVolunteer, setBulkVolunteer] = useState('');
  const [bulkStatus, setBulkStatus] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);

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

  // Self Delivery Within Durgapur planner
  const [planVolunteer, setPlanVolunteer] = useState('');
  const [planRemarks, setPlanRemarks] = useState('');
  const [planBusy, setPlanBusy] = useState(false);

  // Geo resolution cache
  const [locationMap, setLocationMap] = useState(() => new Map());
  const [locatingMap, setLocatingMap] = useState(false);

  const canEdit =
    hasPermission(user, 'parcels') || hasPermission(user, 'devotees_edit');

  const loadAll = async (year = monthlyYear) => {
    setLoading(true);
    try {
      const [parcelsOut, dashOut, volOut, tripsOut, monthlyOut] = await Promise.allSettled([
        apiRequest('/api/parcels', { cache: false }),
        apiRequest('/api/parcels/dashboard', { cache: false }),
        apiRequest('/api/parcels/volunteers', { cache: true }),
        apiRequest('/api/parcels/trips', { cache: false }),
        apiRequest(`/api/analytics/monthly-parcels?year=${year}`, { cache: false }),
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
    } finally {
      setLoading(false);
    }
  };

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

  const filteredParcels = useMemo(() => {
    let list = parcels;
    if (activeTab === 'delivered') {
      list = list.filter((p) => p.workflow_status === 'Delivered');
    } else if (activeTab === 'delhivery') {
      list = list.filter((p) => p.delivery_method === 'delhivery');
    } else if (activeTab === 'self_delivery') {
      list = list.filter((p) => p.delivery_method === 'self_delivery');
    } else if (activeTab === 'self_plan') {
      list = list.filter(
        (p) =>
          p.delivery_method === 'self_delivery' &&
          p.workflow_status !== 'Delivered'
      );
    }
    if (monthFilter !== 'all') {
      const targetMonth = Number(monthFilter);
      list = list.filter((p) => {
        const rawDate = p.delivery_date || p.dispatch_date || p.updated_at || p.created_at;
        if (!rawDate) return false;
        const d = new Date(rawDate);
        return !Number.isNaN(d.getTime()) && d.getMonth() + 1 === targetMonth;
      });
    }
    if (dateFilter) {
      list = list.filter((p) => toLocalDateKey(getParcelRelevantDate(p)) === dateFilter);
    }
    if (statusFilter === 'Not Delivered') {
      list = list.filter((p) => parcelStatusGroup(p.workflow_status) !== 'Delivered');
    } else if (statusFilter !== 'all') {
      list = list.filter((p) => parcelStatusGroup(p.workflow_status) === statusFilter);
    }
    if (methodFilter !== 'all') {
      list = list.filter((p) => p.delivery_method === methodFilter);
    }
    if (verifiedFilter === 'verified') {
      list = list.filter((p) => Boolean(p.is_verified));
    } else if (verifiedFilter === 'unverified') {
      list = list.filter((p) => !p.is_verified);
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
            p.assigned_volunteer_name.toLowerCase().includes(q))
      );
    }
    return list;
  }, [parcels, activeTab, monthFilter, statusFilter, methodFilter, verifiedFilter, search, dateFilter]);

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

  const openWaModal = (parcel) => {
    const key = templateKeyForStatus(parcel.workflow_status);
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

  const handleToggleDelivered = async (parcel) => {
    const isAlreadyDelivered = parcel.workflow_status === 'Delivered';
    const nextStatus = isAlreadyDelivered
      ? parcel.delivery_method === 'delhivery'
        ? 'Ready for Dispatch'
        : 'Ready for Delivery'
      : 'Delivered';
    try {
      await apiRequest(`/api/parcels/${parcel.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ workflow_status: nextStatus }),
      });
      toast.success(
        nextStatus === 'Delivered'
          ? `${parcel.full_name} — Delivered by ${
              parcel.delivery_method === 'delhivery' ? 'Courier (Delhivery)' : 'Self Delivery'
            }!`
          : `${parcel.full_name} marked Not Delivered (${nextStatus})`
      );
      await loadAll();
    } catch (err) {
      toast.error(err.message || 'Failed to update delivery status');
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
    if (!bulkMethod && !bulkVolunteer && !bulkStatus) {
      toast.error('Choose a delivery method, volunteer, or status to apply.');
      return;
    }
    setBulkBusy(true);
    try {
      const res = await apiRequest('/api/parcels/bulk-assign', {
        method: 'POST',
        body: JSON.stringify({
          ids,
          delivery_method: bulkMethod || undefined,
          assigned_volunteer_id: bulkVolunteer || undefined,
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

  const applyDateFilter = () => {
    if (!dateDraft) {
      toast.error('Choose a date first.');
      return;
    }
    setDateFilter(dateDraft);
    setMonthFilter('all');
    setDateOpen(false);
    toast.success(`Showing parcels dated ${dateDraft}.`);
  };

  const todayKey = () => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  };

  const clearDateFilter = () => {
    setDateFilter('');
    setDateDraft('');
    setDateOpen(false);
  };

  const handleExportCsv = () => {
    if (filteredParcels.length === 0) return;
    const headers = [
      'Parcel Code',
      'Devotee ID',
      'Full Name',
      'Contact',
      'City',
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
    a.download = `ISKCON_Parcels_${activeTab}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredParcels.length} parcel(s) to CSV.`);
  };

  const handleExportPdf = async () => {
    if (filteredParcels.length === 0) return;
    try {
      const monthName =
        monthFilter !== 'all' ? MONTHS[Number(monthFilter) - 1] : 'All Months';
      const tabName = PARCEL_TAB_NAMES[activeTab] || 'All';
      const monthToken = monthName.replace(/\s+/g, '');
      await exportParcelsPdf(filteredParcels, {
        subtitle: `${filteredParcels.length} parcel(s) · Tab: ${tabName}${
          search ? ` · Search: ${search}` : ''
        }`,
        monthLabel: `Birthday Month: ${monthName}`,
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

  const selfPlanParcels = useMemo(
    () =>
      parcels.filter(
        (p) =>
          p.delivery_method === 'self_delivery' &&
          p.workflow_status !== 'Delivered'
      ),
    [parcels]
  );

  const planAreaGroups = useMemo(() => {
    const groups = new Map(PLAN_AREAS.map((area) => [area, []]));
    for (const p of selfPlanParcels) {
      groups.get(parcelPlanArea(p)).push(p);
    }
    return PLAN_AREAS.map((name) => ({ name, parcels: groups.get(name) })).filter(
      (g) => g.parcels.length > 0
    );
  }, [selfPlanParcels]);

  const nearbySuggestions = useMemo(() => {
    const selected = selfPlanParcels.filter((p) => selectedIds.has(p.id));
    if (selected.length === 0) return [];
    const selectedCoords = selected
      .map((p) => planCoords(p, locationMap))
      .filter(Boolean);
    if (selectedCoords.length === 0) return [];

    const suggestions = [];
    for (const p of selfPlanParcels) {
      if (selectedIds.has(p.id)) continue;
      const coords = planCoords(p, locationMap);
      if (!coords) continue;
      let minKm = Infinity;
      for (const s of selectedCoords) {
        minKm = Math.min(
          minKm,
          haversineKm(s, { lat: coords.lat, lng: coords.lng })
        );
      }
      if (minKm <= 2) {
        suggestions.push({ ...p, nearbyKm: Number(minKm.toFixed(1)) });
      }
    }
    return suggestions.sort((a, b) => a.nearbyKm - b.nearbyKm).slice(0, 8);
  }, [selfPlanParcels, selectedIds, locationMap]);

  const handleSelectPlanArea = (group) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const p of group.parcels) next.add(p.id);
      return next;
    });
  };

  const handleAddNearby = (parcel) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.add(parcel.id);
      return next;
    });
  };

  const handlePlanBulkUpdate = async (payload, successMessage) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      toast.error('Select at least one parcel first.');
      return;
    }
    setPlanBusy(true);
    try {
      await apiRequest('/api/parcels/bulk-assign', {
        method: 'POST',
        body: JSON.stringify({ ids, ...payload }),
      });
      toast.success(successMessage);
      await loadAll();
      window.dispatchEvent(new Event('cms:parcel-updated'));
    } catch (err) {
      toast.error(err.message || 'Update failed');
    } finally {
      setPlanBusy(false);
    }
  };

  const handleAssignPlanVolunteer = () => {
    if (!planVolunteer) {
      toast.error('Choose a volunteer first.');
      return;
    }
    return handlePlanBulkUpdate(
      { assigned_volunteer_id: planVolunteer },
      'Delivery volunteer assigned.'
    );
  };

  const handleMarkPlanDelivered = () =>
    handlePlanBulkUpdate(
      {
        workflow_status: 'Delivered',
        delivery_date: new Date().toISOString().slice(0, 10),
      },
      'Selected parcels marked as delivered.'
    );

  const handleSavePlanRemarks = () => {
    if (!planRemarks.trim()) {
      toast.error('Enter delivery remarks first.');
      return;
    }
    return handlePlanBulkUpdate({ remarks: planRemarks.trim() }, 'Remarks saved.');
  };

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

  return (
    <div className="space-y-6">
      {/* Top Sub-Navigation & Register Action */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/80">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'dashboard', label: 'Parcel Dashboard', icon: LayoutDashboard },
            { id: 'all', label: `All Parcels (${parcels.length})`, icon: Package },
            {
              id: 'delivered',
              label: `Delivered (${parcels.filter((p) => p.workflow_status === 'Delivered').length})`,
              icon: CheckCircle2,
              accent: 'emerald',
            },
            {
              id: 'delhivery',
              label: `Delhivery Courier (${parcels.filter((p) => p.delivery_method === 'delhivery').length})`,
              icon: Truck,
              accent: 'amber',
            },
            {
              id: 'self_delivery',
              label: `Self Delivery (${parcels.filter((p) => p.delivery_method === 'self_delivery').length})`,
              icon: Bike,
              accent: 'emerald',
            },
            {
              id: 'self_plan',
              label: `Self Delivery Within Durgapur (${selfPlanParcels.length})`,
              icon: MapPin,
              accent: 'emerald',
            },
            { id: 'route_map', label: 'Delivery Route Map', icon: RouteIcon },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            const activeClass =
              tab.accent === 'amber'
                ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-300'
                : tab.accent === 'emerald'
                ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-300'
                : 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200';
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setStatusFilter('all');
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? activeClass
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. PARCEL DASHBOARD TAB */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
              <div className="text-xs font-semibold text-slate-500">Total Active</div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900">
                {dashSummary.total ?? 0}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                Reg: {dashSummary.regular_total ?? 0} · Gift Box: {dashSummary.gift_box_total ?? 0}
              </div>
            </div>
            <div className="rounded-2xl bg-amber-50/70 p-4 shadow-sm ring-1 ring-amber-200">
              <div className="flex items-center justify-between text-xs font-semibold text-amber-800">
                <span>Delhivery Courier</span>
                <Truck className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-1.5 text-2xl font-bold text-amber-900">
                {dashSummary.delhivery_total ?? 0}
              </div>
            </div>
            <div className="rounded-2xl bg-emerald-50/70 p-4 shadow-sm ring-1 ring-emerald-200">
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-800">
                <span>Self Delivery</span>
                <Bike className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-1.5 text-2xl font-bold text-emerald-900">
                {dashSummary.self_total ?? 0}
              </div>
            </div>
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
              <div className="flex items-center justify-between text-xs font-semibold text-indigo-700">
                <span>In Transit / Out</span>
                <Clock className="h-4 w-4 text-indigo-500" />
              </div>
              <div className="mt-1.5 text-2xl font-bold text-indigo-700">
                {dashSummary.in_transit_total ?? 0}
              </div>
            </div>
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-700">
                <span>Delivered</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-1.5 text-2xl font-bold text-emerald-700">
                {dashSummary.delivered_total ?? 0}
              </div>
              {(dashSummary.failed_total ?? 0) > 0 && (
                <div className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-rose-600">
                  <AlertTriangle className="h-3 w-3" />
                  {dashSummary.failed_total} Failed/Returned
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
              <h3 className="mb-3 text-sm font-bold text-slate-900">
                Workflow Status Breakdown
              </h3>
              {(dashboard?.byStatus || []).length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No parcels registered yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {dashboard.byStatus.map((row, idx) => (
                    <div
                      key={`${row.delivery_method}-${row.workflow_status}-${idx}`}
                      className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            row.delivery_method === 'delhivery'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {row.delivery_method === 'delhivery' ? 'Delhivery' : 'Self'}
                        </span>
                        <span className="font-semibold text-slate-800">
                          {row.workflow_status}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-slate-900">
                        {row.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
              <h3 className="mb-3 text-sm font-bold text-slate-900">
                Recent Parcel Activity
              </h3>
              {(dashboard?.recentHistory || []).length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No parcel activity recorded yet.
                </p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {dashboard.recentHistory.map((h) => (
                    <div
                      key={h.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900">
                          {h.parcel_code || `#${h.parcel_id}`} · {h.full_name}
                        </div>
                        <div className="truncate text-[11px] text-slate-600">
                          {h.action} {h.to_status ? `(${h.to_status})` : ''} — {h.details}
                        </div>
                      </div>
                      <div className="shrink-0 text-right text-[10px] text-slate-400">
                        <div>{h.changed_by_name}</div>
                        <div>{new Date(h.created_at).toLocaleDateString()}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Month-wise Parcel Chart */}
          {(() => {
            const months = monthlyData?.months || [];
            const summary = monthlyData?.summary || {};
            const years = monthlyData?.availableYears?.length
              ? monthlyData.availableYears
              : [new Date().getFullYear()];
            const maxVal = Math.max(1, ...months.map((m) => m.total));
            const meta = [
              { key: 'delivered', label: 'Delivered', color: 'bg-emerald-500', light: 'bg-emerald-50', text: 'text-emerald-700' },
              { key: 'in_transit', label: 'In Transit', color: 'bg-amber-400', light: 'bg-amber-50', text: 'text-amber-700' },
              { key: 'packed', label: 'Pending / Dispatched', color: 'bg-indigo-400', light: 'bg-indigo-50', text: 'text-indigo-700' },
            ];
            return (
              <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Month-wise Parcel Chart ({monthlyYear})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Monthly breakdown of delivered, in-transit &amp; dispatched parcels
                    </p>
                  </div>
                  <select
                    value={monthlyYear}
                    onChange={(e) => setMonthlyYear(Number(e.target.value))}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
                  >
                    {years.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="mb-4 flex flex-wrap gap-2">
                  {meta.map((s) => (
                    <div
                      key={s.key}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${s.light} ${s.text}`}
                    >
                      <span className={`h-2 w-2 rounded-full ${s.color}`} />
                      {s.label}: {summary[s.key] ?? 0}
                    </div>
                  ))}
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                    Total: {summary.total ?? 0}
                  </div>
                </div>

                {months.length === 0 || (summary.total ?? 0) === 0 ? (
                  <div className="rounded-xl bg-slate-50 py-10 text-center text-xs text-slate-500">
                    No monthly parcel data for {monthlyYear}.
                  </div>
                ) : (
                  <div className="overflow-x-auto pb-1">
                    <div className="flex min-w-[520px] items-end gap-1.5" style={{ height: '170px' }}>
                      {months.map((m) => {
                        const totalH = maxVal > 0 ? Math.round((m.total / maxVal) * 140) : 0;
                        const delivH = m.total > 0 ? Math.round((m.delivered / m.total) * totalH) : 0;
                        const transitH = m.total > 0 ? Math.round((m.in_transit / m.total) * totalH) : 0;
                        const packedH = totalH - delivH - transitH;

                        return (
                          <div key={m.month} className="group relative flex flex-1 flex-col items-center">
                            {m.total > 0 && (
                              <div className="pointer-events-none absolute bottom-full z-10 mb-2 hidden whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-xl group-hover:block">
                                <p className="mb-1 font-bold text-slate-800">{m.name}</p>
                                <p className="text-emerald-700">✓ Delivered: {m.delivered}</p>
                                <p className="text-amber-600">⟳ In Transit: {m.in_transit}</p>
                                <p className="text-indigo-600">□ Dispatched: {m.packed}</p>
                                <p className="mt-1 font-semibold text-slate-700">Total: {m.total}</p>
                              </div>
                            )}
                            <div
                              className="flex w-full flex-col-reverse items-stretch overflow-hidden rounded-t-md"
                              style={{ height: `${totalH}px` }}
                            >
                              {m.packed > 0 && <div style={{ height: `${packedH}px` }} className="bg-indigo-400" />}
                              {m.in_transit > 0 && <div style={{ height: `${transitH}px` }} className="bg-amber-400" />}
                              {m.delivered > 0 && <div style={{ height: `${delivH}px` }} className="bg-emerald-500" />}
                            </div>
                            <span className="mt-1.5 text-[10px] font-medium text-slate-500">{m.shortName}</span>
                            {m.total > 0 && (
                              <span className="text-[9px] font-bold text-slate-600">{m.total}</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* 2. ALL PARCELS / DELIVERED / DELHIVERY / SELF DELIVERY LIST */}
      {(activeTab === 'all' ||
        activeTab === 'delivered' ||
        activeTab === 'delhivery' ||
        activeTab === 'self_delivery') && (
        <div className="space-y-4">
          {/* Filters & Reports */}
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
              <div className="relative lg:col-span-2">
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
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Months</option>
                {MONTHS.map((mName, idx) => (
                  <option key={mName} value={String(idx + 1)}>
                    {mName}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="Not Delivered">Not Delivered</option>
                {PARCEL_STATUS_GROUPS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Modes of Delivery</option>
                <option value="delhivery">Delhivery Courier</option>
                <option value="self_delivery">Self Delivery (Temple)</option>
              </select>
              <select
                value={verifiedFilter}
                onChange={(e) => setVerifiedFilter(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Verification</option>
                <option value="verified">Verified</option>
                <option value="unverified">Unverified</option>
              </select>

              <button
                type="button"
                onClick={() => {
                  setDateDraft(dateFilter);
                  setDateOpen((prev) => !prev);
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  dateFilter
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
                title="Search parcels by delivery, dispatch, creation or update date"
              >
                <CalendarDays className="h-3.5 w-3.5" />
                {dateFilter ? `Date: ${dateFilter}` : 'Date Search'}
              </button>
            </div>

            {dateOpen && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-indigo-50/70 px-3 py-2 ring-1 ring-indigo-100">
                <CalendarDays className="h-4 w-4 shrink-0 text-indigo-500" />
                <input
                  type="date"
                  value={dateDraft}
                  onChange={(e) => setDateDraft(e.target.value)}
                  className="rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={applyDateFilter}
                  className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
                >
                  Search
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDateDraft(todayKey());
                    setDateFilter(todayKey());
                    setMonthFilter('all');
                    setDateOpen(false);
                  }}
                  className="rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={clearDateFilter}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
                >
                  <X className="h-3 w-3" />
                  Clear
                </button>
                <span className="text-[11px] text-indigo-700">
                  Matches delivery, dispatch, created or updated date. Month filter resets.
                </span>
              </div>
            )}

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
                  <option value="self_delivery">Self Delivery</option>
                  <option value="delhivery">Delhivery Courier</option>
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
                  value={bulkVolunteer}
                  onChange={(e) => setBulkVolunteer(e.target.value)}
                  className="rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  <option value="">Volunteer (Keep)</option>
                  {volunteers.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
                <select
                  value={bulkStatus}
                  onChange={(e) => setBulkStatus(e.target.value)}
                  className="rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  <option value="">Status (Keep)</option>
                  {Array.from(
                    new Set([...DELHIVERY_STATUSES, ...SELF_DELIVERY_STATUSES])
                  ).map((s) => (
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
                  onClick={() => setActiveTab('route_map')}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <RouteIcon className="h-3.5 w-3.5" />
                  Plot on Map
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
              <div className="divide-y divide-slate-100">
                {filteredParcels.map((p, idx) => {
                  const isDelhivery = p.delivery_method === 'delhivery';
                  const geo = locationMap.get(p.devotee_id);
                  const distKm = geo?.distance_km ?? getDevoteeDistanceKm(p);
                  const navUrl = buildGoogleMapsDirectionsUrl(
                    geo ? { ...p, latitude: geo.latitude, longitude: geo.longitude } : p
                  );
                  const hasPhone = Boolean(getParcelDigits(p));
                  const statusList = isDelhivery
                    ? DELHIVERY_STATUSES
                    : SELF_DELIVERY_STATUSES;

                  return (
                    <div
                      key={p.id}
                      className={`flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between ${
                        selectedIds.has(p.id) ? 'bg-indigo-50/40' : ''
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        {canEdit && (
                          <input
                            type="checkbox"
                            checked={selectedIds.has(p.id)}
                            onChange={() => toggleSelectOne(p.id)}
                            className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600"
                          />
                        )}
                        <span className="mt-1 w-6 shrink-0 text-center font-mono text-xs font-semibold text-slate-400">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900">
                              {p.full_name}
                            </span>
                            <VerifiedBadge
                              verified={p.is_verified}
                              verifiedBy={p.verified_by_name}
                              verifiedAt={p.verified_at}
                            />
                            {p.workflow_status === 'Delivered' && (() => {
                              const rawD = p.delivery_date || p.updated_at;
                              const dt = rawD ? new Date(rawD) : null;
                              const dateLabel =
                                dt && !Number.isNaN(dt.getTime())
                                  ? ` · ${dt.toLocaleDateString(undefined, {
                                      day: '2-digit',
                                      month: 'short',
                                      year: 'numeric',
                                    })}`
                                  : '';
                              return (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-300">
                                  <CheckCircle2 className="h-3 w-3" />
                                  {isDelhivery
                                    ? 'Delivered by Courier (Delhivery)'
                                    : 'Delivered by Self Delivery'}
                                  {dateLabel}
                                </span>
                              );
                            })()}
                          </div>

                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1 font-medium">
                              <Phone className="h-3 w-3 text-slate-400" />
                              {p.contact_no || '—'}
                            </span>
                          </div>

                          {(p.full_address || p.town_city) && (
                            <p
                              title={[p.full_address, p.town_city].filter(Boolean).join(', ')}
                              className="mt-0.5 truncate text-xs text-slate-500"
                            >
                              {[p.full_address, p.town_city].filter(Boolean).join(', ')}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Fixed-sequence Action Row */}
                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 sm:flex-nowrap">
                        {canEdit && (
                          <select
                            value={p.delivery_method || 'self_delivery'}
                            onChange={(e) => handleQuickMethodChange(p, e.target.value)}
                            title="Choose Delivery Method (Courier or Self Delivery)"
                            className={`w-[132px] shrink-0 rounded-xl border px-2 py-1.5 text-xs font-semibold focus:outline-none ${
                              isDelhivery
                                ? 'border-amber-300 bg-amber-50 text-amber-900'
                                : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                            }`}
                          >
                            <option value="self_delivery">Self Delivery</option>
                            <option value="delhivery">Delhivery Courier</option>
                          </select>
                        )}
                        {canEdit && !isDelhivery && (
                          <input
                            type="date"
                            value={
                              p.delivery_date
                                ? String(p.delivery_date).slice(0, 10)
                                : ''
                            }
                            onChange={(e) => handleQuickDateChange(p, e.target.value)}
                            title="Select Self Delivery Date"
                            className="w-[126px] shrink-0 rounded-xl border border-emerald-200 bg-emerald-50/50 px-2 py-1 text-xs font-medium text-emerald-900 focus:border-emerald-500 focus:outline-none"
                          />
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleToggleDelivered(p)}
                            title={
                              p.workflow_status === 'Delivered'
                                ? 'Delivered (click to mark Not Delivered)'
                                : 'Not Delivered (click to mark Delivered)'
                            }
                            className={`inline-flex w-[112px] shrink-0 items-center justify-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                              p.workflow_status === 'Delivered'
                                ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-emerald-50 hover:text-emerald-700'
                            }`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {p.workflow_status === 'Delivered' ? 'Delivered ✓' : 'Not Delivered'}
                          </button>
                        )}
                        {hasPhone && (
                          <>
                            <button
                              type="button"
                              onClick={() => openWaModal(p)}
                              title="Auto-generated WhatsApp message for current status"
                              className="inline-flex items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 p-2 text-emerald-700 hover:bg-emerald-100"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openCallModal(p)}
                              title="Call devotee & log outcome"
                              className="inline-flex items-center justify-center rounded-xl border border-sky-200 bg-sky-50 p-2 text-sky-700 hover:bg-sky-100"
                            >
                              <PhoneCall className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        {navUrl ? (
                          <a
                            href={navUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex w-[86px] shrink-0 items-center justify-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                          >
                            <Navigation className="h-3.5 w-3.5" />
                            Navigate
                          </a>
                        ) : (
                          <span className="inline-flex w-[86px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-400">
                            No Map
                          </span>
                        )}
                        {canEdit && (
                          <select
                            value={p.workflow_status}
                            onChange={(e) => handleQuickStatusChange(p, e.target.value)}
                            className="w-[138px] shrink-0 rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
                          >
                            {statusList.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => setDetailParcel(p)}
                          title="Edit name, phone, address & delivery method"
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleDeleteParcel(p)}
                            title="Delete parcel"
                            className="inline-flex w-[74px] shrink-0 items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. DELIVERY ROUTE MAP & TEMPLE TRIPS */}
      {activeTab === 'self_plan' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Self Delivery Within Durgapur — Area-wise Planning
                </h3>
                <p className="text-xs text-slate-500">
                  {selfPlanParcels.length} pending self-delivery parcel(s) · addresses
                  auto-fetched from the database
                  {locatingMap ? ' · Locating...' : ''}
                </p>
              </div>
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                {selectedIds.size} selected
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {planAreaGroups.length === 0 ? (
                <p className="col-span-full text-xs text-slate-400">
                  No pending self-delivery parcels found.
                </p>
              ) : (
                planAreaGroups.map((group) => (
                  <button
                    key={group.name}
                    type="button"
                    onClick={() => handleSelectPlanArea(group)}
                    className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-left transition hover:bg-emerald-100"
                  >
                    <div className="text-xs font-bold text-emerald-900">
                      {group.name}
                    </div>
                    <div className="mt-1 text-[11px] text-emerald-700">
                      {group.parcels.length} devotee
                      {group.parcels.length === 1 ? '' : 's'} · select area
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
              <h3 className="text-sm font-bold text-slate-900">
                Selected Stops ({selectedIds.size})
              </h3>
              {selectedIds.size === 0 ? (
                <p className="mt-2 text-xs text-slate-400">
                  Select an area above or choose nearby devotees below. You can also
                  tick parcels in the All Parcels tab.
                </p>
              ) : (
                <div className="mt-2 max-h-40 space-y-1 overflow-y-auto pr-1">
                  {selfPlanParcels
                    .filter((p) => selectedIds.has(p.id))
                    .map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="font-semibold text-slate-800">
                          {p.full_name}
                        </span>
                        <span className="font-mono text-slate-500">
                          {parcelPlanArea(p)}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
              <h3 className="text-sm font-bold text-slate-900">
                Nearby Devotees (within 2 km)
              </h3>
              {nearbySuggestions.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">
                  Select a devotee first — the system will suggest other nearby
                  devotees who also need parcels.
                </p>
              ) : (
                <div className="mt-2 max-h-40 space-y-1 overflow-y-auto pr-1">
                  {nearbySuggestions.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50/70 px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-800">
                          {p.full_name}
                        </div>
                        <div className="text-slate-500">
                          {p.nearbyKm} km away · {parcelPlanArea(p)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canEdit || planBusy}
                        onClick={() => handleAddNearby(p)}
                        className="shrink-0 rounded-lg bg-emerald-600 px-2 py-1 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
                      >
                        Add
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
            <h3 className="text-sm font-bold text-slate-900">
              Quick Actions for Selected Parcels
            </h3>
            {canEdit ? (
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Delivery Volunteer
                  </label>
                  <select
                    value={planVolunteer}
                    onChange={(e) => setPlanVolunteer(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  >
                    <option value="">Select...</option>
                    {volunteers.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={planBusy || selectedIds.size === 0}
                  onClick={handleAssignPlanVolunteer}
                  className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-40"
                >
                  Assign Volunteer
                </button>
                <div className="min-w-[220px] flex-1">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Delivery Remarks
                  </label>
                  <input
                    type="text"
                    value={planRemarks}
                    onChange={(e) => setPlanRemarks(e.target.value)}
                    placeholder="e.g. Left at gate, phone confirmed"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <button
                  type="button"
                  disabled={planBusy || selectedIds.size === 0}
                  onClick={handleSavePlanRemarks}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Save Remarks
                </button>
                <button
                  type="button"
                  disabled={planBusy || selectedIds.size === 0}
                  onClick={handleMarkPlanDelivered}
                  className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                >
                  Mark as Delivered
                </button>
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-400">
                You need edit permission to update these parcels.
              </p>
            )}
          </div>
        </div>
      )}

      {(activeTab === 'route_map' || activeTab === 'self_plan') && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Map */}
            <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80 lg:col-span-2">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {activeTab === 'self_plan'
                      ? 'Self Delivery Within Durgapur — Route Map'
                      : 'Temple Delivery Route Map'}{' '}
                    ({routeStops.length} stops · {totalRouteKm} km)
                  </h3>
                  <p className="text-xs text-slate-500">
                    {selectedIds.size > 0
                      ? `Showing ${selectedIds.size} selected parcel(s)`
                      : activeTab === 'self_plan'
                      ? 'Showing all mapped pending self-delivery parcels'
                      : 'Showing all mapped active parcels (select checkboxes in All Parcels for a custom trip)'}
                    {locatingMap ? ' · Locating...' : ''}
                  </p>
                </div>
                {fullRouteUrl && (
                  <a
                    href={fullRouteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Navigate Route (Google Maps)
                  </a>
                )}
              </div>

              <div className="h-[420px] overflow-hidden rounded-xl border border-slate-200">
                <MapContainer
                  center={[TEMPLE.lat, TEMPLE.lng]}
                  zoom={12}
                  scrollWheelZoom
                  className="z-0 h-full w-full"
                >
                  <TileLayer
                    attribution="&copy; OpenStreetMap contributors"
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  />
                  <FitParcelBounds stops={routeStops} />
                  <Marker position={[TEMPLE.lat, TEMPLE.lng]} icon={templeIcon}>
                    <Popup>
                      <div className="text-xs font-bold text-slate-900">
                        {TEMPLE.label}
                      </div>
                    </Popup>
                  </Marker>
                  {routeStops.map((stop, idx) => (
                    <Marker
                      key={stop.id}
                      position={[stop.lat, stop.lng]}
                      icon={numberedIcon(idx + 1, stop.delivery_method)}
                    >
                      <Popup>
                        <div className="min-w-[190px] space-y-1 text-xs">
                          <div className="font-bold text-slate-900">
                            Stop #{idx + 1} · {stop.full_name}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {stop.parcel_code} · {stop.workflow_status}
                          </div>
                          <div className="font-semibold text-emerald-700">
                            📍 {stop.distKm} km from Durgapur
                          </div>
                          <div className="text-slate-600">
                            {stop.full_address || stop.town_city}
                          </div>
                        </div>
                      </Popup>
                    </Marker>
                  ))}
                  {routePositions.length > 1 && (
                    <Polyline
                      positions={routePositions}
                      pathOptions={{
                        color: '#4f46e5',
                        weight: 3,
                        dashArray: '6 6',
                        opacity: 0.8,
                      }}
                    />
                  )}
                </MapContainer>
              </div>
            </div>

            {/* Create Temple Delivery Trip */}
            <div className="space-y-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
              <div className="flex items-center gap-2">
                <MapIcon className="h-5 w-5 text-emerald-600" />
                <h3 className="text-base font-bold text-slate-900">
                  {activeTab === 'self_plan'
                    ? 'Plan Self Delivery Trip'
                    : 'Plan Temple Delivery Trip'}
                </h3>
              </div>
              {canEdit && (
                <form onSubmit={handleCreateTrip} className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Trip / Route Name *
                    </label>
                    <input
                      required
                      type="text"
                      value={tripName}
                      onChange={(e) => setTripName(e.target.value)}
                      placeholder="e.g. City Centre & Bidhannagar Morning Run"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Trip Date
                      </label>
                      <input
                        type="date"
                        value={tripDate}
                        onChange={(e) => setTripDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Volunteer
                      </label>
                      <select
                        value={tripVolunteer}
                        onChange={(e) => setTripVolunteer(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="">Select...</option>
                        {volunteers.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Trip Notes
                    </label>
                    <input
                      type="text"
                      value={tripNotes}
                      onChange={(e) => setTripNotes(e.target.value)}
                      placeholder="Vehicle / timing notes..."
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={creatingTrip || routeStops.length === 0}
                    className="w-full rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {creatingTrip
                      ? 'Creating Trip...'
                      : `Create Trip (${selectedIds.size > 0 ? selectedIds.size : routeStops.length} Stops)`}
                  </button>
                </form>
              )}

              <div className="border-t border-slate-100 pt-3">
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  Saved Trips ({trips.length})
                </h4>
                {trips.length === 0 ? (
                  <p className="text-xs text-slate-400">No trips created yet.</p>
                ) : (
                  <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                    {trips.map((tr) => (
                      <div
                        key={tr.id}
                        className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">
                            {tr.trip_name}
                          </span>
                          <span className="font-mono text-[10px] font-semibold text-indigo-600">
                            {tr.trip_code}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span>
                            {tr.stop_count} stops ({tr.delivered_count} delivered)
                            {tr.volunteer_name ? ` · ${tr.volunteer_name}` : ''}
                          </span>
                          {canEdit && (
                            <select
                              value={tr.status}
                              onChange={(e) =>
                                handleUpdateTripStatus(tr, e.target.value)
                              }
                              className="rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold"
                            >
                              <option value="Planned">Planned</option>
                              <option value="In Progress">In Progress</option>
                              <option value="Completed">Completed</option>
                            </select>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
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
