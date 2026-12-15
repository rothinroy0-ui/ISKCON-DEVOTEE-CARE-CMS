import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Phone,
  PhoneCall,
  Search,
  Download,
  History,
  CheckCircle2,
  Pencil,
  RotateCcw,
  Trash2,
  MoreVertical,
  X,
  CopyCheck,
  Info,
  Cake,
  Heart,
  Layers,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';
import VerifiedBadge from '../components/VerifiedBadge';
import { useImagePreview } from '../components/ImagePreviewModal';
import { exportStandardReportPdf } from '../utils/pdfExport';
import {
  PARCEL_SETTABLE_STATUSES,
  parcelDisplayStatus,
  parcelStatusForStorage,
} from '../utils/parcelStatus';

const TABS = ['Pre-Calling', 'Post-Calling'];

function deliveryStatusBadgeClass(status) {
  if (status === 'Delivered') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'Dispatched') return 'border-sky-200 bg-sky-50 text-sky-700';
  if (status === 'Rejected' || status === 'Failed') return 'border-rose-200 bg-rose-50 text-rose-700';
  return 'border-slate-200 bg-slate-100 text-slate-700';
}

const getParcelMonthInfo = (p) => {
  const raw = p.entry_created_at || p.pre_created_at || p.delivery_date || p.completed_at;
  if (!raw) return { key: '', label: '—', shortLabel: '—' };
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return { key: '', label: '—', shortLabel: '—' };
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return {
    key: `${year}-${month}`,
    label: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
    shortLabel: d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
  };
};

const getParcelActivityTimestamp = (p) =>
  p.completed_at || p.last_called_at || p.entry_created_at || p.pre_created_at || null;

const getParcelIstDateKey = (raw) => {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
};

const formatParcelIstDateTime = (raw) => {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
};
const PARCEL_OUTCOMES = [
  'Not Called',
  'Reached',
  'Call Completed',
  'Not Reachable',
  'Switched Off',
  'Busy',
  'Call Back Required',
  'Wrong Number',
];

