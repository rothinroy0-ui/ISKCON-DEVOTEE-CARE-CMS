import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Phone,
  PhoneCall,
  Search,
  Download,
  Plus,
  History,
  CheckCircle2,
  X,
  Pencil,
  RotateCcw,
  Trash2,
  MoreVertical,
  Cake,
  Heart,
  CopyCheck,
  Package,
  Home,
  Truck,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';
import DevoteeModal from '../components/DevoteeModal';
import BulkParcelCreateModal from '../components/BulkParcelCreateModal';
import VerifiedBadge from '../components/VerifiedBadge';
import { useImagePreview } from '../components/ImagePreviewModal';
import { exportStandardReportPdf } from '../utils/pdfExport';
import { extractPinCode } from '../utils/pinCode';
import { hasPermission } from '../utils/permissions';

function isDurgapurDevotee(d) {
  const city = String(d?.town_city || '').trim().toLowerCase();
  const addr = String(d?.full_address || '').trim().toLowerCase();
  return city.includes('durgapur') || addr.includes('durgapur') || city === 'dgp';
}

const OUTCOMES = [
  'Not Called',
  'Call Completed',
  'Not Reachable',
  'Switched Off',
  'Busy',
  'Call Back Required',
  'Wrong Number',
];

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const parseMonthNum = (val) => {
  if (!val) return null;
  const s = String(val).trim();
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s);
    return n >= 1 && n <= 12 ? n : null;
  }
  const iso = s.match(/^(\d{4})-(\d{1,2})/);
  if (iso) {
    const n = Number(iso[2]);
    return n >= 1 && n <= 12 ? n : null;
  }
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (dmy) {
    const n = Number(dmy[2]);
    return n >= 1 && n <= 12 ? n : null;
  }
  const lower = s.toLowerCase();
  const idx = MONTH_NAMES.findIndex((m) => lower.includes(m.toLowerCase()) || lower.includes(m.slice(0, 3).toLowerCase()));
  if (idx >= 0) return idx + 1;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.getMonth() + 1;
};

const getDevoteeCallingMonth = (d, celebrationFilter) => {
  const num =
    parseMonthNum(d.birthday_month) ||
    parseMonthNum(celebrationFilter === 'anniversary' ? d.anniversary_date : d.dob) ||
    parseMonthNum(d.sent_at);
  return num ? { monthNum: num, monthName: MONTH_NAMES[num - 1] } : { monthNum: null, monthName: '—' };
};

const formatShortMonthYear = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
};

const getActivityTimestamp = (d) => d.completed_at || d.last_called_at || d.sent_at || null;

const getIstDateKey = (raw) => {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
};

const formatIstDateTime = (raw) => {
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

function formatDateTime(raw) {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleString();
}

function toCsv(rows) {
  const headers = [
    'Devotee ID',
    'Name',
    'Source',
    'Phone',
    'City',
    'Address',
    'Caller',
    'Last Outcome',
    'Calls',
    'Last Called',
  ];
  const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(escape).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.devotee_id,
        r.full_name,
        r.source_module || 'Manual',
        r.contact_no || r.whatsapp_no || '',
        r.town_city || '',
        r.full_address || '',
        r.assigned_to_name || 'Unassigned',
        r.last_outcome || 'Not Called',
        r.call_count || 0,
        r.last_called_at ? new Date(r.last_called_at).toISOString().slice(0, 10) : '',
      ]
        .map(escape)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}

