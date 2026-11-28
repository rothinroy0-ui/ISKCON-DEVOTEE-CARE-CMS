import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Package,
  Truck,
  PackageCheck,
  Gift,
  Phone,
  MapPin,
  ChevronDown,
  Search,
  FileSpreadsheet,
  FileText,
  Trash2,
  Navigation,
  Map as MapIcon,
  Loader2,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useImagePreview } from '../components/ImagePreviewModal';
import { useConfirm } from '../components/ConfirmModal';
import { exportCelebrationPdf } from '../utils/pdfExport';
import { hasPermission } from '../utils/permissions';
import {
  TEMPLE,
  haversineKm,
  getDevoteeDistanceKm,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsRouteUrl,
} from '../utils/geo';

function numberedIcon(number) {
  return L.divIcon({
    className: '',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:9999px;background:#4f46e5;color:#fff;font-size:11px;font-weight:700;border:2px solid #fff;box-shadow:0 1px 4px rgba(15,23,42,.35)">${number}</div>`,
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

const GIFT_OPTIONS = [
  { value: 'none', label: 'No Gift' },
  { value: 'packed', label: 'Dispatched' },
  { value: 'in_transit', label: 'In Transit' },
  { value: 'delivered', label: 'Delivered' },
];

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export default function Parcels({ user }) {
  const toast = useToast();
  const { openImage } = useImagePreview();
  const confirm = useConfirm();
  const [allDevotees, setAllDevotees] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedMonth, setSelectedMonth] = useState('all');
  const [selectedCities, setSelectedCities] = useState([]);
  const [cityDropdownOpen, setCityDropdownOpen] = useState(false);
  const [citySearch, setCitySearch] = useState('');
  const cityDropdownRef = useRef(null);
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(60);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [showMap, setShowMap] = useState(true);
  const [locatingMap, setLocatingMap] = useState(false);
  const [locationMap, setLocationMap] = useState(() => new Map());

  const canEdit =
    hasPermission(user, 'parcels') || hasPermission(user, 'devotees_edit');

  const loadDevotees = async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/devotees?sort=upcoming_birthday', {
        cache: false,
      });
      setAllDevotees(
        (res.devotees || []).filter(
          (d) =>
            !d.removed_categories?.includes('parcel') &&
            d.gift_status &&
            d.gift_status !== 'none'
        )
      );
    } catch (err) {
      toast.error(err.message || 'Failed to load parcel records');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDevotees();
    const onParcelUpdated = () => loadDevotees();
    window.addEventListener('cms:parcel-updated', onParcelUpdated);
    return () => window.removeEventListener('cms:parcel-updated', onParcelUpdated);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (
        cityDropdownRef.current &&
        !cityDropdownRef.current.contains(e.target)
      ) {
        setCityDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const cityOptions = useMemo(() => {
    const counts = new Map();
    for (const d of allDevotees) {
      const c = (d.town_city || d.city || '').trim();
      if (c) counts.set(c, (counts.get(c) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allDevotees]);

  const filteredCityOptions = useMemo(() => {
    const q = citySearch.trim().toLowerCase();
    if (!q) return cityOptions;
    return cityOptions.filter((c) => c.name.toLowerCase().includes(q));
  }, [cityOptions, citySearch]);

  const toggleCity = (cityName) => {
    setSelectedCities((prev) =>
      prev.includes(cityName)
        ? prev.filter((c) => c !== cityName)
        : [...prev, cityName]
    );
  };

  const filteredDevotees = useMemo(() => {
    let list = allDevotees;

    if (statusFilter !== 'all') {
      list = list.filter((d) => (d.gift_status || 'none') === statusFilter);
    }

    if (selectedMonth !== 'all') {
      const m = Number(selectedMonth);
      list = list.filter((d) => d.birth_month === m);
    }

    if (selectedCities.length > 0) {
      const citySet = new Set(selectedCities);
      list = list.filter((d) =>
        citySet.has((d.town_city || d.city || '').trim())
      );
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (d) =>
          (d.devotee_id && d.devotee_id.toLowerCase().includes(q)) ||
          (d.full_name && d.full_name.toLowerCase().includes(q)) ||
          (d.initiated_name && d.initiated_name.toLowerCase().includes(q)) ||
          (d.contact_no && d.contact_no.toLowerCase().includes(q)) ||
          (d.whatsapp_no && d.whatsapp_no.toLowerCase().includes(q)) ||
          (d.town_city && d.town_city.toLowerCase().includes(q)) ||
          (d.full_address && d.full_address.toLowerCase().includes(q))
      );
    }

    if (statusFilter === 'all') {
      const rank = { packed: 0, in_transit: 1, delivered: 2, none: 3 };
      list = [...list].sort(
        (a, b) =>
          (rank[a.gift_status || 'none'] ?? 3) -
          (rank[b.gift_status || 'none'] ?? 3)
      );
    }

    return list;
  }, [allDevotees, statusFilter, selectedMonth, selectedCities, search]);

  useEffect(() => {
    setVisibleCount(60);
  }, [statusFilter, selectedMonth, selectedCities, search]);

  useEffect(() => {
    const missingIds = allDevotees
      .filter((d) => {
        if (locationMap.has(d.id)) return false;
        if (!(d.full_address || d.town_city || d.city)) return false;
        const dist = getDevoteeDistanceKm(d);
        if (dist === null) return true;
        const addrLower = `${d.full_address || ''} ${d.town_city || ''}`.toLowerCase();
        return (
          dist === 0 &&
          !addrLower.includes('iskcon') &&
          !addrLower.includes('radhapur')
        );
      })
      .slice(0, 100)
      .map((d) => d.id);
    if (missingIds.length === 0) return;

    let cancelled = false;
    setLocatingMap(true);
    apiRequest('/api/devotees/visit-planner/locations', {
      method: 'POST',
      body: JSON.stringify({ ids: missingIds }),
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
  }, [allDevotees]);

  const mappedParcelStops = useMemo(() => {
    const stops = [];
    for (const d of filteredDevotees) {
      const geo = locationMap.get(d.id);
      const lat = geo?.latitude ?? Number(d.latitude);
      const lng = geo?.longitude ?? Number(d.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0) {
        const distKm =
          geo?.distance_km ??
          getDevoteeDistanceKm(d) ??
          Number(haversineKm(TEMPLE, { lat, lng }).toFixed(1));
        stops.push({ ...d, lat, lng, distKm });
      }
    }
    return stops;
  }, [filteredDevotees, locationMap]);

  const routePositions = useMemo(() => {
    if (mappedParcelStops.length === 0) return [];
    return [
      [TEMPLE.lat, TEMPLE.lng],
      ...mappedParcelStops.map((s) => [s.lat, s.lng]),
    ];
  }, [mappedParcelStops]);

  const fullRouteUrl = useMemo(
    () => buildGoogleMapsRouteUrl(mappedParcelStops),
    [mappedParcelStops]
  );

  const packedCount = useMemo(
    () => allDevotees.filter((d) => d.gift_status === 'packed').length,
    [allDevotees]
  );

  const inTransitCount = useMemo(
    () => allDevotees.filter((d) => d.gift_status === 'in_transit').length,
    [allDevotees]
  );

  const deliveredCount = useMemo(
    () => allDevotees.filter((d) => d.gift_status === 'delivered').length,
    [allDevotees]
  );

  const pendingCount = useMemo(
    () =>
      allDevotees.filter((d) => !d.gift_status || d.gift_status === 'none')
        .length,
    [allDevotees]
  );

  const updateGiftStatus = async (d, giftStatus) => {
    if (!canEdit) return;
    const label =
      GIFT_OPTIONS.find((o) => o.value === giftStatus)?.label || giftStatus;
    const ok = await confirm({
      title: 'Change Parcel Status?',
      message: `Are you sure you want to change parcel status for "${d.full_name}" to "${label}"?`,
      confirmText: 'Yes, Update',
      variant: 'warning',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/devotees/${d.id}/gift`, {
        method: 'POST',
        body: JSON.stringify({ gift_status: giftStatus }),
      });
      if (giftStatus === 'none') {
        setAllDevotees((prev) => prev.filter((item) => item.id !== d.id));
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(d.id);
          return next;
        });
        toast.success(`Parcel removed for ${d.full_name}.`);
      } else {
        setAllDevotees((prev) =>
          prev.map((item) =>
            item.id === d.id ? { ...item, gift_status: giftStatus } : item
          )
        );
        toast.success(`Parcel status for ${d.full_name} saved: ${label}`);
      }
      window.dispatchEvent(new Event('cms:parcel-updated'));
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteParcel = async (d) => {
    if (!canEdit) return;
    const ok = await confirm({
      title: 'Delete Parcel Record?',
      message: `Remove "${d.full_name}" from the Parcel & Gift section?`,
      confirmText: 'Yes, Delete',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await apiRequest(`/api/devotees/${d.id}/gift`, {
        method: 'POST',
        body: JSON.stringify({ gift_status: 'none' }),
      });
      setAllDevotees((prev) => prev.filter((item) => item.id !== d.id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(d.id);
        return next;
      });
      window.dispatchEvent(new Event('cms:parcel-updated'));
      toast.success(`Parcel removed for ${d.full_name}.`);
    } catch (err) {
      toast.error(err.message || 'Failed to delete parcel');
    }
  };

  const allFilteredSelected =
    filteredDevotees.length > 0 &&
    filteredDevotees.every((d) => selectedIds.has(d.id));

  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredDevotees.forEach((d) => next.delete(d.id));
      } else {
        filteredDevotees.forEach((d) => next.add(d.id));
      }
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

  const handleBulkStatusUpdate = async (giftStatus) => {
    if (!canEdit || selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    const label =
      GIFT_OPTIONS.find((o) => o.value === giftStatus)?.label || giftStatus;
    const ok = await confirm({
      title: `Bulk Update to ${label}?`,
      message: `Update parcel status for ${ids.length} selected devotee(s) to "${label}"?`,
      confirmText: `Yes, Mark ${label} (${ids.length})`,
      variant: 'warning',
    });
    if (!ok) return;

    setBulkBusy(true);
    let updated = 0;
    const updatedSet = new Set();
    try {
      for (const id of ids) {
        try {
          await apiRequest(`/api/devotees/${id}/gift`, {
            method: 'POST',
            body: JSON.stringify({ gift_status: giftStatus }),
          });
          updated += 1;
          updatedSet.add(id);
        } catch {
          // continue
        }
      }
      if (updated > 0) {
        if (giftStatus === 'none') {
          setAllDevotees((prev) => prev.filter((item) => !updatedSet.has(item.id)));
          toast.success(`Removed ${updated} parcel record(s).`);
        } else {
          setAllDevotees((prev) =>
            prev.map((item) =>
              updatedSet.has(item.id)
                ? { ...item, gift_status: giftStatus }
                : item
            )
          );
          toast.success(`Updated ${updated} devotee(s) to "${label}".`);
        }
        setSelectedIds(new Set());
        window.dispatchEvent(new Event('cms:parcel-updated'));
      } else {
        toast.error('Failed to update selected devotees.');
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const handleExportExcel = async () => {
    const XLSX = await import('xlsx');
    const rows = filteredDevotees.map((d, idx) => ({
      'SL NO': idx + 1,
      'Devotee ID': d.devotee_id || '',
      'Full Name': d.full_name || '',
      'Initiated Name': d.initiated_name || d.spiritual_name || '',
      'Contact No': d.contact_no || d.phone || '',
      'WhatsApp No': d.whatsapp_no || '',
      'Town / City': d.town_city || d.city || '',
      'Full Address': d.full_address || '',
      DOB: d.dob || '',
      'Parcel Status':
        GIFT_OPTIONS.find((g) => g.value === d.gift_status)?.label || 'No Gift',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Parcels');
    XLSX.writeFile(wb, 'ISKCON_Durgapur_Parcels.xlsx');
  };

  const handleExportPdf = async () => {
    await exportCelebrationPdf({
      subtitle: 'Parcel & Gift Dispatch — Name, Status, Phone & Address',
      dateColumnLabel: 'PARCEL STATUS',
      filename: 'ISKCON_Durgapur_Parcels.pdf',
      formatDate: false,
      rows: filteredDevotees.map((d) => {
        const initName = (d.initiated_name || d.spiritual_name || '').trim();
        const legalName = (d.full_name || '').trim();
        const displayName = initName
          ? `${initName} (${legalName})`
          : legalName;
        const addr = (d.full_address || d.address || '').trim();
        const city = (d.town_city || d.city || '').trim();
        const fullAddr =
          addr && city && !addr.toLowerCase().includes(city.toLowerCase())
            ? `${addr}, ${city}`
            : addr || city;
        const statusLabel =
          GIFT_OPTIONS.find((g) => g.value === d.gift_status)?.label || 'No Gift';
        return {
          name: displayName,
          date: statusLabel,
          phone: d.contact_no || d.phone || '',
          address: fullAddr,
        };
      }),
    });
  };

  if (loading && allDevotees.length === 0) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        Loading parcel tracking...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`rounded-2xl bg-white p-4 text-left shadow-sm ring-1 transition ${
            statusFilter === 'all'
              ? 'ring-2 ring-indigo-500'
              : 'ring-slate-200/80 hover:ring-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              No Gift / Pending
            </span>
            <Gift className="h-4 w-4 text-slate-500" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {pendingCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter(statusFilter === 'packed' ? 'all' : 'packed')
          }
          className={`rounded-2xl bg-white p-4 text-left shadow-sm ring-1 transition ${
            statusFilter === 'packed'
              ? 'ring-2 ring-amber-500'
              : 'ring-amber-200/80 hover:ring-amber-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-700">
              Dispatched
            </span>
            <Package className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-amber-700">
            {packedCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter(
              statusFilter === 'in_transit' ? 'all' : 'in_transit'
            )
          }
          className={`rounded-2xl bg-white p-4 text-left shadow-sm ring-1 transition ${
            statusFilter === 'in_transit'
              ? 'ring-2 ring-sky-500'
              : 'ring-sky-200/80 hover:ring-sky-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-sky-700">
              In Transit
            </span>
            <Truck className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-sky-700">
            {inTransitCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter(statusFilter === 'delivered' ? 'all' : 'delivered')
          }
          className={`rounded-2xl bg-white p-4 text-left shadow-sm ring-1 transition ${
            statusFilter === 'delivered'
              ? 'ring-2 ring-emerald-500'
              : 'ring-emerald-200/80 hover:ring-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-700">
              Delivered
            </span>
            <PackageCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-emerald-700">
            {deliveredCount}
          </p>
        </button>
      </div>

      {/* Filters */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              📦 Parcel Status:
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All Statuses</option>
              {GIFT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              🗓️ Birthday Month:
            </label>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All Months</option>
              {MONTHS.map((name, idx) => (
                <option key={name} value={idx + 1}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div className="relative" ref={cityDropdownRef}>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              📍 City Filter:
            </label>
            <button
              type="button"
              onClick={() => setCityDropdownOpen((prev) => !prev)}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-left text-sm text-slate-800 hover:border-slate-400 focus:border-indigo-500 focus:outline-none"
            >
              <span className="flex min-w-0 items-center gap-2">
                <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="truncate">
                  {selectedCities.length === 0
                    ? 'All Cities'
                    : selectedCities.length <= 2
                    ? selectedCities.join(', ')
                    : `${selectedCities.length} cities selected`}
                </span>
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                  cityDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {cityDropdownOpen && (
              <div className="absolute left-0 z-40 mt-2 w-full min-w-[280px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                <div className="border-b border-slate-100 p-2.5">
                  <input
                    type="text"
                    value={citySearch}
                    onChange={(e) => setCitySearch(e.target.value)}
                    placeholder="Search city (e.g. dur, ban)..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedCities(filteredCityOptions.map((c) => c.name))
                    }
                    className="text-rose-600 hover:text-rose-700"
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedCities([])}
                    className="text-slate-500 hover:text-slate-700"
                  >
                    Clear
                  </button>
                </div>

                <div className="max-h-60 overflow-y-auto py-1">
                  {filteredCityOptions.length === 0 ? (
                    <div className="px-3.5 py-4 text-center text-xs text-slate-400">
                      No matching cities
                    </div>
                  ) : (
                    filteredCityOptions.map((city) => {
                      const checked = selectedCities.includes(city.name);
                      return (
                        <label
                          key={city.name}
                          className="flex cursor-pointer items-center justify-between px-3.5 py-2 text-sm hover:bg-slate-50"
                        >
                          <span className="flex items-center gap-2.5 text-slate-800">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCity(city.name)}
                              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>{city.name}</span>
                          </span>
                          <span className="text-xs font-medium text-slate-400">
                            {city.count}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>

                <div className="border-t border-slate-100 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-500">
                  {cityOptions.length} cities — click a city to add or remove it
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Search Devotees:
            </label>
            <div className="relative">
              <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search by name, initiated name, phone, city, or PIN..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Parcel List */}
      <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <Package className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Parcel &amp; Gift Tracking ({filteredDevotees.length})
              </h3>
              <p className="text-xs text-slate-500">
                Manage dispatched, in-transit, and delivered parcels
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && filteredDevotees.length > 0 && (
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAll}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Select All
              </label>
            )}
            <button
              type="button"
              disabled={filteredDevotees.length === 0}
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-40"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Excel
            </button>
            <button
              type="button"
              disabled={filteredDevotees.length === 0}
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-40"
            >
              <FileText className="h-3.5 w-3.5" />
              Export PDF
            </button>
          </div>
        </div>

        {canEdit && selectedIds.size > 0 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/80 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-bold text-white">
                {selectedIds.size} selected
              </span>
              <span className="text-xs font-medium text-indigo-900">
                Bulk Parcel Action
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                disabled={bulkBusy}
                className="rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => handleBulkStatusUpdate('packed')}
                disabled={bulkBusy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Package className="h-3.5 w-3.5" />
                {bulkBusy ? 'Updating...' : `Bulk Dispatched (${selectedIds.size})`}
              </button>
              <button
                type="button"
                onClick={() => handleBulkStatusUpdate('in_transit')}
                disabled={bulkBusy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                <Truck className="h-3.5 w-3.5" />
                In Transit
              </button>
              <button
                type="button"
                onClick={() => handleBulkStatusUpdate('delivered')}
                disabled={bulkBusy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <PackageCheck className="h-3.5 w-3.5" />
                Delivered
              </button>
              <button
                type="button"
                onClick={() => handleBulkStatusUpdate('none')}
                disabled={bulkBusy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Selected
              </button>
            </div>
          </div>
        )}

        {filteredDevotees.length === 0 ? (
          <div className="rounded-xl bg-slate-50 py-10 text-center text-sm text-slate-500">
            No parcel records yet. Click Parcel on a devotee in Birthdays or Anniversaries to add them here.
          </div>
        ) : (
          <div className="max-h-[650px] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200/80">
            {filteredDevotees.slice(0, visibleCount).map((d, idx) => (
              <div
                key={d.id}
                className={`flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between ${
                  selectedIds.has(d.id) ? 'bg-indigo-50/40' : ''
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {canEdit && (
                    <input
                      type="checkbox"
                      checked={selectedIds.has(d.id)}
                      onChange={() => toggleSelectOne(d.id)}
                      aria-label={`Select ${d.full_name}`}
                      className="h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  )}
                  <span className="w-7 shrink-0 text-center font-mono text-xs font-semibold text-slate-400">
                    {idx + 1}
                  </span>
                  {d.photo_url ? (
                    <img
                      src={d.photo_url}
                      alt={d.full_name}
                      loading="lazy"
                      onClick={() =>
                        openImage(d.photo_url, d.full_name, d.devotee_id)
                      }
                      title="Click to enlarge photo"
                      className="h-10 w-9 shrink-0 cursor-zoom-in rounded-lg object-cover ring-1 ring-slate-200 transition hover:ring-2 hover:ring-indigo-400"
                    />
                  ) : (
                    <span className="flex h-10 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-xs font-bold text-indigo-600">
                      {d.full_name?.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">
                        {d.full_name}
                      </span>
                      {(d.initiated_name || d.spiritual_name) && (
                        <span className="text-xs font-medium text-indigo-600">
                          ({d.initiated_name || d.spiritual_name})
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono text-[11px] text-slate-600">
                        {d.devotee_id}
                      </span>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1">
                        <Phone className="h-3 w-3" /> {d.contact_no || d.phone}
                      </span>
                      {(d.town_city || d.city) && (
                        <span>• {d.town_city || d.city}</span>
                      )}
                      {(() => {
                        const geo = locationMap.get(d.id);
                        const distKm = geo?.distance_km ?? getDevoteeDistanceKm(d);
                        if (distKm === null) return null;
                        return (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                            <MapPin className="h-3 w-3" />
                            {distKm} km from Durgapur
                          </span>
                        );
                      })()}
                    </div>
                    {d.full_address && (
                      <p
                        title={d.full_address}
                        className="mt-0.5 truncate text-[11px] text-slate-400"
                      >
                        {d.full_address}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 flex-nowrap items-center justify-end gap-2">
                  {(() => {
                    const geo = locationMap.get(d.id);
                    const navUrl = buildGoogleMapsDirectionsUrl(
                      geo ? { ...d, latitude: geo.latitude, longitude: geo.longitude } : d
                    );
                    if (!navUrl) {
                      return (
                        <span className="inline-flex w-[88px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-400">
                          No Map
                        </span>
                      );
                    }
                    return (
                      <a
                        href={navUrl}
                        target="_blank"
                        rel="noreferrer"
                        title="Navigate from ISKCON Durgapur"
                        className="inline-flex w-[88px] shrink-0 items-center justify-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                      >
                        <Navigation className="h-3.5 w-3.5" />
                        Navigate
                      </a>
                    );
                  })()}
                {canEdit && (
                  <>
                    <select
                      value={d.gift_status || 'none'}
                      onChange={(e) => updateGiftStatus(d, e.target.value)}
                      className="w-[116px] shrink-0 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
                    >
                      {GIFT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleDeleteParcel(d)}
                      title="Delete parcel"
                      className="inline-flex w-[78px] shrink-0 items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </>
                )}
                </div>
              </div>
            ))}
            {filteredDevotees.length > visibleCount && (
              <div className="flex items-center justify-center gap-3 bg-slate-50/80 px-4 py-3">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 60)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Show 60 More ({filteredDevotees.length - visibleCount} remaining)
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleCount(filteredDevotees.length)}
                  className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  Show All ({filteredDevotees.length})
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Parcel Map Navigation (appears when parcels are in the Parcel tab) */}
      {filteredDevotees.length > 0 && (
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
                <MapIcon className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Parcel Map Navigation ({mappedParcelStops.length} mapped)
                </h3>
                <p className="text-xs text-slate-500">
                  Delivery locations &amp; distances from ISKCON Durgapur
                  {locatingMap ? ' · Locating addresses...' : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {fullRouteUrl && (
                <a
                  href={fullRouteUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700"
                >
                  <Navigation className="h-3.5 w-3.5" />
                  Navigate Route (Google Maps)
                </a>
              )}
              <button
                type="button"
                onClick={() => setShowMap((v) => !v)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {showMap ? 'Hide Map' : 'Show Map'}
              </button>
            </div>
          </div>

          {showMap && (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              {locatingMap && mappedParcelStops.length === 0 ? (
                <div className="flex h-72 items-center justify-center gap-2 bg-slate-50 text-xs font-medium text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                  Locating parcel addresses on the map...
                </div>
              ) : (
                <div className="h-[380px] w-full">
                  <MapContainer
                    center={[TEMPLE.lat, TEMPLE.lng]}
                    zoom={12}
                    scrollWheelZoom
                    className="h-full w-full z-0"
                  >
                    <TileLayer
                      attribution="&copy; OpenStreetMap contributors"
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    />
                    <FitParcelBounds stops={mappedParcelStops} />

                    <Marker position={[TEMPLE.lat, TEMPLE.lng]} icon={templeIcon}>
                      <Popup>
                        <div className="text-xs font-semibold text-slate-900">
                          {TEMPLE.label}
                        </div>
                      </Popup>
                    </Marker>

                    {mappedParcelStops.map((stop, idx) => {
                      const navUrl = buildGoogleMapsDirectionsUrl(stop);
                      return (
                        <Marker
                          key={stop.id}
                          position={[stop.lat, stop.lng]}
                          icon={numberedIcon(idx + 1)}
                        >
                          <Popup>
                            <div className="min-w-[180px] space-y-1 text-xs">
                              <div className="font-bold text-slate-900">
                                #{idx + 1} · {stop.full_name}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500">
                                {stop.devotee_id}
                              </div>
                              <div className="font-semibold text-emerald-700">
                                📍 {stop.distKm} km from Durgapur
                              </div>
                              {(stop.full_address || stop.town_city) && (
                                <div className="text-slate-600">
                                  {stop.full_address || stop.town_city}
                                </div>
                              )}
                              {navUrl && (
                                <a
                                  href={navUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mt-1 inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline"
                                >
                                  Open Google Maps Directions →
                                </a>
                              )}
                            </div>
                          </Popup>
                        </Marker>
                      );
                    })}

                    {routePositions.length > 1 && (
                      <Polyline
                        positions={routePositions}
                        pathOptions={{
                          color: '#4f46e5',
                          weight: 3,
                          dashArray: '6 6',
                          opacity: 0.75,
                        }}
                      />
                    )}
                  </MapContainer>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
