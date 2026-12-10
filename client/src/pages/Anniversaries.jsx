import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Heart,
  Sparkles,
  BarChart3,
  CheckCircle2,
  FileText,
  Search,
  MapPin,
  ChevronDown,
  ArchiveX,
  Package,
  Pencil,
  PhoneCall,
  X,
  Home,
  Globe,
  Lock,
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
import RemoveMemberModal from '../components/RemoveMemberModal';
import VerifiedBadge from '../components/VerifiedBadge';

const MONTHS = [
  { month: 1, name: 'January', shortName: 'Jan' },
  { month: 2, name: 'February', shortName: 'Feb' },
  { month: 3, name: 'March', shortName: 'Mar' },
  { month: 4, name: 'April', shortName: 'Apr' },
  { month: 5, name: 'May', shortName: 'May' },
  { month: 6, name: 'June', shortName: 'Jun' },
  { month: 7, name: 'July', shortName: 'Jul' },
  { month: 8, name: 'August', shortName: 'Aug' },
  { month: 9, name: 'September', shortName: 'Sep' },
  { month: 10, name: 'October', shortName: 'Oct' },
  { month: 11, name: 'November', shortName: 'Nov' },
  { month: 12, name: 'December', shortName: 'Dec' },
];

// Marital status is shown as a one-letter code in the Anniversary table:
// M = Married, U = Unmarried, W = Widow, N = Not Specified.
function maritalCode(value) {
  const key = String(value || '').trim().toLowerCase();
  if (key === 'married' || key === 'm') return 'M';
  if (key === 'unmarried' || key === 'single' || key === 'u') return 'U';
  if (key === 'widow' || key === 'widowed' || key === 'w') return 'W';
  return 'N';
}

function maritalLabel(value) {
  const key = String(value || '').trim().toLowerCase();
  if (key === 'married' || key === 'm') return 'Married';
  if (key === 'unmarried' || key === 'single' || key === 'u') return 'Unmarried';
  if (key === 'widow' || key === 'widowed' || key === 'w') return 'Widow';
  return 'Not Specified';
}

function isDurgapurDevotee(d) {
  const city = String(d.town_city || d.city || '').trim().toLowerCase();
  const addr = String(d.full_address || d.address || '').trim().toLowerCase();
  return city.includes('durgapur') || addr.includes('durgapur') || city === 'dgp';
}

function isSameMonthCelebration(d) {
  const b = Number(d.birth_month);
  const a = Number(d.anniversary_month);
  return b >= 1 && b <= 12 && a >= 1 && a <= 12 && b === a;
}