export default function CallingDevotee({ user, t }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { openImage } = useImagePreview();
  const isAdmin = user?.role === 'admin';

  const [devotees, setDevotees] = useState([]);
  const [users, setUsers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [celebrationFilter, setCelebrationFilter] = useState('birthday');
  const [cityFilter, setCityFilter] = useState('durgapur');
  const didAutoPickCityRef = useRef(false);
  const [monthFilter, setMonthFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [completionFilter, setCompletionFilter] = useState('pending');
  const [callerFilter, setCallerFilter] = useState('all');
  const [visibleCount, setVisibleCount] = useState(60);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [deleting, setDeleting] = useState(false);
  const [bulkCompleting, setBulkCompleting] = useState(false);

  const [logModal, setLogModal] = useState(null);
  const [logForm, setLogForm] = useState({
    outcome: 'Call Completed',
    remarks: '',
    follow_up_date: '',
    town_city: '',
    full_address: '',
    pin_code: '',
    address_confirmed: false,
  });
  const [logging, setLogging] = useState(false);

  const [assignModal, setAssignModal] = useState(false);
  const [assignForm, setAssignForm] = useState({ assignment_ids: [], caller_id: '', follow_up_date: '', notes: '' });
  const [assigning, setAssigning] = useState(false);

  const [historyModal, setHistoryModal] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [editModal, setEditModal] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const [parcelModalDevotees, setParcelModalDevotees] = useState(null);
  const [dupModalOpen, setDupModalOpen] = useState(false);
  const [cleaningDups, setCleaningDups] = useState(false);
  const [openMenuId, setOpenMenuId] = useState(null);
  const menuRef = useRef(null);

  const canCreateParcel =
    isAdmin ||
    hasPermission(user, 'devotee_calling') ||
    hasPermission(user, 'parcels') ||
    hasPermission(user, 'parcels_manage');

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
      const [devRes, summaryRes, usersRes] = await Promise.allSettled([
        apiRequest('/api/calling/devotee/list', { cache: false }),
        apiRequest('/api/calling/devotee/summary', { cache: false }),
        isAdmin ? apiRequest('/api/users', { cache: true }) : Promise.resolve({ users: [] }),
      ]);
      setDevotees(devRes.status === 'fulfilled' ? devRes.value.devotees || [] : []);
      setSummary(summaryRes.status === 'fulfilled' ? summaryRes.value.summary : null);
      setUsers(usersRes.status === 'fulfilled' ? usersRes.value.users || [] : []);
    } catch (err) {
      setError(err.message || 'Failed to load calling data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const sources = useMemo(() => {
    const s = new Set();
    devotees.forEach((d) => {
      if (d.source_module) s.add(d.source_module);
    });
    return Array.from(s).sort();
  }, [devotees]);

  const birthdayDevotees = useMemo(
    () =>
      devotees.filter(
        (d) =>
          d.source_module === 'Birthday Management' ||
          (d.source_module !== 'Anniversary Management' && Boolean(d.dob))
      ),
    [devotees]
  );

  const anniversaryDevotees = useMemo(
    () =>
      devotees.filter(
        (d) =>
          d.source_module === 'Anniversary Management' ||
          (d.source_module !== 'Birthday Management' && Boolean(d.anniversary_date))
      ),
    [devotees]
  );

  const activeCelebrationList = useMemo(
    () => (celebrationFilter === 'anniversary' ? anniversaryDevotees : birthdayDevotees),
    [birthdayDevotees, anniversaryDevotees, celebrationFilter]
  );

  const totalCallsCount = activeCelebrationList.length;
  const totalCompletedCount = useMemo(
    () => activeCelebrationList.filter((d) => Boolean(d.is_completed)).length,
    [activeCelebrationList]
  );
  const totalPendingCount = useMemo(
    () => activeCelebrationList.filter((d) => !d.is_completed).length,
    [activeCelebrationList]
  );

  const birthdayTotalCount = birthdayDevotees.length;
  const birthdayCompletedCount = useMemo(
    () => birthdayDevotees.filter((d) => Boolean(d.is_completed)).length,
    [birthdayDevotees]
  );
  const birthdayPendingCount = useMemo(
    () => birthdayDevotees.filter((d) => !d.is_completed).length,
    [birthdayDevotees]
  );

  const anniversaryTotalCount = anniversaryDevotees.length;
  const anniversaryCompletedCount = useMemo(
    () => anniversaryDevotees.filter((d) => Boolean(d.is_completed)).length,
    [anniversaryDevotees]
  );
  const anniversaryPendingCount = useMemo(
    () => anniversaryDevotees.filter((d) => !d.is_completed).length,
    [anniversaryDevotees]
  );

  const durgapurTotalCount = useMemo(
    () => activeCelebrationList.filter(isDurgapurDevotee).length,
    [activeCelebrationList]
  );
  const durgapurCompletedCount = useMemo(
    () => activeCelebrationList.filter((d) => isDurgapurDevotee(d) && Boolean(d.is_completed)).length,
    [activeCelebrationList]
  );
  const durgapurPendingCount = useMemo(
    () => activeCelebrationList.filter((d) => isDurgapurDevotee(d) && !d.is_completed).length,
    [activeCelebrationList]
  );

  const courierTotalCount = useMemo(
    () => activeCelebrationList.filter((d) => !isDurgapurDevotee(d)).length,
    [activeCelebrationList]
  );
  const courierCompletedCount = useMemo(
    () => activeCelebrationList.filter((d) => !isDurgapurDevotee(d) && Boolean(d.is_completed)).length,
    [activeCelebrationList]
  );
  const courierPendingCount = useMemo(
    () => activeCelebrationList.filter((d) => !isDurgapurDevotee(d) && !d.is_completed).length,
    [activeCelebrationList]
  );

  const durgapurStatusCount =
    completionFilter === 'completed'
      ? durgapurCompletedCount
      : completionFilter === 'pending'
      ? durgapurPendingCount
      : durgapurTotalCount;

  const courierStatusCount =
    completionFilter === 'completed'
      ? courierCompletedCount
      : completionFilter === 'pending'
      ? courierPendingCount
      : courierTotalCount;

  const durgapurBirthdayPendingCount = useMemo(
    () => birthdayDevotees.filter((d) => isDurgapurDevotee(d) && !d.is_completed).length,
    [birthdayDevotees]
  );
  const durgapurAnniversaryPendingCount = useMemo(
    () => anniversaryDevotees.filter((d) => isDurgapurDevotee(d) && !d.is_completed).length,
    [anniversaryDevotees]
  );
  const courierBirthdayPendingCount = useMemo(
    () => birthdayDevotees.filter((d) => !isDurgapurDevotee(d) && !d.is_completed).length,
    [birthdayDevotees]
  );
  const courierAnniversaryPendingCount = useMemo(
    () => anniversaryDevotees.filter((d) => !isDurgapurDevotee(d) && !d.is_completed).length,
    [anniversaryDevotees]
  );

  const statusDivisionLabel =
    completionFilter === 'completed'
      ? 'Completed'
      : completionFilter === 'pending'
      ? 'Pending'
      : 'Total';

  useEffect(() => {
    if (didAutoPickCityRef.current || activeCelebrationList.length === 0) return;
    didAutoPickCityRef.current = true;
    if (durgapurTotalCount === 0 && courierTotalCount > 0) {
      setCityFilter('courier');
    }
  }, [activeCelebrationList.length, durgapurTotalCount, courierTotalCount]);

  const duplicateGroups = useMemo(() => {
    const baseList = celebrationFilter === 'anniversary' ? anniversaryDevotees : birthdayDevotees;
    const map = new Map();
    for (const d of baseList) {
      const digits = String(d.contact_no || d.whatsapp_no || '').replace(/\D/g, '');
      const phoneKey = digits.length >= 10 ? digits.slice(-10) : '';
      const nameKey = String(d.full_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const key = phoneKey ? `p:${phoneKey}` : d.devotee_id ? `id:${d.devotee_id}` : nameKey ? `n:${nameKey}` : '';
      if (!key) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(d);
    }
    return Array.from(map.entries())
      .filter(([, items]) => items.length > 1)
      .map(([key, items]) => ({ key, items }));
  }, [birthdayDevotees, anniversaryDevotees, celebrationFilter]);

  const totalDuplicateExtras = useMemo(
    () => duplicateGroups.reduce((sum, g) => sum + (g.items.length - 1), 0),
    [duplicateGroups]
  );

  const handleCleanDuplicates = async (assignmentIds) => {
    if (!assignmentIds.length) return;
    setCleaningDups(true);
    try {
      const res = await apiRequest('/api/calling/devotee/assignments/delete', {
        method: 'POST',
        body: JSON.stringify({ assignment_ids: assignmentIds }),
      });
      toast.success(`Removed ${res.removed || assignmentIds.length} duplicate entry(ies).`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to remove duplicates');
    } finally {
      setCleaningDups(false);
    }
  };

  useEffect(() => {
    if (birthdayDevotees.length === 0 && anniversaryDevotees.length > 0 && celebrationFilter === 'birthday') {
      setCelebrationFilter('anniversary');
    }
  }, [birthdayDevotees.length, anniversaryDevotees.length]);

  const filtered = useMemo(() => {
    const q = (appliedSearch || search).trim().toLowerCase();
    const baseList = celebrationFilter === 'anniversary' ? anniversaryDevotees : birthdayDevotees;
    return baseList.filter((d) => {
      if (sourceFilter !== 'all' && d.source_module !== sourceFilter) return false;
      if (cityFilter === 'durgapur' && !isDurgapurDevotee(d)) return false;
      if (cityFilter === 'courier' && isDurgapurDevotee(d)) return false;
      const { monthNum, monthName } = getDevoteeCallingMonth(d, celebrationFilter);
      const actRaw = getActivityTimestamp(d);
      const actMonthNum = parseMonthNum(actRaw);
      const actDateKey = getIstDateKey(actRaw);
      if (monthFilter !== 'all') {
        const wanted = String(monthFilter);
        if (String(monthNum) !== wanted && String(actMonthNum) !== wanted) return false;
      }
      if (dateFilter) {
        const matchesDate =
          getIstDateKey(d.completed_at) === dateFilter ||
          getIstDateKey(d.last_called_at) === dateFilter ||
          getIstDateKey(d.sent_at) === dateFilter;
        if (!matchesDate) return false;
      }
      if (completionFilter === 'pending' && d.is_completed) return false;
      if (completionFilter === 'completed' && !d.is_completed) return false;
      if (callerFilter !== 'all') {
        if (callerFilter === 'unassigned') {
          if (d.assigned_to) return false;
        } else if (String(d.assigned_to) !== String(callerFilter)) {
          return false;
        }
      }
      if (!q) return true;
      const sevaMonth = formatShortMonthYear(d.last_seva_date);
      const formattedActTime = formatIstDateTime(actRaw);
      const haystack = [
        d.devotee_id,
        d.full_name,
        d.initiated_name,
        d.contact_no,
        d.whatsapp_no,
        d.town_city,
        d.full_address,
        d.source_module,
        d.calling_type,
        d.assigned_to_name,
        d.completed_by_name,
        d.last_outcome,
        monthName,
        d.last_seva_category,
        d.last_seva_occasion,
        sevaMonth,
        actDateKey,
        formattedActTime,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [birthdayDevotees, anniversaryDevotees, search, appliedSearch, sourceFilter, celebrationFilter, cityFilter, monthFilter, dateFilter, completionFilter, callerFilter]);

  const selectedParcelDevotees = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const d of filtered) {
      if (!selectedIds.has(d.assignment_id)) continue;
      if (!d.id || seen.has(d.id)) continue;
      seen.add(d.id);
      list.push(d);
    }
    return list;
  }, [filtered, selectedIds]);

  const openLog = (d) => {
    setLogModal(d);
    setLogForm({
      outcome: 'Call Completed',
      remarks: '',
      follow_up_date: '',
      town_city: d.town_city || '',
      full_address: d.full_address || '',
      pin_code: d.pin_code || '',
      address_confirmed: false,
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
      const body = {
        devotee_id: logModal.id,
        assignment_id: logModal.assignment_id,
        outcome: logForm.outcome,
        remarks: logForm.remarks,
        follow_up_date: logForm.follow_up_date || null,
      };
      if (addressChanged || logForm.address_confirmed) {
        body.address = {
          town_city: logForm.town_city,
          full_address: logForm.full_address,
          pin_code: logForm.pin_code,
        };
        body.address_confirmed = true;
      }
      const res = await apiRequest('/api/calling/devotee/call-log', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      toast.success(
        res?.address_updated
          ? `Call logged & address corrected for ${logModal.full_name}`
          : `Call logged for ${logModal.full_name}`
      );
      setLogModal(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to log call');
    } finally {
      setLogging(false);
    }
  };

  const handleMarkCompleted = async (d) => {
    try {
      await apiRequest(`/api/calling/devotee/complete/${d.assignment_id}`, {
        method: 'POST',
      });
      toast.success(`Marked ${d.full_name} as Completed`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to mark as completed');
    }
  };

  const handleReopen = async (d) => {
    try {
      await apiRequest(`/api/calling/devotee/reopen/${d.assignment_id}`, {
        method: 'POST',
        body: JSON.stringify({ status: 'Not Called' }),
      });
      toast.success(`Reopened ${d.full_name} as Pending`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to reopen entry');
    }
  };

  const handleQuickOutcome = async (d, outcome) => {
    try {
      await apiRequest('/api/calling/devotee/call-log', {
        method: 'POST',
        body: JSON.stringify({
          devotee_id: d.id,
          assignment_id: d.assignment_id,
          outcome,
        }),
      });
      toast.success(`${d.full_name}: ${outcome}`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to update outcome');
    }
  };

  const handleDeleteRow = async (d) => {
    const ok = await confirm({
      title: 'Delete from Calling Queue?',
      message: `Remove "${d.full_name}" from the calling queue? Historical call logs will be preserved.`,
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiRequest('/api/calling/devotee/assignments/delete', {
        method: 'POST',
        body: JSON.stringify({ assignment_ids: [d.assignment_id] }),
      });
      toast.success(`Removed ${d.full_name} from queue.`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to remove record');
    }
  };

  const openHistory = async (d) => {
    setHistoryModal(d);
    setHistory([]);
    setHistoryLoading(true);
    try {
      const res = await apiRequest(`/api/calling/devotee/history/${d.id}`, { cache: false });
      setHistory(res.history || []);
    } catch (err) {
      toast.error(err.message || 'Failed to load history');
    } finally {
      setHistoryLoading(false);
    }
  };

  const openAssignModal = () => {
    const preselected = selectedIds.size > 0 ? Array.from(selectedIds) : [];
    setAssignForm({ assignment_ids: preselected, caller_id: '', follow_up_date: '', notes: '' });
    setAssignModal(true);
  };

  const submitAssign = async (e) => {
    e.preventDefault();
    if (assignForm.assignment_ids.length === 0 || !assignForm.caller_id) {
      toast.error('Select at least one calling record and a caller');
      return;
    }
    setAssigning(true);
    try {
      await apiRequest('/api/calling/devotee/assignments', {
        method: 'POST',
        body: JSON.stringify({
          assignment_ids: assignForm.assignment_ids,
          assigned_to: Number(assignForm.caller_id),
          follow_up_date: assignForm.follow_up_date || null,
          notes: assignForm.notes || null,
        }),
      });
      toast.success('Caller assigned');
      setAssignModal(false);
      setSelectedIds(new Set());
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to assign caller');
    } finally {
      setAssigning(false);
    }
  };

  const exportCsv = () => {
    const blob = new Blob([toCsv(filtered)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ISKCON_Devotee_Calling_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleSelectRow = (assignmentId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(assignmentId)) next.delete(assignmentId);
      else next.add(assignmentId);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filtered.length && filtered.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((d) => d.assignment_id)));
    }
  };

  const handleBulkComplete = async () => {
    if (selectedIds.size === 0) return;
    const ok = await confirm({
      title: 'Mark Selected as Completed?',
      message: `Mark ${selectedIds.size} selected devotee calling entry(ies) as Completed?`,
      confirmText: 'Mark Completed',
    });
    if (!ok) return;
    setBulkCompleting(true);
    try {
      const res = await apiRequest('/api/calling/devotee/complete-bulk', {
        method: 'POST',
        body: JSON.stringify({ assignment_ids: Array.from(selectedIds) }),
      });
      toast.success(`Marked ${res.completed || 0} entry(ies) as Completed.`);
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
      message: `Remove ${selectedIds.size} selected devotee(s) from the calling queue? Historical call logs will be preserved.`,
      confirmText: 'Remove',
      variant: 'danger',
    });
    if (!ok) return;
    setDeleting(true);
    try {
      const res = await apiRequest('/api/calling/devotee/assignments/delete', {
        method: 'POST',
        body: JSON.stringify({ assignment_ids: Array.from(selectedIds) }),
      });
      toast.success(`Removed ${res.removed || 0} record(s) from queue.`);
      setSelectedIds(new Set());
      await load();
    } catch (err) {
      toast.error(err.message || 'Failed to remove records');
    } finally {
      setDeleting(false);
    }
  };

  const exportPdf = async () => {
    try {
      const dataMonthName =
        monthFilter !== 'all'
          ? MONTH_NAMES[Number(monthFilter) - 1]
          : (() => {
              const months = new Set(
                filtered.map((d) => getDevoteeCallingMonth(d, celebrationFilter).monthName).filter((m) => m && m !== '—')
              );
              return months.size === 1 ? Array.from(months)[0] : 'All Months';
            })();
      const completedDates = filtered
        .map((d) => d.completed_at || d.last_called_at)
        .filter(Boolean)
        .map((raw) => new Date(raw))
        .filter((dt) => !Number.isNaN(dt.getTime()))
        .sort((a, b) => b.getTime() - a.getTime());
      const callingMonthOrDate = dateFilter
        ? `CALLING DATE: ${new Date(dateFilter).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase()}`
        : completedDates.length > 0
        ? `CALLING MONTH: ${completedDates[0].toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase()}`
        : `CALLING MONTH: ${new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase()}`;
      const celebrationLabel = celebrationFilter === 'anniversary' ? 'Anniversary' : 'Birthday';

      await exportStandardReportPdf({
        reportTitle: `Devotee Calling Seva Report (${celebrationLabel})`,
        subtitle: `${dataMonthName} Devotee Data · ${filtered.length} devotee(s)`,
        leftMeta: `DEVOTEE DATA: ${dataMonthName.toUpperCase()} (${celebrationLabel.toUpperCase()})`,
        rightMeta: callingMonthOrDate,
        head: ['S.NO.', 'NAME', 'PHONE', 'CITY / ADDRESS', 'STATUS', 'CALLS'],
        body: filtered.map((d, idx) => [
          String(idx + 1),
          d.full_name || '',
          d.contact_no || d.whatsapp_no || '',
          [d.town_city, d.full_address].filter(Boolean).join(', ') || '—',
          d.is_completed ? 'Complete' : 'Incomplete',
          String(d.call_count || 0),
        ]),
        filename: `ISKCON_Devotee_Calling_Seva_${dataMonthName.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.pdf`,
        accent: 'brown',
        orientation: 'portrait',
        footerLabel: 'ISKCON Radhapur Devotee Care · Devotee Calling Seva Report',
      });
      toast.success('PDF exported');
    } catch (err) {
      toast.error(err.message || 'Failed to export PDF');
    }
  };

  const handleEditSave = async (form, id) => {
    if (!id) return;
    if (user?.role === 'admin') {
      await apiRequest(`/api/devotees/${id}`, {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      toast.success('Devotee details updated');
    } else {
      await apiRequest(`/api/calling/devotee/${id}/address`, {
        method: 'PUT',
        body: JSON.stringify({
          town_city: form.town_city,
          area: form.area,
          sub_area: form.sub_area,
          pin_code: form.pin_code,
          full_address: form.full_address,
          is_verified: form.is_verified,
        }),
      });
      toast.success('Address updated & marked Verified');
    }
    await load();
  };

  if (loading) {
    return <div className="py-16 text-center text-sm text-slate-500">Loading devotee calling data...</div>;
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
          <p className="text-xs font-bold uppercase tracking-wide text-indigo-700">Total Number of Calls</p>
          <p className="mt-1 text-3xl font-extrabold text-indigo-800">
            {totalCallsCount}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-indigo-700/90">
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100/80 px-2 py-0.5">
              <Cake className="h-3 w-3" /> Birthday: {birthdayTotalCount}
            </span>
            {anniversaryTotalCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-100/80 px-2 py-0.5 text-rose-700">
                <Heart className="h-3 w-3" /> Anniversary: {anniversaryTotalCount}
              </span>
            )}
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
          <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">Completed (Click to View)</p>
          <p className="mt-1 text-3xl font-extrabold text-emerald-700">{totalCompletedCount}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-emerald-700/90">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100/80 px-2 py-0.5">
              <Cake className="h-3 w-3" /> Birthday: {birthdayCompletedCount}
            </span>
            {anniversaryTotalCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-100/80 px-2 py-0.5 text-rose-700">
                <Heart className="h-3 w-3" /> Anniversary: {anniversaryCompletedCount}
              </span>
            )}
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
          <p className="text-xs font-bold uppercase tracking-wide text-rose-700">Total Pending</p>
          <p className="mt-1 text-3xl font-extrabold text-rose-700">{totalPendingCount}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-rose-700/90">
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100/80 px-2 py-0.5">
              <Cake className="h-3 w-3" /> Birthday Pending: {birthdayPendingCount}
            </span>
            {anniversaryTotalCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100/80 px-2 py-0.5 text-amber-800">
                <Heart className="h-3 w-3" /> Anniversary: {anniversaryPendingCount}
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Celebration Tabs (Tablet Switcher): Birthday | Anniversary */}
      <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-2 shadow-xs">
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

      {/* City Division Cards: Durgapur | Courier with Birthday Pending & Anniversary Pending sub-tabs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div
          className={`rounded-2xl border p-4 transition ${
            cityFilter === 'durgapur'
              ? 'border-emerald-600 bg-gradient-to-br from-emerald-600 to-teal-600 text-white shadow-md ring-2 ring-emerald-600/30'
              : 'border-slate-200 border-l-4 border-l-emerald-500 bg-white text-slate-800'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setCityFilter('durgapur');
              setSelectedIds(new Set());
              setVisibleCount(60);
            }}
            className="flex w-full items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-3">
              <span
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  cityFilter === 'durgapur'
                    ? 'bg-white/20 text-white'
                    : 'bg-emerald-50 text-emerald-600'
                }`}
              >
                <Home className="h-5 w-5" />
              </span>
              <div>
                <div className="text-sm font-extrabold tracking-tight">Durgapur</div>
                <div
                  className={`text-[11px] font-medium ${
                    cityFilter === 'durgapur' ? 'text-emerald-100' : 'text-slate-500'
                  }`}
                >
                  {statusDivisionLabel} in Durgapur ({celebrationFilter === 'anniversary' ? 'Anniversary' : 'Birthday'})
                </div>
              </div>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-sm font-extrabold ${
                cityFilter === 'durgapur'
                  ? 'bg-white/20 text-white'
                  : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              {durgapurStatusCount}
            </span>
          </button>

          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-current/15 pt-3">
            <button
              type="button"
              onClick={() => {
                setCityFilter('durgapur');
                setCelebrationFilter('birthday');
                setCompletionFilter('pending');
                setSelectedIds(new Set());
                setVisibleCount(60);
              }}
              className={`flex items-center justify-between gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                cityFilter === 'durgapur' &&
                celebrationFilter === 'birthday' &&
                completionFilter === 'pending'
                  ? 'bg-white text-emerald-900 shadow-xs ring-2 ring-amber-300'
                  : cityFilter === 'durgapur'
                  ? 'bg-white/15 text-white hover:bg-white/25'
                  : 'bg-amber-50 text-amber-900 hover:bg-amber-100'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <Cake className="h-3.5 w-3.5 shrink-0" />
                Birthday Pending
              </span>
              <span className="rounded-full bg-black/10 px-2 py-0.5 font-extrabold">
                {durgapurBirthdayPendingCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setCityFilter('durgapur');
                setCelebrationFilter('anniversary');
                setCompletionFilter('pending');
                setSelectedIds(new Set());
                setVisibleCount(60);
              }}
              className={`flex items-center justify-between gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                cityFilter === 'durgapur' &&
                celebrationFilter === 'anniversary' &&
                completionFilter === 'pending'
                  ? 'bg-white text-emerald-900 shadow-xs ring-2 ring-rose-300'
                  : cityFilter === 'durgapur'
                  ? 'bg-white/15 text-white hover:bg-white/25'
                  : 'bg-rose-50 text-rose-900 hover:bg-rose-100'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <Heart className="h-3.5 w-3.5 shrink-0" />
                Anniversary Pending
              </span>
              <span className="rounded-full bg-black/10 px-2 py-0.5 font-extrabold">
                {durgapurAnniversaryPendingCount}
              </span>
            </button>
          </div>
        </div>

        <div
          className={`rounded-2xl border p-4 transition ${
            cityFilter === 'courier'
              ? 'border-sky-600 bg-gradient-to-br from-sky-600 to-blue-600 text-white shadow-md ring-2 ring-sky-600/30'
              : 'border-slate-200 border-l-4 border-l-sky-500 bg-white text-slate-800'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setCityFilter('courier');
              setSelectedIds(new Set());
              setVisibleCount(60);
            }}
            className="flex w-full items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-3">
              <span
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  cityFilter === 'courier'
                    ? 'bg-white/20 text-white'
                    : 'bg-sky-50 text-sky-600'
                }`}
              >
                <Truck className="h-5 w-5" />
              </span>
              <div>
                <div className="text-sm font-extrabold tracking-tight">Courier</div>
                <div
                  className={`text-[11px] font-medium ${
                    cityFilter === 'courier' ? 'text-sky-100' : 'text-slate-500'
                  }`}
                >
                  {statusDivisionLabel} in Courier ({celebrationFilter === 'anniversary' ? 'Anniversary' : 'Birthday'})
                </div>
              </div>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-sm font-extrabold ${
                cityFilter === 'courier'
                  ? 'bg-white/20 text-white'
                  : 'bg-sky-50 text-sky-700'
              }`}
            >
              {courierStatusCount}
            </span>
          </button>

          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-current/15 pt-3">
            <button
              type="button"
              onClick={() => {
                setCityFilter('courier');
                setCelebrationFilter('birthday');
                setCompletionFilter('pending');
                setSelectedIds(new Set());
                setVisibleCount(60);
              }}
              className={`flex items-center justify-between gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                cityFilter === 'courier' &&
                celebrationFilter === 'birthday' &&
                completionFilter === 'pending'
                  ? 'bg-white text-sky-900 shadow-xs ring-2 ring-amber-300'
                  : cityFilter === 'courier'
                  ? 'bg-white/15 text-white hover:bg-white/25'
                  : 'bg-amber-50 text-amber-900 hover:bg-amber-100'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <Cake className="h-3.5 w-3.5 shrink-0" />
                Birthday Pending
              </span>
              <span className="rounded-full bg-black/10 px-2 py-0.5 font-extrabold">
                {courierBirthdayPendingCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setCityFilter('courier');
                setCelebrationFilter('anniversary');
                setCompletionFilter('pending');
                setSelectedIds(new Set());
                setVisibleCount(60);
              }}
              className={`flex items-center justify-between gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                cityFilter === 'courier' &&
                celebrationFilter === 'anniversary' &&
                completionFilter === 'pending'
                  ? 'bg-white text-sky-900 shadow-xs ring-2 ring-rose-300'
                  : cityFilter === 'courier'
                  ? 'bg-white/15 text-white hover:bg-white/25'
                  : 'bg-rose-50 text-rose-900 hover:bg-rose-100'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <Heart className="h-3.5 w-3.5 shrink-0" />
                Anniversary Pending
              </span>
              <span className="rounded-full bg-black/10 px-2 py-0.5 font-extrabold">
                {courierAnniversaryPendingCount}
              </span>
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-start gap-2.5 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedSearch(search);
            setVisibleCount(60);
          }}
          className="flex min-w-[260px] flex-1 items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setAppliedSearch(e.target.value);
                setVisibleCount(60);
              }}
              placeholder="Search by name, initiated name, ID, phone, city..."
              className="w-full rounded-xl border border-slate-200 py-2 pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </form>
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
          {MONTH_NAMES.map((m, idx) => (
            <option key={m} value={idx + 1}>{m}</option>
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
          title="Filter by Durgapur or Courier"
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="durgapur">Durgapur</option>
          <option value="courier">Courier</option>
        </select>
        <select
          value={completionFilter}
          onChange={(e) => {
            setCompletionFilter(e.target.value);
            setSelectedIds(new Set());
            setVisibleCount(60);
          }}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="pending">Incomplete</option>
          <option value="completed">Completed</option>
          <option value="all">All Status</option>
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
        {canCreateParcel && selectedIds.size > 0 && (
          <button
            type="button"
            onClick={() => setParcelModalDevotees(selectedParcelDevotees)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Package className="h-3.5 w-3.5" />
            Create Parcels ({selectedParcelDevotees.length})
          </button>
        )}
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
            <table className="w-full min-w-[880px] text-left text-sm">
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
                  {celebrationFilter !== 'anniversary' && <th className="px-3 py-3">Date of Birth</th>}
                  {celebrationFilter !== 'birthday' && <th className="px-3 py-3">Anniversary</th>}
                  <th className="px-3 py-3">Month & Seva</th>
                  <th className="px-3 py-3">Phone</th>
                  <th className="px-3 py-3">City / Address</th>
                  <th className="whitespace-nowrap px-3 py-3">Pin Code</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Date & Time</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.slice(0, visibleCount).map((d, idx) => (
                  <tr key={d.assignment_id} className="hover:bg-slate-50/80">
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(d.assignment_id)}
                        onChange={() => toggleSelectRow(d.assignment_id)}
                        className="h-3.5 w-3.5 rounded border-slate-300"
                      />
                    </td>
                    <td className="px-2 py-3 font-mono text-xs font-semibold text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2.5">
                        {d.photo_url ? (
                          <img
                            src={d.photo_url}
                            alt={d.full_name}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onClick={() =>
                              openImage(d.photo_url, d.full_name, d.devotee_id)
                            }
                            title="Click to enlarge photo"
                            className="h-9 w-9 shrink-0 cursor-zoom-in rounded-full object-cover ring-1 ring-slate-200 transition hover:ring-2 hover:ring-indigo-400"
                          />
                        ) : (
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                            {(d.full_name || 'D').slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-900">{d.full_name}</span>
                            <VerifiedBadge
                              verified={d.is_verified}
                              verifiedAt={d.verified_at}
                              showUnverified={false}
                            />
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                            {d.initiated_name && (
                              <span className="font-medium text-indigo-600">{d.initiated_name}</span>
                            )}
                            {d.devotee_id && (
                              <span className="font-mono text-[10px] text-slate-500">
                                {d.initiated_name ? `• ${d.devotee_id}` : d.devotee_id}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    {celebrationFilter !== 'anniversary' && (
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-700">
                        {d.dob || '—'}
                      </td>
                    )}
                    {celebrationFilter !== 'birthday' && (
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-700">
                        {d.anniversary_date || '—'}
                      </td>
                    )}
                    <td className="px-3 py-3 text-xs">
                      <span className="inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        {getDevoteeCallingMonth(d, celebrationFilter).monthName}
                      </span>
                      <span className="mt-0.5 block text-[11px] font-medium text-slate-600">
                        {d.last_seva_category || d.calling_type || d.source_module || 'Calling'}
                        {d.last_seva_date ? ` · ${formatShortMonthYear(d.last_seva_date)}` : ''}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      {d.contact_no || d.whatsapp_no ? (
                        <a
                          href={`tel:${d.contact_no || d.whatsapp_no}`}
                          className="inline-flex items-center gap-1 text-indigo-700 hover:underline"
                        >
                          <Phone className="h-3.5 w-3.5" />
                          {d.contact_no || d.whatsapp_no}
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="max-w-[190px] px-3 py-3 text-xs text-slate-600" title={d.full_address || ''}>
                      <span className="block font-medium text-slate-800">{d.town_city || '—'}</span>
                      <span className="line-clamp-2 break-words text-[11px] leading-snug text-slate-400">
                        {d.full_address || ''}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-slate-700">
                      {d.pin_code || extractPinCode(d.full_address || d.address) || '—'}
                    </td>
                    <td className="px-3 py-3">
                      <select
                        value={d.is_completed ? 'complete' : 'incomplete'}
                        onChange={(e) => {
                          if (e.target.value === 'complete' && !d.is_completed) {
                            handleMarkCompleted(d);
                          } else if (e.target.value === 'incomplete' && d.is_completed) {
                            handleReopen(d);
                          }
                        }}
                        className={`w-fit rounded-lg border px-2.5 py-1 text-[11px] font-bold focus:outline-none ${
                          d.is_completed
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-rose-200 bg-rose-50 text-rose-700'
                        }`}
                      >
                        <option value="incomplete">Incomplete</option>
                        <option value="complete">Complete</option>
                      </select>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[11px] text-slate-600">
                      <span className="block font-medium text-slate-800">
                        {formatIstDateTime(getActivityTimestamp(d))}
                      </span>
                      {d.completed_by_name && (
                        <span className="block text-[10px] text-emerald-700">
                          By {d.completed_by_name}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div
                        className="relative inline-block text-left"
                        ref={openMenuId === d.assignment_id ? menuRef : null}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setOpenMenuId((prev) =>
                              prev === d.assignment_id ? null : d.assignment_id
                            )
                          }
                          title="Actions"
                          className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                        {openMenuId === d.assignment_id && (
                          <div className="absolute right-0 z-50 mt-1 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                openLog(d);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-sky-700 hover:bg-sky-50"
                            >
                              <PhoneCall className="h-3.5 w-3.5" /> Log Call / Address
                            </button>
                            {canCreateParcel && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setParcelModalDevotees([d]);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                              >
                                <Package className="h-3.5 w-3.5" /> Create Parcel
                              </button>
                            )}
                            {!d.is_completed ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleMarkCompleted(d);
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
                                  handleReopen(d);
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
                                setEditModal(d);
                                setEditOpen(true);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Pencil className="h-3.5 w-3.5" />{' '}
                              {user?.role === 'admin' ? 'Edit' : 'Edit Address'}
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

      {/* Log Call Modal */}
      {logModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Log Call — {logModal.full_name}</h3>
                <p className="text-[11px] font-semibold text-sky-700">Address Correction Seva</p>
              </div>
              <button onClick={() => setLogModal(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={submitLog} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Outcome</label>
                <select
                  value={logForm.outcome}
                  onChange={(e) => setLogForm({ ...logForm, outcome: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  {OUTCOMES.map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>

              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3">
                <p className="text-xs font-bold text-sky-900">Address Correction</p>
                <p className="mt-0.5 text-[11px] text-sky-800/80">
                  Verify with the devotee and correct the address if needed. Changes are
                  saved to the devotee profile and their live parcels.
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
                <label className="mt-2 flex items-center gap-2 text-xs font-semibold text-sky-900">
                  <input
                    type="checkbox"
                    checked={logForm.address_confirmed}
                    onChange={(e) => setLogForm({ ...logForm, address_confirmed: e.target.checked })}
                    className="h-4 w-4 rounded border-sky-300"
                  />
                  Address verified over the call
                </label>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Follow-up Date</label>
                <input
                  type="date"
                  value={logForm.follow_up_date}
                  onChange={(e) => setLogForm({ ...logForm, follow_up_date: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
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
                <button type="button" onClick={() => setLogModal(null)} className="min-h-[44px] rounded-xl border border-slate-200 px-4 py-2 text-sm">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={logging}
                  className="min-h-[44px] rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {logging ? 'Saving...' : 'Save Call'}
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
              <h3 className="text-lg font-bold text-slate-900">Call History — {historyModal.full_name}</h3>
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
                      <span className="text-sm font-semibold text-slate-900">{h.outcome}</span>
                      <span className="text-xs text-slate-500">{formatDateTime(h.called_at)}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">Caller: {h.caller_name || `#${h.caller_id}`}</p>
                    {h.remarks && <p className="mt-1 text-xs text-slate-600">Remarks: {h.remarks}</p>}
                    {h.follow_up_date && <p className="mt-1 text-xs text-amber-700">Follow-up: {h.follow_up_date}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Assign Caller Modal */}
      {assignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Assign Caller</h3>
              <button onClick={() => setAssignModal(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={submitAssign} className="space-y-4">
              <div>
                <p className="mb-1 text-xs font-semibold text-slate-700">
                  Calling Queue Entries ({assignForm.assignment_ids.length} selected)
                </p>
                <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 p-2">
                  {devotees.map((d) => (
                    <label key={d.assignment_id} className="flex items-center gap-2 px-1 py-1 text-xs">
                      <input
                        type="checkbox"
                        checked={assignForm.assignment_ids.includes(d.assignment_id)}
                        onChange={() => {
                          setAssignForm((prev) => {
                            const set = new Set(prev.assignment_ids);
                            if (set.has(d.assignment_id)) set.delete(d.assignment_id);
                            else set.add(d.assignment_id);
                            return { ...prev, assignment_ids: Array.from(set) };
                          });
                        }}
                      />
                      <span>{d.full_name} ({d.source_module || 'Manual'})</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Caller</label>
                <select
                  value={assignForm.caller_id}
                  onChange={(e) => setAssignForm({ ...assignForm, caller_id: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select caller...</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                  ))}
                </select>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Follow-up Date</label>
                  <input
                    type="date"
                    value={assignForm.follow_up_date}
                    onChange={(e) => setAssignForm({ ...assignForm, follow_up_date: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
                  <input
                    value={assignForm.notes}
                    onChange={(e) => setAssignForm({ ...assignForm, notes: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAssignModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={assigning}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {assigning ? 'Saving...' : 'Assign'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DevoteeModal
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        onSave={handleEditSave}
        devotee={editModal}
        readOnly={false}
        addressOnly={user?.role !== 'admin'}
        t={t}
      />

      <BulkParcelCreateModal
        open={Boolean(parcelModalDevotees?.length)}
        onClose={() => setParcelModalDevotees(null)}
        devotees={parcelModalDevotees || []}
        defaultOccasion={`${celebrationFilter === 'anniversary' ? 'Anniversary' : 'Birthday'} ${new Date().getFullYear()}`}
        sourceLabel={celebrationFilter === 'anniversary' ? 'Anniversary' : 'Birthday'}
        onCompleted={(res) => {
          const createdCount = res?.created?.length || 0;
          const skippedCount = res?.skipped?.length || 0;
          const failedCount = res?.failed?.length || 0;
          setSelectedIds(new Set());
          load();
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

      {dupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Duplicate Checker — {celebrationFilter === 'anniversary' ? 'Anniversary' : 'Birthday'} Calling Seva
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
                    .filter((x) => x.assignment_id !== keep.assignment_id)
                    .map((x) => x.assignment_id);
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
                            key={item.assignment_id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-slate-200/70"
                          >
                            <span>
                              <strong>{item.full_name}</strong> · {item.contact_no || item.whatsapp_no || 'No Phone'} ·{' '}
                              {celebrationFilter === 'anniversary' ? item.anniversary_date || '—' : item.dob || '—'}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                item.assignment_id === keep.assignment_id
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {item.assignment_id === keep.assignment_id ? 'Keep' : 'Duplicate'} ({item.is_completed ? 'Complete' : 'Incomplete'})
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
                        .filter((x) => x.assignment_id !== keep.assignment_id)
                        .map((x) => x.assignment_id);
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
