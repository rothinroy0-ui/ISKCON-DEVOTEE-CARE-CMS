import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cake,
  BarChart3,
  CheckCircle2,
  FileText,
  Search,
  Sparkles,
  MapPin,
  ChevronDown,
  ArchiveX,
  Package,
  PhoneCall,
  Pencil,
  X,
  Home,
  Globe,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useImagePreview } from '../components/ImagePreviewModal';
import { useConfirm } from '../components/ConfirmModal';
import { exportCelebrationPdf } from '../utils/pdfExport';
import { extractArea } from '../utils/area';
import { extractPinCode } from '../utils/pinCode';
import { hasPermission } from '../utils/permissions';
import BulkParcelCreateModal from '../components/BulkParcelCreateModal';
import DevoteeModal from '../components/DevoteeModal';
import VerifiedBadge from '../components/VerifiedBadge';

const MONTH_NAMES = [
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

function isDurgapurDevotee(d) {
  const city = String(d.town_city || d.city || '').trim().toLowerCase();
  const addr = String(d.full_address || d.address || '').trim().toLowerCase();
  return city.includes('durgapur') || addr.includes('durgapur') || city === 'dgp';
}

export default function Birthdays({ user, t }) {
  const toast = useToast();
  const { openImage } = useImagePreview();
  const confirm = useConfirm();
  const [allDevotees, setAllDevotees] = useState([]);
  const [locationTab, setLocationTab] = useState('all');
  const [selectedMonth, setSelectedMonth] = useState('all');
  const [selectedPin, setSelectedPin] = useState('all');
  const [selectedArea, setSelectedArea] = useState('all');
  const [areaSearch, setAreaSearch] = useState('');
  const [selectedCities, setSelectedCities] = useState([]);
  const [cityDropdownOpen, setCityDropdownOpen] = useState(false);
  const [citySearch, setCitySearch] = useState('');
  const cityDropdownRef = useRef(null);
  const [search, setSearch] = useState('');
  const [verifiedFilter, setVerifiedFilter] = useState('all');
  const [parcelFilter, setParcelFilter] = useState('all');
  const [visibleCount, setVisibleCount] = useState(60);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const canEdit = hasPermission(user, 'devotees_edit');
  const canBulkParcel =
    hasPermission(user, 'parcels_manage') ||
    hasPermission(user, 'parcels') ||
    canEdit;

  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [sendingToCall, setSendingToCall] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editingDevotee, setEditingDevotee] = useState(null);
  const lastSelectedIdxRef = useRef(null);

  const selectedDevotees = useMemo(
    () => allDevotees.filter((d) => selectedIds.has(d.id)),
    [allDevotees, selectedIds]
  );

  const toggleSelect = (id, idx, shiftKey = false) => {
    const anchor = lastSelectedIdxRef.current;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && anchor !== null && typeof idx === 'number') {
        const start = Math.min(anchor, idx);
        const end = Math.max(anchor, idx);
        let limitHit = false;
        for (let i = start; i <= end; i += 1) {
          const rowId = filteredDevotees[i]?.id;
          if (!rowId || next.has(rowId)) continue;
          if (next.size >= 200) {
            limitHit = true;
            break;
          }
          next.add(rowId);
        }
        if (limitHit) {
          toast.error('Maximum 200 devotees per batch. Create this batch first.');
        }
        return next;
      }
      if (next.has(id)) {
        next.delete(id);
      } else {
        if (next.size >= 200) {
          toast.error('Maximum 200 devotees per batch. Create this batch first.');
          return prev;
        }
        next.add(id);
      }
      return next;
    });
    if (typeof idx === 'number') {
      lastSelectedIdxRef.current = idx;
    }
  };

  const selectAllInView = () => {
    const ids = filteredDevotees.slice(0, 200).map((d) => d.id);
    setSelectedIds(new Set(ids));
    if (filteredDevotees.length > 200) {
      toast.error('Selected the first 200 devotees. Create this batch, then select the rest.');
    }
  };

  const clearSelection = () => setSelectedIds(new Set());

  const handleSendToCalling = async () => {
    if (selectedIds.size === 0) return;
    setSendingToCall(true);
    try {
      const month = selectedMonth === 'all' ? null : Number(selectedMonth);
      const res = await apiRequest('/api/calling/devotee/send', {
        method: 'POST',
        body: JSON.stringify({
          devotee_ids: Array.from(selectedIds),
          source_module: 'Birthday Management',
          calling_type: 'devotee_calling',
          month,
        }),
      });
      toast.success(
        `${res.created || 0} devotee(s) sent to Devotee Calling${res.skipped ? ` (${res.skipped} duplicate skipped)` : ''}.`
      );
      setSelectedIds(new Set());
    } catch (err) {
      toast.error(err.message || 'Failed to send to calling');
    } finally {
      setSendingToCall(false);
    }
  };

  const loadAll = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const dev = await apiRequest('/api/devotees?sort=upcoming_birthday', {
        cache: false,
      });
      setAllDevotees(
        (dev.devotees || []).filter(
          (d) => !d.removed_categories?.includes('birthday')
        )
      );
    } catch (err) {
      console.error(err);
      setError(err.message || 'Failed to load birthday data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    const refresh = () => loadAll({ silent: true });
    window.addEventListener('cms:parcel-updated', refresh);
    return () => window.removeEventListener('cms:parcel-updated', refresh);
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

  const durgapurCount = useMemo(
    () => allDevotees.filter(isDurgapurDevotee).length,
    [allDevotees]
  );

  const outsideCount = useMemo(
    () => allDevotees.filter((d) => !isDurgapurDevotee(d)).length,
    [allDevotees]
  );

  const tabDevotees = useMemo(() => {
    if (locationTab === 'durgapur') return allDevotees.filter(isDurgapurDevotee);
    if (locationTab === 'outside')
      return allDevotees.filter((d) => !isDurgapurDevotee(d));
    return allDevotees;
  }, [allDevotees, locationTab]);

  const areaOptions = useMemo(() => {
    const counts = new Map();
    for (const d of tabDevotees) {
      const a = extractArea(
        d.full_address || d.address,
        d.town_city || d.city
      ).trim();
      if (a) counts.set(a, (counts.get(a) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [tabDevotees]);

  const noAreaCount = useMemo(
    () =>
      tabDevotees.filter(
        (d) =>
          !extractArea(
            d.full_address || d.address,
            d.town_city || d.city
          ).trim()
      ).length,
    [tabDevotees]
  );

  const cityOptions = useMemo(() => {
    const counts = new Map();
    for (const d of tabDevotees) {
      const c = (d.town_city || d.city || '').trim();
      if (c) counts.set(c, (counts.get(c) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [tabDevotees]);

  const filteredCityOptions = useMemo(() => {
    const q = citySearch.trim().toLowerCase();
    if (!q) return cityOptions;
    return cityOptions.filter((c) => c.name.toLowerCase().includes(q));
  }, [cityOptions, citySearch]);

  const pinOptions = useMemo(() => {
    const counts = new Map();
    for (const d of tabDevotees) {
      const pin = extractPinCode(d.full_address || d.address);
      if (pin) counts.set(pin, (counts.get(pin) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([pin, count]) => ({ pin, count }))
      .sort((a, b) => a.pin.localeCompare(b.pin));
  }, [tabDevotees]);

  const noPinCount = useMemo(
    () =>
      tabDevotees.filter(
        (d) => !extractPinCode(d.full_address || d.address)
      ).length,
    [tabDevotees]
  );

  const toggleCity = (cityName) => {
    setSelectedCities((prev) =>
      prev.includes(cityName)
        ? prev.filter((c) => c !== cityName)
        : [...prev, cityName]
    );
  };

  const handleSelectLocationTab = (nextTab) => {
    setLocationTab(nextTab);
    setSelectedArea('all');
    setAreaSearch('');
    setSelectedCities([]);
    setCitySearch('');
    setSelectedPin('all');
    setCityDropdownOpen(false);
  };

  const filteredDevotees = useMemo(() => {
    let list = tabDevotees;

    if (selectedMonth !== 'all') {
      const m = Number(selectedMonth);
      list = list.filter((d) => d.birth_month === m);
    }

    if (selectedPin !== 'all') {
      list = list.filter((d) => {
        const pin = extractPinCode(d.full_address || d.address);
        return selectedPin === 'none' ? !pin : pin === selectedPin;
      });
    }

    if (locationTab === 'durgapur') {
      if (selectedArea !== 'all') {
        list = list.filter((d) => {
          const area = extractArea(
            d.full_address || d.address,
            d.town_city || d.city
          ).trim();
          return selectedArea === 'none' ? !area : area === selectedArea;
        });
      }
      if (areaSearch.trim()) {
        const q = areaSearch.trim().toLowerCase();
        list = list.filter((d) =>
          extractArea(d.full_address || d.address, d.town_city || d.city)
            .toLowerCase()
            .includes(q)
        );
      }
    } else if (selectedCities.length > 0) {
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

    if (verifiedFilter === 'verified') {
      list = list.filter((d) => Boolean(d.is_verified));
    } else if (verifiedFilter === 'unverified') {
      list = list.filter((d) => !d.is_verified);
    }

    if (parcelFilter === 'created') {
      list = list.filter((d) => Boolean(d.birthday_parcel_created));
    } else if (parcelFilter === 'not_created') {
      list = list.filter((d) => !d.birthday_parcel_created);
    }

    return list;
  }, [
    tabDevotees,
    locationTab,
    selectedMonth,
    selectedPin,
    selectedArea,
    areaSearch,
    selectedCities,
    search,
    verifiedFilter,
    parcelFilter,
  ]);

  const monthlyCounts = useMemo(() => {
    const counts = new Array(12).fill(0);
    for (const d of tabDevotees) {
      const m = Number(d.birth_month);
      if (m >= 1 && m <= 12) counts[m - 1] += 1;
    }
    return counts.map((count, idx) => ({
      month: idx + 1,
      name: MONTH_NAMES[idx],
      shortName: MONTH_NAMES[idx].slice(0, 3),
      count,
    }));
  }, [tabDevotees]);

  useEffect(() => {
    setVisibleCount(60);
  }, [
    locationTab,
    selectedMonth,
    selectedPin,
    selectedArea,
    areaSearch,
    selectedCities,
    search,
    verifiedFilter,
    parcelFilter,
  ]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [
    locationTab,
    selectedMonth,
    selectedPin,
    selectedArea,
    areaSearch,
    selectedCities,
    search,
    verifiedFilter,
    parcelFilter,
  ]);

  const todayAndTomorrowCount = useMemo(
    () =>
      allDevotees.filter(
        (d) => d.days_until_birthday === 0 || d.days_until_birthday === 1
      ).length,
    [allDevotees]
  );

  const handleRemoveFromBirthdays = async (d) => {
    if (!canEdit) return;
    const ok = await confirm({
      title: 'Remove from Birthdays?',
      message: `Are you sure you want to move "${d.full_name}" from Birthdays to Removal Record? They will still remain in the main Devotees database.`,
      confirmText: 'Yes, Remove',
      variant: 'warning',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/devotees/${d.id}/remove-from-tab`, {
        method: 'POST',
        body: JSON.stringify({ category: 'birthday' }),
      });
      setAllDevotees((prev) => prev.filter((item) => item.id !== d.id));
      toast.success(`${d.full_name} moved to Removal Record.`);
    } catch (err) {
      toast.error(err.message || 'Failed to remove record');
    }
  };

  const handleParcelToggle = async (d) => {
    if (!canEdit) return;
    const isActive = d.gift_status && d.gift_status !== 'none';
    const nextStatus = isActive ? 'none' : 'packed';
    const ok = await confirm({
      title: isActive ? 'Clear Parcel Status?' : 'Mark Parcel as Ready To Dispatched?',
      message: isActive
        ? `Are you sure you want to clear the parcel status for "${d.full_name}" (set to No Gift)?`
        : `Are you sure you want to mark "${d.full_name}" as Ready To Dispatched?`,
      confirmText: isActive ? 'Yes, Clear' : 'Yes, Mark Ready',
      variant: 'warning',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/devotees/${d.id}/gift`, {
        method: 'POST',
        body: JSON.stringify({ gift_status: nextStatus }),
      });
      setAllDevotees((prev) =>
        prev.map((item) =>
          item.id === d.id ? { ...item, gift_status: nextStatus } : item
        )
      );
      window.dispatchEvent(new Event('cms:parcel-updated'));
      toast.success(
        nextStatus === 'packed'
          ? `Parcel added for ${d.full_name} (Ready To Dispatched)!`
          : `Parcel cleared for ${d.full_name}.`
      );
    } catch (err) {
      toast.error(err.message || 'Failed to update parcel status');
    }
  };

  const handleSaveDevotee = async (form, id) => {
    await apiRequest(`/api/devotees/${id}`, {
      method: 'PUT',
      body: JSON.stringify(form),
    });
    toast.success('Devotee profile updated successfully!');
    await loadAll({ silent: true });
  };

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        Loading birthday analytics...
      </div>
    );
  }

  if (error && allDevotees.length === 0) {
    return (
      <div className="mx-auto my-8 max-w-md rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
        <p className="text-sm font-semibold text-rose-800">{error}</p>
        <button
          type="button"
          onClick={() => loadAll()}
          className="mt-3 rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
        >
          Retry
        </button>
      </div>
    );
  }

  const maxMonthCount = Math.max(1, ...monthlyCounts.map((m) => m.count));

  const activeMonthObj =
    selectedMonth === 'all'
      ? null
      : monthlyCounts.find((m) => m.month === Number(selectedMonth));

  const viewTitle = activeMonthObj
    ? `${activeMonthObj.name} Birthdays`
    : 'All Birthdays';

  const handleExportPdf = async () => {
    const label = activeMonthObj?.name || 'All_Months';
    await exportCelebrationPdf({
      subtitle: `${viewTitle} — Name, Birthday, Phone & Address`,
      dateColumnLabel: 'DATE OF BIRTH',
      reportTitle: 'Birthday List',
      monthLabel: 'BIRTHDAY MONTH',
      accent: 'blue',
      includePinCode: true,
      reportMonth: (activeMonthObj?.name || 'All Months').toUpperCase(),
      filename: `ISKCON_Durgapur_${label}_Birthdays.pdf`,
      rows: [...filteredDevotees]
        .sort((a, b) => {
          const pa = extractPinCode(a.full_address || a.address) || '';
          const pb = extractPinCode(b.full_address || b.address) || '';
          return pa.localeCompare(pb);
        })
        .map((d) => {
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
        return {
          name: displayName,
          date: d.dob_iso || d.dob || '',
          phone: d.contact_no || d.phone || '',
          address: fullAddr,
          pinCode: extractPinCode(d.full_address || d.address) || '',
          deliveryDate: d.wished_at || '',
        };
      }),
    });
  };

  return (
    <div className="space-y-6">
      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              Birthdays in View
            </span>
            <Cake className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {filteredDevotees.length}
          </p>
        </div>

        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-rose-200/80">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-rose-600">
              Today &amp; Tomorrow
            </span>
            <Sparkles className="h-4 w-4 text-rose-500" />
          </div>
          <p className="mt-2 text-2xl font-bold text-rose-700">
            {todayAndTomorrowCount}
          </p>
        </div>
      </div>

      {/* Location Tabs: All | Durgapur | Outside Durgapur */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => handleSelectLocationTab('all')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold ring-1 transition active:scale-95 ${
            locationTab === 'all'
              ? 'bg-slate-900 text-white ring-slate-900 shadow-md'
              : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
          }`}
        >
          <Cake className="h-3.5 w-3.5" />
          All Birthdays ({allDevotees.length})
        </button>
        <button
          type="button"
          onClick={() => handleSelectLocationTab('durgapur')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold ring-1 transition active:scale-95 ${
            locationTab === 'durgapur'
              ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white ring-indigo-600 shadow-md'
              : 'bg-indigo-50/80 text-indigo-800 ring-indigo-200 hover:bg-indigo-100'
          }`}
        >
          <Home className="h-3.5 w-3.5" />
          Durgapur ({durgapurCount})
        </button>
        <button
          type="button"
          onClick={() => handleSelectLocationTab('outside')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold ring-1 transition active:scale-95 ${
            locationTab === 'outside'
              ? 'bg-gradient-to-r from-sky-600 to-blue-600 text-white ring-sky-600 shadow-md'
              : 'bg-sky-50/80 text-sky-800 ring-sky-200 hover:bg-sky-100'
          }`}
        >
          <Globe className="h-3.5 w-3.5" />
          Outside Durgapur ({outsideCount})
        </button>
      </div>

      {/* Filters Panel */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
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

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              🗓️ Month View:
            </label>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All Months</option>
              {monthlyCounts.map((m) => (
                <option key={m.month} value={m.month}>
                  {m.name} ({m.count})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              📮 PIN Code Filter:
            </label>
            <select
              value={selectedPin}
              onChange={(e) => setSelectedPin(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All PIN Codes</option>
              {pinOptions.map((p) => (
                <option key={p.pin} value={p.pin}>
                  {p.pin} ({p.count})
                </option>
              ))}
              {noPinCount > 0 && (
                <option value="none">PIN not available ({noPinCount})</option>
              )}
            </select>
          </div>

          {locationTab === 'durgapur' ? (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  🏘️ Area Filter (Durgapur):
                </label>
                <select
                  value={selectedArea}
                  onChange={(e) => setSelectedArea(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  <option value="all">All Areas ({tabDevotees.length})</option>
                  {areaOptions.map((a) => (
                    <option key={a.name} value={a.name}>
                      {a.name} ({a.count})
                    </option>
                  ))}
                  {noAreaCount > 0 && (
                    <option value="none">Area not available ({noAreaCount})</option>
                  )}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  🔎 Area Search:
                </label>
                <div className="relative">
                  <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search Durgapur area / locality..."
                    value={areaSearch}
                    onChange={(e) => setAreaSearch(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="relative" ref={cityDropdownRef}>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                {locationTab === 'outside'
                  ? '📍 City Filter (Outside Durgapur):'
                  : '📍 City Filter:'}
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
                      ? locationTab === 'outside'
                        ? 'All Outside Cities'
                        : 'All Cities'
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
                      placeholder="Search city (e.g. ban, kol, asansol)..."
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
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Verification:
            </label>
            <select
              value={verifiedFilter}
              onChange={(e) => setVerifiedFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All Verification</option>
              <option value="verified">Verified</option>
              <option value="unverified">Unverified</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              📦 Parcel Status:
            </label>
            <select
              value={parcelFilter}
              onChange={(e) => setParcelFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All Parcels</option>
              <option value="created">Parcel Created</option>
              <option value="not_created">Not Created</option>
            </select>
          </div>
        </div>
      </div>

      {/* Monthly Birthday Bar Chart */}
      <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {t.monthlyChart}
              </h3>
              <p className="text-xs text-slate-500">
                Click any month bar to filter (click again to show All Months)
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-6 gap-2 sm:grid-cols-12 sm:gap-3">
          {monthlyCounts.map((m) => {
            const pct = Math.round((m.count / maxMonthCount) * 100);
            const isSelected = Number(selectedMonth) === m.month;
            return (
              <button
                key={m.month}
                type="button"
                onClick={() =>
                  setSelectedMonth(isSelected ? 'all' : String(m.month))
                }
                className={`group flex flex-col items-center rounded-xl p-2 transition ${
                  isSelected
                    ? 'bg-indigo-50 ring-2 ring-indigo-500'
                    : 'hover:bg-slate-50'
                }`}
              >
                <span className="mb-2 text-xs font-bold text-slate-700">
                  {m.count}
                </span>
                <div className="flex h-24 w-full items-end justify-center rounded-lg bg-slate-100 p-1">
                  <div
                    style={{ height: `${Math.max(pct, m.count > 0 ? 12 : 4)}%` }}
                    className={`w-full rounded-md transition-all ${
                      isSelected
                        ? 'bg-indigo-600'
                        : 'bg-indigo-400/80 group-hover:bg-indigo-500'
                    }`}
                  />
                </div>
                <span
                  className={`mt-2 text-xs font-semibold ${
                    isSelected ? 'text-indigo-700' : 'text-slate-500'
                  }`}
                >
                  {m.shortName}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Celebration Devotees List */}
      <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-rose-50 p-2 text-rose-600">
                <Cake className="h-5 w-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900">
                {viewTitle} ({filteredDevotees.length})
              </h3>
            </div>

            <div className="flex items-center gap-2">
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

          {canBulkParcel && filteredDevotees.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50/70 px-3 py-2 ring-1 ring-indigo-100">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-indigo-900">
                <input
                  type="checkbox"
                  checked={
                    filteredDevotees.length > 0 &&
                    filteredDevotees
                      .slice(0, 200)
                      .every((d) => selectedIds.has(d.id))
                  }
                  onChange={(e) =>
                    e.target.checked ? selectAllInView() : clearSelection()
                  }
                  className="h-4 w-4 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                />
                Select all in view ({Math.min(filteredDevotees.length, 200)})
              </label>

              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-indigo-700">
                  {selectedIds.size} selected
                </span>
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => setBulkOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Package className="h-3.5 w-3.5" />
                  Create Parcels
                </button>
                <button
                  type="button"
                  disabled={selectedIds.size === 0 || sendingToCall}
                  onClick={handleSendToCalling}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-40"
                >
                  <PhoneCall className="h-3.5 w-3.5" />
                  {sendingToCall ? 'Sending...' : 'SEND TO CALL'}
                </button>
                {selectedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <X className="h-3 w-3" />
                    Clear
                  </button>
                )}
              </div>
            </div>
          )}

          {filteredDevotees.length === 0 ? (
            <div className="rounded-xl bg-slate-50 py-10 text-center text-sm text-slate-500">
              {t.noData}
            </div>
          ) : (
            <div className="max-h-[650px] overflow-auto rounded-xl border border-slate-200/80">
              <table className="w-full min-w-[1040px] text-left text-sm">
                <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    {canBulkParcel && (
                      <th className="w-10 px-3 py-3">
                        <span className="sr-only">Select</span>
                      </th>
                    )}
                    <th className="w-16 px-3 py-3">SL NO.</th>
                    <th className="px-3 py-3">DEVOTEE NAME</th>
                    <th className="whitespace-nowrap px-3 py-3">
                      DATE OF BIRTHDAY
                    </th>
                    <th className="px-3 py-3">ADDRESS</th>
                    <th className="px-3 py-3">CITY</th>
                    {locationTab === 'durgapur' && (
                      <th className="px-3 py-3">AREA</th>
                    )}
                    <th className="whitespace-nowrap px-3 py-3">PIN CODE</th>
                    {(canEdit || canBulkParcel) && (
                      <th className="px-3 py-3 text-right">ACTION</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDevotees.slice(0, visibleCount).map((d, idx) => {
                    const pin = extractPinCode(d.full_address || d.address);
                    const initName = (
                      d.initiated_name || d.spiritual_name || ''
                    ).trim();
                    const legalName = (d.full_name || '').trim();
                    const displayName = initName
                      ? `${initName} (${legalName})`
                      : legalName;
                    const initials = (legalName || initName || '?')
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((word) => word[0])
                      .join('')
                      .toUpperCase();
                    return (
                      <tr
                        key={d.id}
                        className={
                          selectedIds.has(d.id)
                            ? 'bg-indigo-50/70'
                            : 'hover:bg-slate-50/80'
                        }
                      >
                        {canBulkParcel && (
                          <td className="px-3 py-3">
                            <input
                              type="checkbox"
                              checked={selectedIds.has(d.id)}
                              onClick={(e) => toggleSelect(d.id, idx, e.shiftKey)}
                              onChange={() => {}}
                              aria-label={`Select ${d.full_name}`}
                              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                          </td>
                        )}
                        <td className="px-3 py-3 font-mono text-xs text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2.5">
                            {d.photo_url ? (
                              <img
                                src={d.photo_url}
                                alt={legalName}
                                loading="lazy"
                                onClick={() =>
                                  openImage(
                                    d.photo_url,
                                    legalName,
                                    d.devotee_id
                                  )
                                }
                                title="Click to enlarge photo"
                                className="h-9 w-9 shrink-0 cursor-zoom-in rounded-full object-cover ring-1 ring-slate-200 transition hover:ring-2 hover:ring-indigo-400"
                              />
                            ) : (
                              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[11px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                                {initials}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                              <span>{displayName || '—'}</span>
                              <VerifiedBadge
                                verified={d.is_verified}
                                verifiedBy={d.verified_by_name}
                                verifiedAt={d.verified_at}
                                showUnverified={false}
                              />
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-700">
                          {d.dob || '—'}
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {d.full_address || d.address || '—'}
                        </td>
                        <td className="px-3 py-3 text-slate-700">
                          {d.town_city || d.city || '—'}
                        </td>
                        {locationTab === 'durgapur' && (
                          <td className="px-3 py-3 text-slate-700">
                            {extractArea(
                              d.full_address || d.address,
                              d.town_city || d.city
                            ) || '—'}
                          </td>
                        )}
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-slate-700">
                          {pin || '—'}
                        </td>
                        {(canEdit || canBulkParcel) && (
                          <td className="px-3 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              {d.birthday_parcel_created ? (
                                <span
                                  title="Birthday parcel already created for this year"
                                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  Parcel Created
                                </span>
                              ) : canBulkParcel ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedIds(new Set([d.id]));
                                    setBulkOpen(true);
                                  }}
                                  title="Parcel not created — click to create parcel"
                                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700 transition hover:bg-amber-100"
                                >
                                  <Package className="h-3 w-3" />
                                  Not Created
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-600">
                                  Not Created
                                </span>
                              )}
                              {canEdit && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingDevotee(d);
                                      setEditOpen(true);
                                    }}
                                    title="Edit devotee profile"
                                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100"
                                  >
                                    <Pencil className="h-3 w-3" />
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveFromBirthdays(d)}
                                    title="Move to Removal Record (keeps devotee in main database)"
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100"
                                  >
                                    <ArchiveX className="h-3 w-3" />
                                    Remove
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {filteredDevotees.length > visibleCount && (
                <div className="sticky bottom-0 flex items-center justify-center gap-3 border-t border-slate-200 bg-slate-50/95 px-4 py-3">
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

      {selectedIds.size > 0 && (
        <div className="fixed inset-x-3 bottom-4 z-40 mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-2xl ring-1 ring-white/10">
          <div className="min-w-0">
            <p className="text-sm font-bold">
              {selectedIds.size} devotee{selectedIds.size === 1 ? '' : 's'} selected
            </p>
            <p className="truncate text-[11px] text-slate-300">
              {selectedDevotees
                .slice(0, 3)
                .map((d) => d.full_name)
                .join(', ')}
              {selectedIds.size > 3 ? ` +${selectedIds.size - 3} more` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={clearSelection}
              className="rounded-xl border border-white/20 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setBulkOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-indigo-400"
            >
              <Package className="h-3.5 w-3.5" />
              Create Parcels
            </button>
          </div>
        </div>
      )}

      <BulkParcelCreateModal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        devotees={selectedDevotees}
        defaultOccasion={`Birthday ${new Date().getFullYear()}`}
        sourceLabel="Birthday"
        onCompleted={(res) => {
          const createdCount = res?.created?.length || 0;
          const skippedCount = res?.skipped?.length || 0;
          const failedCount = res?.failed?.length || 0;
          setSelectedIds(new Set());
          loadAll({ silent: true });
          if (createdCount > 0) {
            toast.success(
              `${createdCount} parcel${createdCount === 1 ? '' : 's'} created${
                skippedCount ? ` · ${skippedCount} skipped` : ''
              }`
            );
          } else if (failedCount > 0) {
            toast.error('No parcels created — see the result list for details.');
          } else {
            toast.error('All selected devotees already have an active parcel.');
          }
        }}
      />

      <DevoteeModal
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        onSave={handleSaveDevotee}
        devotee={editingDevotee}
        t={t}
      />
    </div>
  );
}