function fmtShortDate(raw) {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getParcelCelebrationType(p) {
  const occasion = String(p?.occasion || '').toLowerCase();
  const category = String(p?.parcel_category || '').toLowerCase();
  if (category.includes('anniv') || occasion.includes('anniv')) return 'anniversary';
  if (category.includes('birth') || occasion.includes('birth') || occasion.includes('bday')) {
    return 'birthday';
  }
  if (!p?.dob && p?.anniversary_date) return 'anniversary';
  if (p?.dob) return 'birthday';
  return 'other';
}

function getCelebrationDate(p, celebrationFilter) {
  if (celebrationFilter === 'anniversary') return p?.anniversary_date || '';
  if (celebrationFilter === 'birthday') return p?.dob || '';
  const type = getParcelCelebrationType(p);
  if (type === 'anniversary') return p?.anniversary_date || '';
  if (type === 'birthday') return p?.dob || '';
  return p?.dob || p?.anniversary_date || '';
}

function getCelebrationLabel(p) {
  const type = getParcelCelebrationType(p);
  if (type === 'anniversary') return 'Anniversary';
  if (type === 'birthday') return 'Birthday';
  return p?.parcel_category || 'Regular';
}

export default function CallingParcel({ user, fixedTab }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { openImage } = useImagePreview();
  const isAdmin = user?.role === 'admin';

  const [parcels, setParcels] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [internalTab, setInternalTab] = useState(fixedTab || 'Pre-Calling');
  const tab = fixedTab || internalTab;
  const setTab = (next) => {
    if (!fixedTab) setInternalTab(next);
  };
  const [completionFilter, setCompletionFilter] = useState('pending');
  const [celebrationFilter, setCelebrationFilter] = useState('all');
  const [deliveryStatusFilter, setDeliveryStatusFilter] = useState('all');
  const [monthFilter, setMonthFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [cityFilter, setCityFilter] = useState('all');
  const [updatingDeliveryId, setUpdatingDeliveryId] = useState(null);
  const [dupModalOpen, setDupModalOpen] = useState(false);
  const [cleaningDups, setCleaningDups] = useState(false);
  const [visibleCount, setVisibleCount] = useState(60);

  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [deleting, setDeleting] = useState(false);
  const [bulkCompleting, setBulkCompleting] = useState(false);

  const [logModal, setLogModal] = useState(null);
  const [logForm, setLogForm] = useState({
    outcome: 'Reached',
    remarks: '',
    address_confirmed: false,
    recipient_available: false,
    delivery_convenient: false,
    parcel_received: false,
    mahaprasad_feedback: '',
    complaint: '',
    town_city: '',
    full_address: '',
    pin_code: '',
  });
  const [logging, setLogging] = useState(false);

  const [historyModal, setHistoryModal] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [editModal, setEditModal] = useState(null);
  const [editForm, setEditForm] = useState({ is_completed: false, status: 'Not Called', notes: '' });
  const [editing, setEditing] = useState(false);
  const [openMenuId, setOpenMenuId] = useState(null);
  const menuRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [pRes, uRes] = await Promise.allSettled([
        apiRequest('/api/calling/parcel/list', { cache: false }),
        isAdmin ? apiRequest('/api/users', { cache: true }) : Promise.resolve({ users: [] }),
      ]);
      setParcels(pRes.status === 'fulfilled' ? pRes.value.parcels || [] : []);
      setUsers(uRes.status === 'fulfilled' ? uRes.value.users || [] : []);
    } catch (err) {
      setError(err.message || 'Failed to load parcel calling data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const onParcelUpdated = () => load();
    window.addEventListener('cms:parcel-updated', onParcelUpdated);
    return () => window.removeEventListener('cms:parcel-updated', onParcelUpdated);
  }, []);

  const tabParcels = useMemo(
    () => parcels.filter((p) => p.calling_type === tab),
    [parcels, tab]
  );

  const birthdayParcels = useMemo(
    () => tabParcels.filter((p) => getParcelCelebrationType(p) === 'birthday'),
    [tabParcels]
  );

  const anniversaryParcels = useMemo(
    () => tabParcels.filter((p) => getParcelCelebrationType(p) === 'anniversary'),
    [tabParcels]
  );

  const activeCelebrationParcels = useMemo(() => {
    if (celebrationFilter === 'birthday') return birthdayParcels;
    if (celebrationFilter === 'anniversary') return anniversaryParcels;
    return tabParcels;
  }, [tabParcels, birthdayParcels, anniversaryParcels, celebrationFilter]);

  const allTotalCount = tabParcels.length;
  const allCompletedCount = useMemo(
    () => tabParcels.filter((p) => Boolean(p.is_completed)).length,
    [tabParcels]
  );
  const allPendingCount = useMemo(
    () => tabParcels.filter((p) => !p.is_completed).length,
    [tabParcels]
  );

  const birthdayTotalCount = birthdayParcels.length;
  const birthdayCompletedCount = useMemo(
    () => birthdayParcels.filter((p) => Boolean(p.is_completed)).length,
    [birthdayParcels]
  );
  const birthdayPendingCount = useMemo(
    () => birthdayParcels.filter((p) => !p.is_completed).length,
    [birthdayParcels]
  );

  const anniversaryTotalCount = anniversaryParcels.length;
  const anniversaryCompletedCount = useMemo(
    () => anniversaryParcels.filter((p) => Boolean(p.is_completed)).length,
    [anniversaryParcels]
  );
  const anniversaryPendingCount = useMemo(
    () => anniversaryParcels.filter((p) => !p.is_completed).length,
    [anniversaryParcels]
  );

  const totalCallsCount = activeCelebrationParcels.length;
  const totalCompletedCount = useMemo(
    () => activeCelebrationParcels.filter((p) => Boolean(p.is_completed)).length,
    [activeCelebrationParcels]
  );
  const totalPendingCount = useMemo(
    () => activeCelebrationParcels.filter((p) => !p.is_completed).length,
    [activeCelebrationParcels]
  );

  const cities = useMemo(() => {
    const c = new Set();
    activeCelebrationParcels.forEach((p) => {
      const city = String(p.town_city || '').trim();
      if (city) c.add(city);
    });
    return Array.from(c).sort((a, b) => a.localeCompare(b));
  }, [activeCelebrationParcels]);

  const monthOptions = useMemo(() => {
    const map = new Map();
    activeCelebrationParcels.forEach((p) => {
      const info = getParcelMonthInfo(p);
      if (info.key && !map.has(info.key)) map.set(info.key, info.label);
    });
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [activeCelebrationParcels]);

  const duplicateGroups = useMemo(() => {
    const map = new Map();
    for (const p of activeCelebrationParcels) {
      const digits = String(p.contact_no || '').replace(/\D/g, '');
      const phoneKey = digits.length >= 10 ? digits.slice(-10) : '';
      const nameKey = String(p.full_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const key = phoneKey ? `p:${phoneKey}` : p.parcel_code ? `c:${p.parcel_code}` : nameKey ? `n:${nameKey}` : '';
      if (!key) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(p);
    }
    return Array.from(map.entries())
      .filter(([, items]) => items.length > 1)
      .map(([key, items]) => ({ key, items }));
  }, [activeCelebrationParcels]);

  const totalDuplicateExtras = useMemo(
    () => duplicateGroups.reduce((sum, g) => sum + (g.items.length - 1), 0),
    [duplicateGroups]
  );

  const handleCleanDuplicates = async (entryIds) => {
    if (!entryIds.length) return;
    setCleaningDups(true);
    try {
      const res = await apiRequest('/api/calling/parcel/entries/delete', {
        method: 'POST',
        body: JSON.stringify({ entry_ids: entryIds }),
      });
      toast.success(`Removed ${res.removed || entryIds.length} duplicate entry(ies).`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to remove duplicates');
    } finally {
      setCleaningDups(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeCelebrationParcels.filter((p) => {
      const monthInfo = getParcelMonthInfo(p);
      if (monthFilter !== 'all' && monthInfo.key !== monthFilter) return false;
      const actRaw = getParcelActivityTimestamp(p);
      const actDateKey = getParcelIstDateKey(actRaw);
      if (dateFilter) {
        const matchesDate =
          getParcelIstDateKey(p.completed_at) === dateFilter ||
          getParcelIstDateKey(p.last_called_at) === dateFilter ||
          getParcelIstDateKey(p.entry_created_at) === dateFilter;
        if (!matchesDate) return false;
      }
      if (completionFilter === 'pending' && p.is_completed) return false;
      if (completionFilter === 'completed' && !p.is_completed) return false;
      if (deliveryStatusFilter !== 'all' && parcelDisplayStatus(p) !== deliveryStatusFilter) {
        return false;
      }
      if (cityFilter !== 'all' && String(p.town_city || '').trim() !== cityFilter) return false;
      if (!q) return true;
      const celebrationLabel = getCelebrationLabel(p);
      const celebrationDate = getCelebrationDate(p, celebrationFilter);
      const haystack = [
        p.parcel_code,
        p.full_name,
        p.initiated_name,
        p.contact_no,
        p.town_city,
        p.full_address,
        p.parcel_category,
        p.occasion,
        celebrationLabel,
        celebrationDate,
        p.dob,
        p.anniversary_date,
        p.workflow_status,
        p.assigned_to_name,
        p.completed_by_name,
        monthInfo.label,
        monthInfo.shortLabel,
        actDateKey,
        formatParcelIstDateTime(actRaw),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [activeCelebrationParcels, search, monthFilter, dateFilter, completionFilter, deliveryStatusFilter, cityFilter, celebrationFilter]);

  const openLog = (p) => {
    setLogModal(p);
    setLogForm({
      outcome: 'Reached',
      remarks: '',
      address_confirmed: false,
      recipient_available: false,
      delivery_convenient: false,
      parcel_received: false,
      mahaprasad_feedback: '',
      complaint: '',
      town_city: p.town_city || '',
      full_address: p.full_address || '',
      pin_code: p.pin_code || '',
    });
  };

  const submitLog = async (e) => {
    e.preventDefault();
    if (!logModal) return;
    setLogging(true);
    try {
      const addressChanged = ['town_city', 'full_address', 'pin_code'].some(
        (field) =>
          String(logForm[field] || '').trim() !==
          String(logModal[field] || '').trim()
      );
      const payload = {
        entry_id: logModal.entry_id,
        parcel_id: logModal.id,
        call_type: tab,
        outcome: logForm.outcome,
        remarks: logForm.remarks,
        address_confirmed:
          tab === 'Pre-Calling'
            ? logForm.address_confirmed || addressChanged
            : undefined,
        recipient_available: tab === 'Pre-Calling' ? logForm.recipient_available : undefined,
        delivery_convenient: tab === 'Pre-Calling' ? logForm.delivery_convenient : undefined,
        parcel_received: tab === 'Post-Calling' ? logForm.parcel_received : undefined,
        mahaprasad_feedback: tab === 'Post-Calling' ? logForm.mahaprasad_feedback : undefined,
        complaint: tab === 'Post-Calling' ? logForm.complaint : undefined,
      };
      if (addressChanged) {
        payload.address = {
          town_city: logForm.town_city,
          full_address: logForm.full_address,
          pin_code: logForm.pin_code,
        };
      }
      await apiRequest('/api/calling/parcel/call-log', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      toast.success(`${tab} logged for ${logModal.full_name}`);
      setLogModal(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to log call');
    } finally {
      setLogging(false);
    }
  };

  const handleMarkCompleted = async (p) => {
    try {
      const res = await apiRequest(`/api/calling/parcel/complete/${p.entry_id}`, { method: 'POST' });
      toast.success(
        res?.transferred_to_post
          ? `Marked ${p.parcel_code || p.full_name} as Completed & moved to Post-Calling`
          : `Marked ${p.parcel_code || p.full_name} as Completed`
      );
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to mark as completed');
    }
  };

  const handleReopen = async (p) => {
    try {
      await apiRequest(`/api/calling/parcel/reopen/${p.entry_id}`, {
        method: 'POST',
        body: JSON.stringify({ is_completed: false, status: 'Not Called' }),
      });
      toast.success(`Marked ${p.parcel_code || p.full_name} Call as No`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to update call status');
    }
  };

  const handleDeliveryStatusChange = async (p, nextDisplayStatus) => {
    const storageStatus = parcelStatusForStorage(
      nextDisplayStatus,
      p.delivery_method || 'delhivery'
    );
    setUpdatingDeliveryId(p.entry_id);
    try {
      await apiRequest(`/api/parcels/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ workflow_status: storageStatus }),
      });
      toast.success(`${p.parcel_code || p.full_name}: ${nextDisplayStatus}`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to update delivery status');
    } finally {
      setUpdatingDeliveryId(null);
    }
  };

  const handleQuickOutcome = async (p, outcome) => {
    try {
      const res = await apiRequest('/api/calling/parcel/call-log', {
        method: 'POST',
        body: JSON.stringify({
          entry_id: p.entry_id,
          parcel_id: p.id,
          call_type: tab,
          outcome,
        }),
      });
      toast.success(
        res?.transferred_to_post
          ? `${p.full_name}: Completed & moved to Post-Calling`
          : `${p.full_name}: ${outcome}`
      );
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to update outcome');
    }
  };

  const handleDeleteRow = async (p) => {
    const ok = await confirm({
      title: 'Delete from Calling Queue?',
      message: `Remove "${p.full_name}" (${p.parcel_code}) from ${tab}? Historical call logs will be preserved.`,
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiRequest('/api/calling/parcel/entries/delete', {
        method: 'POST',
        body: JSON.stringify({ entry_ids: [p.entry_id] }),
      });
      toast.success(`Removed ${p.parcel_code || p.full_name} from ${tab}.`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to remove entry');
    }
  };

  const openEditModal = (p) => {
    setEditModal(p);
    setEditForm({
      is_completed: Boolean(p.is_completed),
      status: p.status || p.last_outcome || 'Not Called',
      notes: p.notes || '',
    });
  };

  const submitEdit = async (e) => {
    e.preventDefault();
    if (!editModal) return;
    setEditing(true);
    try {
      await apiRequest(`/api/calling/parcel/reopen/${editModal.entry_id}`, {
        method: 'POST',
        body: JSON.stringify({
          is_completed: editForm.is_completed,
          status: editForm.is_completed ? editForm.status || 'Completed' : editForm.status || 'Not Called',
          notes: editForm.notes,
        }),
      });
      toast.success(`Updated ${editModal.parcel_code || editModal.full_name}`);
      setEditModal(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to update entry');
    } finally {
      setEditing(false);
    }
  };

  const handleAssignCaller = async (entryId, callerId) => {
    try {
      await apiRequest(`/api/calling/parcel/entry/${entryId}`, {
        method: 'PATCH',
        body: JSON.stringify({ assigned_to: callerId ? Number(callerId) : null }),
      });
      toast.success('Caller updated');
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to assign caller');
    }
  };

  const openHistory = async (p) => {
    setHistoryModal(p);
    setHistory([]);
    setHistoryLoading(true);
    try {
      const res = await apiRequest(
        `/api/calling/parcel/history/${p.id}?call_type=${encodeURIComponent(tab)}`,
        { cache: false }
      );
      setHistory(res.history || []);
    } catch (err) {
      toast.error(err.message || 'Failed to load history');
    } finally {
      setHistoryLoading(false);
    }
  };

  const exportCsv = () => {
    const dateHeader =
      celebrationFilter === 'anniversary'
        ? 'Anniversary Date'
        : celebrationFilter === 'birthday'
        ? 'Date of Birth'
        : 'Birthday / Anniversary Date';
    const headers = [
      'Type',
      'Celebration',
      'Name',
      dateHeader,
      'Phone',
      'City',
      'Delivery Status',
      'Call',
      'Outcome',
      'Caller',
      'Calls',
    ];
    const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.map(escape).join(',')];
    for (const p of filtered) {
      lines.push(
        [
          p.calling_type,
          getCelebrationLabel(p),
          p.full_name,
          getCelebrationDate(p, celebrationFilter),
          p.contact_no,
          p.town_city,
          parcelDisplayStatus(p),
          p.is_completed ? 'Yes' : 'No',
          p.last_outcome || p.status || 'Not Called',
          p.assigned_to_name || 'Unassigned',
          p.call_count || 0,
        ]
          .map(escape)
          .join(',')
      );
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const celSuffix = celebrationFilter === 'all' ? '' : `_${celebrationFilter}`;
    a.download = `ISKCON_${tab.replace('-', '_')}${celSuffix}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleSelect = (entryId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filtered.length && filtered.length > 0) setSelectedIds(new Set());
    else setSelectedIds(new Set(filtered.map((p) => p.entry_id)));
  };

  const handleBulkComplete = async () => {
    if (selectedIds.size === 0) return;
    const ok = await confirm({
      title: 'Mark Selected as Completed?',
      message:
        tab === 'Pre-Calling'
          ? `Mark ${selectedIds.size} selected Pre-Calling entry(ies) as Completed?`
          : `Mark ${selectedIds.size} selected Post-Calling entry(ies) as Completed?`,
      confirmText: 'Mark Completed',
    });
    if (!ok) return;
    setBulkCompleting(true);
    try {
      const res = await apiRequest('/api/calling/parcel/complete-bulk', {
        method: 'POST',
        body: JSON.stringify({ entry_ids: Array.from(selectedIds) }),
      });
      const movedText =
        res.transferred_to_post > 0
          ? ` (${res.transferred_to_post} moved to Post-Calling)`
          : '';
      toast.success(`Marked ${res.completed || 0} entry(ies) as Completed${movedText}.`);
      setSelectedIds(new Set());
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to complete selected entries');
    } finally {
      setBulkCompleting(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    const ok = await confirm({
      title: 'Remove from Calling Queue?',
      message: `Remove ${selectedIds.size} selected parcel(s) from ${tab}? Historical call logs will be preserved.`,
      confirmText: 'Remove',
      variant: 'danger',
    });
    if (!ok) return;
    setDeleting(true);
    try {
      const res = await apiRequest('/api/calling/parcel/entries/delete', {
        method: 'POST',
        body: JSON.stringify({ entry_ids: Array.from(selectedIds) }),
      });
      toast.success(`Removed ${res.removed || 0} entry(ies).`);
      setSelectedIds(new Set());
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to remove entries');
    } finally {
      setDeleting(false);
    }
  };

  const exportPdf = async () => {
    try {
      const celebrationLabel =
        celebrationFilter === 'anniversary'
          ? 'Anniversary'
          : celebrationFilter === 'birthday'
          ? 'Birthday'
          : 'All Celebrations';
      const dateHead =
        celebrationFilter === 'anniversary'
          ? 'ANNIVERSARY DATE'
          : celebrationFilter === 'birthday'
          ? 'DATE OF BIRTH'
          : 'DOB / ANNIVERSARY';
      await exportStandardReportPdf({
        reportTitle: `Parcel ${tab} Report (${celebrationLabel})`,
        subtitle: `Parcel ${tab} List · ${filtered.length} parcel(s)`,
        leftMeta: `CALLING TAB: ${tab.toUpperCase()} (${celebrationLabel.toUpperCase()})`,
        rightMeta: `RECORDS: ${filtered.length}`,
        head: ['S.NO.', 'NAME', 'CELEBRATION', dateHead, 'PHONE', 'CITY', 'DELIVERY STATUS', 'CALL', 'CALLS'],
        body: filtered.map((p, idx) => [
          String(idx + 1),
          p.full_name || '',
          getCelebrationLabel(p),
          getCelebrationDate(p, celebrationFilter),
          p.contact_no || '',
          p.town_city || '',
          parcelDisplayStatus(p),
          p.is_completed ? 'Yes' : 'No',
          String(p.call_count || 0),
        ]),
        filename: `ISKCON_Parcel_${tab}_${celebrationLabel.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.pdf`,
        accent: 'green',
        orientation: 'portrait',
        footerLabel: `ISKCON Radhapur Devotee Care · Parcel ${tab} Report`,
      });
      toast.success('PDF exported');
    } catch (err) {
      toast.error(err.message || 'Failed to export PDF');
    }
  };

  if (loading) {
    return <div className="py-16 text-center text-sm text-slate-500">Loading parcel calling data...</div>;
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
          <button onClick={load} className="ml-3 font-semibold underline">
            Retry
          </button>
        </div>
      )}

      <div className="flex items-start gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-medium text-sky-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          <b>Courier parcels only.</b>{' '}
          {tab === 'Pre-Calling'
            ? 'Every Courier Delivery parcel enters Prasadam Prasthana Seva once marked Dispatched.'
            : 'When a courier parcel is marked Delivered it automatically appears here (Prasadam Receipt Seva).'}{' '}
          Local Durgapur deliveries stay in the Local Home Delivery workflow and never enter this queue.
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => {
            setCompletionFilter('all');
            setSelectedIds(new Set());
            setVisibleCount(60);
          }}
          className={`rounded-2xl border p-4 text-left shadow-sm transition ${
            completionFilter === 'all'
              ? 'border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-600'
              : 'border-slate-200 border-l-4 border-l-indigo-500 bg-white hover:bg-indigo-50/30'
          }`}
        >
          <p className="text-xs font-bold uppercase tracking-wide text-indigo-700">
            Total Number of Calls
          </p>
          <p className="mt-1 text-3xl font-extrabold text-indigo-800">
            {totalCallsCount}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-indigo-700/90">
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100/80 px-2 py-0.5 text-amber-900">
              <Cake className="h-3 w-3" /> Birthday: {birthdayTotalCount}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100/80 px-2 py-0.5 text-rose-700">
              <Heart className="h-3 w-3" /> Anniversary: {anniversaryTotalCount}
            </span>
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            setCompletionFilter('completed');
            setSelectedIds(new Set());
            setVisibleCount(60);
          }}
          className={`rounded-2xl border p-4 text-left shadow-sm transition ${
            completionFilter === 'completed'
              ? 'border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-600'
              : 'border-slate-200 border-l-4 border-l-emerald-500 bg-white hover:bg-emerald-50/30'
          }`}
        >
          <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
            {tab === 'Post-Calling' ? 'Post-Calling Called (Yes)' : 'Pre-Calling Called (Yes)'}
          </p>
          <p className="mt-1 text-3xl font-extrabold text-emerald-700">
            {totalCompletedCount}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-emerald-700/90">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100/80 px-2 py-0.5">
              <Cake className="h-3 w-3" /> Birthday: {birthdayCompletedCount}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100/80 px-2 py-0.5 text-rose-700">
              <Heart className="h-3 w-3" /> Anniversary: {anniversaryCompletedCount}
            </span>
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            setCompletionFilter('pending');
            setSelectedIds(new Set());
            setVisibleCount(60);
          }}
          className={`rounded-2xl border p-4 text-left shadow-sm transition ${
            completionFilter === 'pending'
              ? 'border-rose-600 bg-rose-50/70 ring-2 ring-rose-600'
              : 'border-slate-200 border-l-4 border-l-rose-500 bg-white hover:bg-rose-50/30'
          }`}
        >
          <p className="text-xs font-bold uppercase tracking-wide text-rose-700">
            {tab === 'Post-Calling' ? 'Post-Calling Pending (No)' : 'Pre-Calling Pending (No)'}
          </p>
          <p className="mt-1 text-3xl font-extrabold text-rose-700">
            {totalPendingCount}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-rose-700/90">
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100/80 px-2 py-0.5 text-amber-900">
              <Cake className="h-3 w-3" /> Birthday Pending: {birthdayPendingCount}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100/80 px-2 py-0.5 text-rose-800">
              <Heart className="h-3 w-3" /> Anniversary: {anniversaryPendingCount}
            </span>
          </div>
        </button>
      </div>

      {/* Celebration Tabs (Tablet Switcher): All | Birthday | Anniversary */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-2 shadow-xs sm:grid-cols-3">
        <button
          type="button"
          onClick={() => {
            setCelebrationFilter('all');
            setSelectedIds(new Set());
            setVisibleCount(60);
          }}
          className={`flex items-center justify-between gap-2 rounded-xl px-4 py-3 text-left transition active:scale-[0.99] ${
            celebrationFilter === 'all'
              ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm'
              : 'bg-indigo-50/60 text-indigo-900 hover:bg-indigo-100/70'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Layers className="h-5 w-5 shrink-0" />
            <div>
              <p className="text-xs font-extrabold sm:text-sm">All Calls</p>
              <p
                className={`text-[11px] font-medium ${
                  celebrationFilter === 'all' ? 'text-indigo-50' : 'text-indigo-700'
                }`}
              >
                Pending: {allPendingCount} · Total: {allTotalCount}
              </p>
            </div>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
              celebrationFilter === 'all'
                ? 'bg-white/25 text-white'
                : 'bg-indigo-200/70 text-indigo-950'
            }`}
          >
            {allPendingCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setCelebrationFilter('birthday');
            setSelectedIds(new Set());
            setVisibleCount(60);
          }}
          className={`flex items-center justify-between gap-2 rounded-xl px-4 py-3 text-left transition active:scale-[0.99] ${
            celebrationFilter === 'birthday'
              ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-sm'
              : 'bg-amber-50/60 text-amber-900 hover:bg-amber-100/70'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Cake className="h-5 w-5 shrink-0" />
            <div>
              <p className="text-xs font-extrabold sm:text-sm">Birthday Calls</p>
              <p
                className={`text-[11px] font-medium ${
                  celebrationFilter === 'birthday' ? 'text-amber-50' : 'text-amber-700'
                }`}
              >
                Pending: {birthdayPendingCount} · Total: {birthdayTotalCount}
              </p>
            </div>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
              celebrationFilter === 'birthday'
                ? 'bg-white/25 text-white'
                : 'bg-amber-200/70 text-amber-950'
            }`}
          >
            {birthdayPendingCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setCelebrationFilter('anniversary');
            setSelectedIds(new Set());
            setVisibleCount(60);
          }}
          className={`flex items-center justify-between gap-2 rounded-xl px-4 py-3 text-left transition active:scale-[0.99] ${
            celebrationFilter === 'anniversary'
              ? 'bg-gradient-to-r from-rose-600 to-pink-600 text-white shadow-sm'
              : 'bg-rose-50/60 text-rose-900 hover:bg-rose-100/70'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Heart className="h-5 w-5 shrink-0" />
            <div>
              <p className="text-xs font-extrabold sm:text-sm">Anniversary Calls</p>
              <p
                className={`text-[11px] font-medium ${
                  celebrationFilter === 'anniversary' ? 'text-rose-50' : 'text-rose-700'
                }`}
              >
                Pending: {anniversaryPendingCount} · Total: {anniversaryTotalCount}
              </p>
            </div>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
              celebrationFilter === 'anniversary'
                ? 'bg-white/25 text-white'
                : 'bg-rose-200/70 text-rose-950'
            }`}
          >
            {anniversaryPendingCount}
          </span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        {!fixedTab && (
          <div className="flex items-center gap-2">
            {TABS.map((tabName) => (
              <button
                key={tabName}
                onClick={() => {
                  setTab(tabName);
                  setSelectedIds(new Set());
                }}
                className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                  tab === tabName ? 'bg-indigo-600 text-white' : 'border border-slate-200 text-slate-700'
                }`}
              >
                {tabName}
              </button>
            ))}
          </div>
        )}
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleCount(60);
            }}
            placeholder="Search parcels by code, name, initiated name, phone, city..."
            className="w-full rounded-xl border border-slate-200 py-2 pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <select
          value={monthFilter}
          onChange={(e) => {
            setMonthFilter(e.target.value);
            setSelectedIds(new Set());
            setVisibleCount(60);
          }}
          className="rounded-xl border border-indigo-200 bg-indigo-50/50 px-3 py-2 text-xs font-semibold text-indigo-800"
        >
          <option value="all">All Months</option>
          {monthOptions.map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
        <div className="flex items-center gap-1">
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setSelectedIds(new Set());
              setVisibleCount(60);
            }}
            title="Filter by activity date"
            className="rounded-xl border border-indigo-200 bg-indigo-50/50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800"
          />
          {dateFilter && (
            <button
              type="button"
              onClick={() => setDateFilter('')}
              className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100"
              title="Clear date filter"
            >
              ×
            </button>
          )}
        </div>
        <select
          value={cityFilter}
          onChange={(e) => {
            setCityFilter(e.target.value);
            setSelectedIds(new Set());
            setVisibleCount(60);
          }}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="all">All Cities</option>
          {cities.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          value={completionFilter}
          onChange={(e) => {
            setCompletionFilter(e.target.value);
            setSelectedIds(new Set());
            setVisibleCount(60);
          }}
          title="Filter by Call (Yes / No)"
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="pending">Call: No</option>
          <option value="completed">Call: Yes</option>
          <option value="all">Call: All</option>
        </select>
        <select
          value={deliveryStatusFilter}
          onChange={(e) => {
            setDeliveryStatusFilter(e.target.value);
            setSelectedIds(new Set());
            setVisibleCount(60);
          }}
          title="Filter by Delivery Status"
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="all">Delivery: All</option>
          {PARCEL_SETTABLE_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <button
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700"
        >
          <Download className="h-3.5 w-3.5" /> CSV
        </button>
        <button
          onClick={exportPdf}
          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
        >
          <Download className="h-3.5 w-3.5" /> PDF
        </button>
        <button
          type="button"
          onClick={() => setDupModalOpen(true)}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
            totalDuplicateExtras > 0
              ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
          }`}
        >
          <CopyCheck className="h-3.5 w-3.5" />
          {totalDuplicateExtras > 0 ? `Duplicates (${totalDuplicateExtras})` : 'Check Duplicates'}
        </button>
        {selectedIds.size > 0 && (
          <button
            onClick={handleBulkComplete}
            disabled={bulkCompleting}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {bulkCompleting ? 'Completing...' : `Mark Completed (${selectedIds.size})`}
          </button>
        )}
        {selectedIds.size > 0 && (
          <button
            onClick={handleBulkDelete}
            disabled={deleting}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {deleting ? 'Deleting...' : `Delete (${selectedIds.size})`}
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
        {filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-base font-semibold italic text-amber-800">
              “Every call is an opportunity to serve. Every service is an opportunity to remember Krishna.” 🙏
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-3">
                    <input
                      type="checkbox"
                      checked={filtered.length > 0 && selectedIds.size === filtered.length}
                      onChange={toggleSelectAll}
                      className="h-3.5 w-3.5 rounded border-slate-300"
                    />
                  </th>
                  <th className="w-12 px-2 py-3">SL NO</th>
                  <th className="px-3 py-3">Name</th>
                  <th className="px-3 py-3">
                    {celebrationFilter === 'anniversary'
                      ? 'Anniversary Date'
                      : celebrationFilter === 'birthday'
                      ? 'Date of Birth'
                      : 'Birthday / Anniversary'}
                  </th>
                  <th className="px-3 py-3">Month & Seva</th>
                  <th className="px-3 py-3">Phone</th>
                  <th className="px-3 py-3">City / Address</th>
                  <th className="px-3 py-3">Delivery Status</th>
                  <th className="px-3 py-3">Call</th>
                  <th className="px-3 py-3">Calls</th>
                  <th className="px-3 py-3">Date & Time</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.slice(0, visibleCount).map((p, idx) => (
                  <tr key={p.entry_id} className="hover:bg-slate-50/80">
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(p.entry_id)}
                        onChange={() => toggleSelect(p.entry_id)}
                        className="h-3.5 w-3.5 rounded border-slate-300"
                      />
                    </td>
                    <td className="px-2 py-3 font-mono text-xs font-semibold text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2.5">
                        {p.photo_url ? (
                          <img
                            src={p.photo_url}
                            alt={p.full_name}
                            loading="lazy"
                            onClick={() =>
                              openImage(p.photo_url, p.full_name, p.parcel_code)
                            }
                            title="Click to enlarge photo"
                            className="h-8 w-8 shrink-0 cursor-zoom-in rounded-full object-cover ring-1 ring-slate-200 transition hover:ring-2 hover:ring-indigo-400"
                          />
                        ) : (
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                            {(p.full_name || 'D').slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-900">{p.full_name}</span>
                            <VerifiedBadge
                              verified={p.is_verified}
                              verifiedAt={p.verified_at}
                              showUnverified={false}
                            />
                          </div>
                          {p.initiated_name && (
                            <div className="mt-0.5 text-[11px] font-medium text-indigo-600">
                              {p.initiated_name}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-700">
                      {(() => {
                        const celType = getParcelCelebrationType(p);
                        const celDate = getCelebrationDate(p, celebrationFilter);
                        return (
                          <div>
                            {celType === 'anniversary' ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200">
                                <Heart className="h-2.5 w-2.5" /> Anniversary
                              </span>
                            ) : celType === 'birthday' ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200">
                                <Cake className="h-2.5 w-2.5" /> Birthday
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                {p.parcel_category || 'Regular'}
                              </span>
                            )}
                            <span className="mt-1 block font-medium text-slate-700">
                              {celDate || '—'}
                            </span>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="px-3 py-3 text-xs">
                      <span className="inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        {getParcelMonthInfo(p).shortLabel}
                      </span>
                      <span className="mt-0.5 block text-[11px] font-medium text-slate-600">
                        {p.parcel_category || tab}
                        {p.occasion ? ` · ${p.occasion}` : ''}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      {p.contact_no ? (
                        <a href={`tel:${p.contact_no}`} className="inline-flex items-center gap-1 text-indigo-700 hover:underline">
                          <Phone className="h-3.5 w-3.5" />
                          {p.contact_no}
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="max-w-[240px] px-3 py-3 text-xs text-slate-600">
                      <span className="block break-words">{p.town_city || '—'}</span>
                      <span className="block break-words text-slate-400">{p.full_address || ''}</span>
                    </td>
                    <td className="px-3 py-3">
                      {(() => {
                        const delStatus = parcelDisplayStatus(p);
                        const statusOptions = PARCEL_SETTABLE_STATUSES.includes(delStatus)
                          ? PARCEL_SETTABLE_STATUSES
                          : [delStatus, ...PARCEL_SETTABLE_STATUSES];
                        return (
                          <select
                            value={delStatus}
                            disabled={updatingDeliveryId === p.entry_id}
                            onChange={(e) => handleDeliveryStatusChange(p, e.target.value)}
                            title="Update parcel delivery status"
                            className={`w-fit rounded-lg border px-2 py-1 text-[11px] font-bold focus:outline-none disabled:opacity-60 ${deliveryStatusBadgeClass(
                              delStatus
                            )}`}
                          >
                            {statusOptions.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        );
                      })()}
                    </td>
                    <td className="px-3 py-3">
                      <select
                        value={p.is_completed ? 'yes' : 'no'}
                        onChange={(e) => {
                          if (e.target.value === 'yes' && !p.is_completed) {
                            handleMarkCompleted(p);
                          } else if (e.target.value === 'no' && p.is_completed) {
                            handleReopen(p);
                          }
                        }}
                        title="Call status (Yes / No)"
                        className={`w-fit rounded-lg border px-2.5 py-1 text-[11px] font-bold focus:outline-none ${
                          p.is_completed
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-rose-200 bg-rose-50 text-rose-700'
                        }`}
                      >
                        <option value="no">No</option>
                        <option value="yes">Yes</option>
                      </select>
                    </td>
                    <td className="px-3 py-3 text-center">{p.call_count || 0}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-[11px] text-slate-600">
                      <span className="block font-medium text-slate-800">
                        {formatParcelIstDateTime(getParcelActivityTimestamp(p))}
                      </span>
                      {p.completed_by_name && (
                        <span className="block text-[10px] text-emerald-700">
                          By {p.completed_by_name}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div
                        className="relative inline-block text-left"
                        ref={openMenuId === p.entry_id ? menuRef : null}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setOpenMenuId((prev) =>
                              prev === p.entry_id ? null : p.entry_id
                            )
                          }
                          title="Actions"
                          className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                        {openMenuId === p.entry_id && (
                          <div className="absolute right-0 z-50 mt-1 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                openLog(p);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-sky-700 hover:bg-sky-50"
                            >
                              <PhoneCall className="h-3.5 w-3.5" /> Log Call / Address
                            </button>
                            {!p.is_completed ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleMarkCompleted(p);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Mark Completed
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleReopen(p);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-amber-700 hover:bg-amber-50"
                              >
                                <RotateCcw className="h-3.5 w-3.5" /> Reopen
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                openEditModal(p);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {visibleCount < filtered.length && (
        <div className="text-center">
          <button
            onClick={() => setVisibleCount((c) => c + 60)}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
          >
            Show More ({filtered.length - visibleCount} remaining)
          </button>
        </div>
      )}

      {/* Log Modal */}
      {logModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {tab} — {logModal.full_name}
              </h3>
              <button onClick={() => setLogModal(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={submitLog} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Outcome</label>
                <input
                  value={logForm.outcome}
                  onChange={(e) => setLogForm({ ...logForm, outcome: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Reached, Not Reachable, etc."
                />
              </div>

              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3">
                <p className="text-xs font-bold text-sky-900">Address (Courier)</p>
                <p className="mt-0.5 text-[11px] text-sky-800/80">
                  Correct the courier address if the devotee moved. The parcel and devotee
                  profile are updated together.
                </p>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">City / Town</label>
                    <input
                      type="text"
                      value={logForm.town_city}
                      onChange={(e) => setLogForm({ ...logForm, town_city: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">PIN Code</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={logForm.pin_code}
                      onChange={(e) => setLogForm({ ...logForm, pin_code: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div className="mt-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Full Address</label>
                  <textarea
                    value={logForm.full_address}
                    onChange={(e) => setLogForm({ ...logForm, full_address: e.target.value })}
                    rows={2}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
              {tab === 'Pre-Calling' ? (
                <>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={logForm.address_confirmed}
                      onChange={(e) => setLogForm({ ...logForm, address_confirmed: e.target.checked })}
                    />
                    Address confirmed
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={logForm.recipient_available}
                      onChange={(e) => setLogForm({ ...logForm, recipient_available: e.target.checked })}
                    />
                    Recipient available
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={logForm.delivery_convenient}
                      onChange={(e) => setLogForm({ ...logForm, delivery_convenient: e.target.checked })}
                    />
                    Delivery convenient
                  </label>
                </>
              ) : (
                <>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={logForm.parcel_received}
                      onChange={(e) => setLogForm({ ...logForm, parcel_received: e.target.checked })}
                    />
                    Parcel received
                  </label>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Mahaprasad Feedback</label>
                    <textarea
                      value={logForm.mahaprasad_feedback}
                      onChange={(e) => setLogForm({ ...logForm, mahaprasad_feedback: e.target.value })}
                      rows={2}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Complaint / Issue</label>
                    <textarea
                      value={logForm.complaint}
                      onChange={(e) => setLogForm({ ...logForm, complaint: e.target.value })}
                      rows={2}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Remarks</label>
                <textarea
                  value={logForm.remarks}
                  onChange={(e) => setLogForm({ ...logForm, remarks: e.target.value })}
                  rows={3}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setLogModal(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={logging}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {logging ? 'Saving...' : 'Save Call'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Calling Status Modal */}
      {editModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                Edit Status — {editModal.full_name}
              </h3>
              <button onClick={() => setEditModal(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={submitEdit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Call (Yes / No)</label>
                <select
                  value={editForm.is_completed ? 'yes' : 'no'}
                  onChange={(e) => {
                    const done = e.target.value === 'yes';
                    setEditForm({
                      ...editForm,
                      is_completed: done,
                      status: done ? 'Completed' : 'Not Called',
                    });
                  }}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="no">No (Not Called)</option>
                  <option value="yes">Yes (Called)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Calling Status</label>
                <select
                  value={editForm.status}
                  onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="Not Called">Not Called</option>
                  <option value="Reached">Reached</option>
                  <option value="Call Back Required">Call Back Required</option>
                  <option value="Not Reachable">Not Reachable</option>
                  <option value="Switched Off">Switched Off</option>
                  <option value="Busy">Busy</option>
                  <option value="Wrong Number">Wrong Number</option>
                  <option value="Completed">Completed</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
                <textarea
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  rows={3}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditModal(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editing}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {editing ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* History Modal */}
      {historyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {tab} History — {historyModal.full_name}
              </h3>
              <button onClick={() => setHistoryModal(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            {historyLoading ? (
              <p className="py-8 text-center text-sm text-slate-500">Loading...</p>
            ) : history.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">No call history yet.</p>
            ) : (
              <div className="max-h-96 space-y-3 overflow-y-auto">
                {history.map((h) => (
                  <div key={h.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-slate-900">{h.call_type}</span>
                      <span className="text-xs text-slate-500">{new Date(h.called_at).toLocaleString()}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">Outcome: {h.outcome}</p>
                    {h.remarks && <p className="mt-1 text-xs text-slate-600">Remarks: {h.remarks}</p>}
                    {h.address_confirmed !== null && <p className="mt-1 text-xs text-slate-600">Address confirmed: {String(h.address_confirmed)}</p>}
                    {h.parcel_received !== null && <p className="mt-1 text-xs text-slate-600">Parcel received: {String(h.parcel_received)}</p>}
                    {h.mahaprasad_feedback && <p className="mt-1 text-xs text-slate-600">Feedback: {h.mahaprasad_feedback}</p>}
                    {h.complaint && <p className="mt-1 text-xs text-amber-700">Complaint: {h.complaint}</p>}
                    <p className="mt-1 text-xs text-slate-500">Caller: {h.caller_name || `#${h.caller_id}`}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {dupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Duplicate Checker — {tab === 'Post-Calling' ? 'Delivery Seva' : 'Parcel Seva'}
                </h3>
                <p className="text-xs text-slate-500">
                  {duplicateGroups.length === 0
                    ? 'No duplicate calling entries found!'
                    : `Found ${duplicateGroups.length} duplicate group(s) (${totalDuplicateExtras} extra entry/ies).`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDupModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {duplicateGroups.length === 0 ? (
              <div className="py-10 text-center text-sm font-medium text-emerald-700">
                All entries in this list are unique. No duplicates found!
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {duplicateGroups.map((group) => {
                  const keep =
                    group.items.find((x) => x.is_completed) || group.items[0];
                  const extras = group.items
                    .filter((x) => x.entry_id !== keep.entry_id)
                    .map((x) => x.entry_id);
                  return (
                    <div
                      key={group.key}
                      className="rounded-xl border border-amber-200 bg-amber-50/40 p-3"
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {keep.full_name} ({group.items.length} entries)
                        </span>
                        <button
                          type="button"
                          disabled={cleaningDups}
                          onClick={() => handleCleanDuplicates(extras)}
                          className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          Remove {extras.length} Duplicate{extras.length > 1 ? 's' : ''}
                        </button>
                      </div>
                      <div className="space-y-1 text-[11px] text-slate-600">
                        {group.items.map((item) => (
                          <div
                            key={item.entry_id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-slate-200/70"
                          >
                            <span>
                              <strong>{item.full_name}</strong> · {item.contact_no || 'No Phone'} ·{' '}
                              {item.parcel_code || '—'}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                item.entry_id === keep.entry_id
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {item.entry_id === keep.entry_id ? 'Keep' : 'Duplicate'} ({item.is_completed ? 'Yes' : 'No'})
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3">
              {duplicateGroups.length > 0 && (
                <button
                  type="button"
                  disabled={cleaningDups}
                  onClick={() => {
                    const allExtras = duplicateGroups.flatMap((g) => {
                      const keep = g.items.find((x) => x.is_completed) || g.items[0];
                      return g.items
                        .filter((x) => x.entry_id !== keep.entry_id)
                        .map((x) => x.entry_id);
                    });
                    handleCleanDuplicates(allExtras);
                  }}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  {cleaningDups ? 'Cleaning...' : `Clean All Duplicates (${totalDuplicateExtras})`}
                </button>
              )}
              <button
                type="button"
                onClick={() => setDupModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