export default function Anniversaries({ user, t }) {
  const toast = useToast();
  const { openImage } = useImagePreview();
  const confirm = useConfirm();
  const canEdit = user?.role === 'admin';
  const [allDevotees, setAllDevotees] = useState([]);
  const [locationTab, setLocationTab] = useState('all');
  const [selectedMonth, setSelectedMonth] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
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

  const canBulkParcel =
    hasPermission(user, 'parcels_manage') ||
    hasPermission(user, 'parcels') ||
    canEdit;
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editingDevotee, setEditingDevotee] = useState(null);
  const [removeTarget, setRemoveTarget] = useState(null);
  const [sendingToCall, setSendingToCall] = useState(false);
  const lastSelectedIdxRef = useRef(null);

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
          source_module: 'Anniversary Management',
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
      const dev = await apiRequest('/api/devotees/anniversaries', {
        cache: false,
      });
      const cleanName = (val) =>
        String(val || '')
          .toLowerCase()
          .replace(/[.,;:'"()\-]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

      const isValidSpouse = (s) =>
        Boolean(s) && !['null', 'none', 'na', 'n a', 'nil'].includes(s);

      const raw = (dev.devotees || []).filter(
        (d) =>
          d.anniversary_month !== null &&
          d.anniversary_day !== null &&
          !d.removed_categories?.includes('anniversary')
      );

      // Normalise each record once; the match loop below compares these
      // cached values instead of re-running the regex for every pair.
      const prepared = raw.map((d) => ({
        d,
        selfNames: [
          cleanName(d.full_name),
          cleanName(d.initiated_name || d.spiritual_name),
        ].filter(Boolean),
        spouse: cleanName(d.spouses_name),
      }));

      const deduped = [];
      const dedupedMeta = [];

      for (const { d, selfNames, spouse } of prepared) {
        // An explicit married-couple relationship from the server always wins
        // over the older spouse-name heuristic. The spouse is not returned as a
        // separate row by /api/devotees/anniversaries.
        if (d.couple?.spouse) {
          deduped.push({
            ...d,
            partner_devotee: d.couple.spouse,
            couple_id: d.couple.id,
            is_married_couple: true,
          });
          dedupedMeta.push({
            month: d.anniversary_month,
            day: d.anniversary_day,
            selfNames,
            spouse,
            explicit: true,
          });
          continue;
        }

        let matchIdx = -1;
        if (selfNames.length > 0 && isValidSpouse(spouse)) {
          matchIdx = dedupedMeta.findIndex((ex) => {
            if (ex.explicit) return false;
            if (
              ex.month !== d.anniversary_month ||
              ex.day !== d.anniversary_day
            ) {
              return false;
            }
            if (!isValidSpouse(ex.spouse)) return false;
            const dSpouseMatchesEx = ex.selfNames.includes(spouse);
            const exSpouseMatchesD = selfNames.includes(ex.spouse);
            return dSpouseMatchesEx && exSpouseMatchesD;
          });
        }

        if (matchIdx !== -1) {
          const existing = deduped[matchIdx];
          if (!existing.photo_url && d.photo_url) {
            deduped[matchIdx] = {
              ...d,
              partner_devotee: existing,
              is_married_couple: true,
            };
            dedupedMeta[matchIdx] = {
              month: d.anniversary_month,
              day: d.anniversary_day,
              selfNames,
              spouse,
              explicit: false,
            };
          } else {
            deduped[matchIdx] = {
              ...existing,
              partner_devotee: d,
              is_married_couple: true,
            };
          }
          continue;
        }
        deduped.push(d);
        dedupedMeta.push({
          month: d.anniversary_month,
          day: d.anniversary_day,
          selfNames,
          spouse,
          explicit: false,
        });
      }

      deduped.sort(
        (a, b) =>
          (a.days_until_anniversary ?? 9999) -
          (b.days_until_anniversary ?? 9999)
      );
      setAllDevotees(deduped);
    } catch (err) {
      console.error(err);
      setError(err.message || 'Failed to load anniversary records');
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

  const sameMonthCount = useMemo(
    () => allDevotees.filter(isSameMonthCelebration).length,
    [allDevotees]
  );

  const tabDevotees = useMemo(() => {
    if (locationTab === 'durgapur') return allDevotees.filter(isDurgapurDevotee);
    if (locationTab === 'outside')
      return allDevotees.filter((d) => !isDurgapurDevotee(d));
    if (locationTab === 'same_month')
      return allDevotees.filter(isSameMonthCelebration);
    return allDevotees;
  }, [allDevotees, locationTab]);

  const monthlyCounts = useMemo(() => {
    const counts = new Map();
    for (const d of tabDevotees) {
      counts.set(d.anniversary_month, (counts.get(d.anniversary_month) || 0) + 1);
    }
    return MONTHS.map((m) => ({
      ...m,
      count: counts.get(m.month) || 0,
    }));
  }, [tabDevotees]);

  const maxMonthCount = useMemo(
    () => Math.max(1, ...monthlyCounts.map((m) => m.count)),
    [monthlyCounts]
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
      list = list.filter((d) => d.anniversary_month === m);
    }

    if (dateFilter) {
      const [, mm, dd] = dateFilter.split('-').map(Number);
      if (mm && dd) {
        list = list.filter(
          (d) =>
            Number(d.anniversary_month) === mm &&
            Number(d.anniversary_day) === dd
        );
      }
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
          (d.spouses_name && d.spouses_name.toLowerCase().includes(q)) ||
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
      list = list.filter((d) => Boolean(d.anniversary_parcel_created));
    } else if (parcelFilter === 'pending_delivery') {
      list = list.filter(
        (d) =>
          Boolean(d.anniversary_parcel_created) && !d.anniversary_parcel_delivered
      );
    } else if (parcelFilter === 'delivered') {
      list = list.filter((d) => Boolean(d.anniversary_parcel_delivered));
    } else if (parcelFilter === 'not_created') {
      list = list.filter((d) => !d.anniversary_parcel_created);
    }

    return list;
  }, [
    tabDevotees,
    locationTab,
    selectedMonth,
    dateFilter,
    selectedPin,
    selectedArea,
    areaSearch,
    selectedCities,
    search,
    verifiedFilter,
    parcelFilter,
  ]);

  const selectedDevotees = useMemo(
    () => allDevotees.filter((d) => selectedIds.has(d.id)),
    [allDevotees, selectedIds]
  );

  const selectAllInView = () => {
    const ids = filteredDevotees.slice(0, 200).map((d) => d.id);
    setSelectedIds(new Set(ids));
    if (filteredDevotees.length > 200) {
      toast.error('Selected the first 200 devotees. Create this batch, then select the rest.');
    }
  };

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
    selectedMonth,
    selectedPin,
    areaSearch,
    selectedCities,
    search,
    verifiedFilter,
    parcelFilter,
  ]);

  const todayAndTomorrowCount = useMemo(
    () =>
      allDevotees.filter(
        (d) =>
          d.days_until_anniversary === 0 || d.days_until_anniversary === 1
      ).length,
    [allDevotees]
  );

  const handleRemoveFromAnniversaries = (d) => {
    if (!canEdit) return;
    setRemoveTarget(d);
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

  // The anniversary endpoint returns only the fields this page displays.
  // Load the complete record before editing so the modal never saves a
  // partial devotee over the existing data.
  const openEditDevotee = async (d) => {
    try {
      const res = await apiRequest(`/api/devotees/${d.id}`);
      setEditingDevotee(res.devotee || d);
    } catch {
      setEditingDevotee(d);
    }
    setEditOpen(true);
  };

  if (loading && allDevotees.length === 0) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        Loading anniversaries...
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

  const activeMonthObj =
    selectedMonth === 'all'
      ? null
      : monthlyCounts.find((m) => m.month === Number(selectedMonth));

  const dateFilterLabel = dateFilter
    ? new Date(`${dateFilter}T00:00:00`).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
      })
    : '';

  const viewTitle = dateFilter
    ? `Anniversaries on ${dateFilterLabel}`
    : activeMonthObj
      ? `${activeMonthObj.name} Anniversaries`
      : 'All Anniversaries';

  const handleExportPdf = async () => {
    const label = dateFilter
      ? dateFilterLabel.replace(/\s+/g, '_')
      : activeMonthObj?.name || 'All_Months';
    await exportCelebrationPdf({
      subtitle: `${viewTitle} — Name, Anniversary, Phone & Address`,
      dateColumnLabel: 'ANNIVERSARY DATE',
      reportTitle: 'Anniversary List',
      monthLabel: 'ANNIVERSARY MONTH',
      accent: 'red',
      includePinCode: true,
      reportMonth: (dateFilter
        ? dateFilterLabel
        : activeMonthObj?.name || 'All Months'
      ).toUpperCase(),
      filename: `ISKCON_Durgapur_${label}_Anniversaries.pdf`,
      rows: [...filteredDevotees]
        .sort((a, b) => {
          const pa = extractPinCode(a.full_address || a.address) || '';
          const pb = extractPinCode(b.full_address || b.address) || '';
          return pa.localeCompare(pb);
        })
        .map((d) => {
        const initName = (d.initiated_name || d.spiritual_name || '').trim();
        const legalName = (d.full_name || '').trim();
        const baseName = initName ? `${initName} (${legalName})` : legalName;
        const spouse = (d.spouses_name || '').trim();
        const displayName =
          spouse && !['null', 'none', 'na', 'n/a'].includes(spouse.toLowerCase())
            ? `${baseName}\nSpouse: ${spouse}`
            : baseName;
        const addr = (d.full_address || d.address || '').trim();
        const city = (d.town_city || d.city || '').trim();
        const fullAddr =
          addr && city && !addr.toLowerCase().includes(city.toLowerCase())
            ? `${addr}, ${city}`
            : addr || city;
        return {
          name: displayName,
          date: d.anniversary_iso || d.anniversary_date || '',
          phone: d.contact_no || d.phone || '',
          address: fullAddr,
          pinCode: extractPinCode(d.full_address || d.address) || '',
          // No anniversary wish-delivery records exist yet, so the PDF shows
          // "NOT RECORDED" instead of the generation date.
          deliveryDate: '',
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
              Anniversaries in View
            </span>
            <Heart className="h-4 w-4 text-rose-600" />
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
          <Heart className="h-3.5 w-3.5" />
          All Anniversaries ({allDevotees.length})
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
        <button
          type="button"
          onClick={() => handleSelectLocationTab('same_month')}
          title="Devotees whose Birthday & Anniversary fall in the same month (send only 1 parcel)"
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold ring-1 transition active:scale-95 ${
            locationTab === 'same_month'
              ? 'bg-gradient-to-r from-violet-600 to-purple-600 text-white ring-violet-600 shadow-md'
              : 'bg-violet-50/80 text-violet-800 ring-violet-200 hover:bg-violet-100'
          }`}
        >
          <Lock className="h-3.5 w-3.5" />
          Same Month: Bday &amp; Anniv ({sameMonthCount})
        </button>
      </div>

      {/* Filters Panel */}
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
        <div className="divide-y divide-slate-100">
          <div className="flex flex-col gap-1.5 py-2.5 first:pt-0 sm:flex-row sm:items-center sm:gap-4">
            <label className="shrink-0 text-[11px] font-semibold text-slate-600 sm:w-44">
              Search Devotees
            </label>
            <div className="relative w-full sm:max-w-xl">
              <Search className="absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Name, spouse, phone, city..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-lg border border-slate-300 py-1.5 pr-2.5 pl-8 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:gap-4">
            <label className="shrink-0 text-[11px] font-semibold text-slate-600 sm:w-44">
              Month View
            </label>
            <select
              value={selectedMonth}
              onChange={(e) => {
                setSelectedMonth(e.target.value);
                setDateFilter('');
              }}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none sm:max-w-xl"
            >
              <option value="all">All Months</option>
              {monthlyCounts.map((m) => (
                <option key={m.month} value={m.month}>
                  {m.name} ({m.count})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:gap-4">
            <label
              htmlFor="anniversary-date-filter"
              className="shrink-0 text-[11px] font-semibold text-slate-600 sm:w-44"
            >
              Date-wise Search
            </label>
            <div className="flex w-full items-center gap-2 sm:max-w-xl">
              <input
                id="anniversary-date-filter"
                type="date"
                value={dateFilter}
                onChange={(e) => {
                  const value = e.target.value;
                  setDateFilter(value);
                  if (value) setSelectedMonth('all');
                }}
                className="min-h-[44px] w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none sm:min-h-0 sm:max-w-xs"
              />
              {dateFilter ? (
                <button
                  type="button"
                  onClick={() => setDateFilter('')}
                  className="min-h-[44px] shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 sm:min-h-0"
                >
                  Clear
                </button>
              ) : null}
              <span className="hidden text-[11px] text-slate-500 sm:inline">
                Pick any date to list anniversaries on that day
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:gap-4">
            <label className="shrink-0 text-[11px] font-semibold text-slate-600 sm:w-44">
              Verification
            </label>
            <select
              value={verifiedFilter}
              onChange={(e) => setVerifiedFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none sm:max-w-xl"
            >
              <option value="all">All Verification</option>
              <option value="verified">Verified</option>
              <option value="unverified">Unverified</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5 py-2.5 last:pb-0 sm:flex-row sm:items-center sm:gap-4">
            <label className="shrink-0 text-[11px] font-semibold text-slate-600 sm:w-44">
              Parcel Stage
            </label>
            <select
              value={parcelFilter}
              onChange={(e) => setParcelFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none sm:max-w-xl"
            >
              <option value="all">All Parcels</option>
              <option value="created">Parcel Created (All)</option>
              <option value="pending_delivery">Parcel Created (Pending Delivery)</option>
              <option value="delivered">Delivered</option>
              <option value="not_created">Not Created</option>
            </select>
          </div>
        </div>
      </div>

      {/* Monthly Anniversary Bar Chart */}
      <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-rose-50 p-2 text-rose-600">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Monthly Anniversary Distribution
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
                onClick={() => {
                  setSelectedMonth(isSelected ? 'all' : String(m.month));
                  setDateFilter('');
                }}
                className={`group flex flex-col items-center rounded-xl p-2 transition ${
                  isSelected
                    ? 'bg-rose-50 ring-2 ring-rose-500'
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
                        ? 'bg-rose-600'
                        : 'bg-rose-400/80 group-hover:bg-rose-500'
                    }`}
                  />
                </div>
                <span
                  className={`mt-2 text-xs font-semibold ${
                    isSelected ? 'text-rose-700' : 'text-slate-500'
                  }`}
                >
                  {m.shortName}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Anniversary Devotees List */}
      <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-rose-50 p-2 text-rose-600">
              <Heart className="h-5 w-5" />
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
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50/70 px-3 py-2 ring-1 ring-rose-100">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-rose-900">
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
                className="h-4 w-4 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
              />
              Select all in view ({Math.min(filteredDevotees.length, 200)})
            </label>

            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-rose-700">
                {selectedIds.size} selected
              </span>
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => setBulkOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-40"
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
            No anniversary records found
          </div>
        ) : (
          <div className="max-h-[650px] overflow-auto rounded-xl border border-slate-200/80">
            <table className="w-full table-auto min-w-[980px] text-left text-sm">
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
                    DATE OF ANNIVERSARY
                  </th>
                  <th className="whitespace-nowrap px-3 py-3">
                    MOBILE NUMBER
                  </th>
                  <th
                    className="px-3 py-3 leading-tight"
                    title="M = Married, U = Unmarried, W = Widow, N = Not Specified"
                  >
                    <span className="block">MARITAL STATUS</span>
                    <span className="block text-[10px] text-slate-400">
                      (M/U/W/N)
                    </span>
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
                  const area = extractArea(
                    d.full_address || d.address,
                    d.town_city || d.city
                  );
                  const initName = (
                    d.initiated_name || d.spiritual_name || ''
                  ).trim();
                  const legalName = (d.full_name || '').trim();
                  const partner = d.partner_devotee;
                  const partnerLegal = (partner?.full_name || '').trim();
                  const isMarriedCouple = Boolean(d.is_married_couple && partnerLegal);
                  const coupleLegalName = isMarriedCouple
                    ? `${legalName} & ${partnerLegal}`
                    : legalName;
                  const displayName = initName
                    ? `${initName} (${coupleLegalName})`
                    : coupleLegalName;
                  const initials = (legalName || initName || '?')
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((word) => word[0])
                    .join('')
                    .toUpperCase();
                  const spouse = (d.spouses_name || '').trim();
                  const hasSpouse =
                    spouse &&
                    !['null', 'none', 'na', 'n/a'].includes(
                      spouse.toLowerCase()
                    );
                  const isInactive = d.status === 'inactive';
                  const sameMonth = isSameMonthCelebration(d);
                  const isLockedSameMonth =
                    sameMonth &&
                    !d.anniversary_parcel_created &&
                    Boolean(d.birthday_parcel_created);
                  return (
                    <tr
                      key={d.id}
                      className={
                        isInactive
                          ? 'bg-rose-50/70 opacity-75 hover:bg-rose-50'
                          : selectedIds.has(d.id)
                          ? 'bg-rose-50/70'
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
                            className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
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
                                openImage(d.photo_url, legalName, d.devotee_id)
                              }
                              title="Click to enlarge photo"
                              className="h-9 w-9 shrink-0 cursor-zoom-in rounded-full object-cover ring-1 ring-slate-200 transition hover:ring-2 hover:ring-rose-400"
                            />
                          ) : (
                            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-100 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200">
                              {initials}
                            </span>
                          )}
                          <div>
                            <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                              <span
                                className={
                                  isInactive ? 'text-rose-800 line-through' : ''
                                }
                              >
                                {displayName || '—'}
                              </span>
                              {isInactive && (
                                <span className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-300">
                                  Inactive
                                </span>
                              )}
                              {isMarriedCouple && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-300">
                                  <Heart className="h-2.5 w-2.5" />
                                  Married Couple
                                </span>
                              )}
                              <VerifiedBadge
                                verified={d.is_verified}
                                verifiedBy={d.verified_by_name}
                                verifiedAt={d.verified_at}
                                showUnverified={false}
                              />
                            </div>
                            {(hasSpouse || d.spouse_photo) && (
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-rose-700">
                                {d.spouse_photo && (
                                  <img
                                    src={d.spouse_photo}
                                    alt={spouse || 'Spouse'}
                                    loading="lazy"
                                    onClick={() =>
                                      openImage(
                                        d.spouse_photo,
                                        `Spouse of ${legalName}`,
                                        spouse || ''
                                      )
                                    }
                                    title="Click to enlarge spouse photo"
                                    className="h-6 w-5 shrink-0 cursor-zoom-in rounded object-cover ring-1 ring-rose-200 transition hover:ring-2 hover:ring-rose-400"
                                  />
                                )}
                                <span>
                                  {hasSpouse ? `Spouse: ${spouse}` : 'Spouse photo'}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-700">
                        <div>{d.anniversary_date || '—'}</div>
                        {sameMonth && (
                          <span
                            title="Birthday and Anniversary fall in the same month — send only 1 parcel"
                            className="mt-1 inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold text-violet-700 ring-1 ring-violet-200"
                          >
                            Same Month · Bday: {d.dob || '—'}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-slate-700">
                        {d.contact_no || d.phone || d.whatsapp_no || '—'}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          title={maritalLabel(d.marital_status)}
                          className={`inline-flex h-6 min-w-[26px] items-center justify-center rounded-md px-1.5 text-[11px] font-bold ${
                            maritalCode(d.marital_status) === 'W'
                              ? 'bg-rose-100 text-rose-700 ring-1 ring-rose-200'
                              : maritalCode(d.marital_status) === 'N'
                              ? 'bg-slate-100 text-slate-500 ring-1 ring-slate-200'
                              : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          }`}
                        >
                          {maritalCode(d.marital_status)}
                        </span>
                      </td>
                      <td className="max-w-[260px] px-3 py-3 text-slate-600">
                        <span className="block break-words text-xs leading-relaxed">
                          {d.full_address || d.address || '—'}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-slate-700">
                        {d.town_city || d.city || '—'}
                      </td>
                      {locationTab === 'durgapur' && (
                        <td className="px-3 py-3 text-slate-700">
                          {area || '—'}
                        </td>
                      )}
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-slate-700">
                        {pin || '—'}
                      </td>
                      {(canEdit || canBulkParcel) && (
                        <td className="px-3 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            {d.anniversary_parcel_delivered ? (
                              <span
                                title="Anniversary parcel delivered for this year"
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Delivered
                              </span>
                            ) : d.anniversary_parcel_created ? (
                              <span
                                title="Anniversary parcel created for this year (pending delivery)"
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700"
                              >
                                <Package className="h-3 w-3" />
                                Parcel Created
                              </span>
                            ) : isLockedSameMonth ? (
                              <span
                                title="Locked: Same-month Birthday & Anniversary — Birthday parcel already created for this year"
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] font-semibold text-violet-700"
                              >
                                <Lock className="h-3 w-3" />
                                Locked (Bday Sent)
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
                                    openEditDevotee(d);
                                  }}
                                  title="Edit devotee profile"
                                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100"
                                >
                                  <Pencil className="h-3 w-3" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveFromAnniversaries(d)}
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
                  className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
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
              {selectedIds.size} couple{selectedIds.size === 1 ? '' : 's'} selected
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
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-rose-400"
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
        defaultOccasion={`Anniversary ${new Date().getFullYear()}`}
        sourceLabel="Anniversary"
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
            toast.error('All selected couples already have an active parcel.');
          }
        }}
      />

      <RemoveMemberModal
        open={Boolean(removeTarget)}
        member={removeTarget}
        category="anniversary"
        onClose={() => setRemoveTarget(null)}
        onCompleted={(res) => {
          const label = res?.merged_devotee_name
            ? ` and linked with ${res.merged_devotee_name} as a married couple`
            : '';
          setAllDevotees((prev) =>
            prev.filter((item) => item.id !== removeTarget?.id)
          );
          toast.success(
            `${removeTarget?.full_name || 'Member'} moved to Removal History${label}.`
          );
          setRemoveTarget(null);
          loadAll({ silent: true });
        }}
      />

      <DevoteeModal
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        onSave={handleSaveDevotee}
        devotee={editingDevotee}
        readOnly={!canEdit}
        t={t}
      />
    </div>
  );
}
