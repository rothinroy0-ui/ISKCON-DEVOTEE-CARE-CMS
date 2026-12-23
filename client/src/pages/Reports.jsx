import React, { useEffect, useMemo, useState } from 'react';
import {
  Cake,
  Heart,
  Package,
  PhoneCall,
  Users,
  IdCard,
  FileSpreadsheet,
  FileText,
  Search,
  Loader2,
  BarChart3,
  CheckCircle2,
  Clock,
  Camera,
  AlertCircle,
  Pencil,
  CheckSquare,
  Square,
  Layers,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useImagePreview } from '../components/ImagePreviewModal';
import VerifiedBadge from '../components/VerifiedBadge';
import IdCardIssueModal from '../components/IdCardIssueModal';
import BulkIdCardModal from '../components/BulkIdCardModal';
import { hasPermission } from '../utils/permissions';
import {
  exportCelebrationPdf,
  exportDevoteesPdf,
  exportParcelsPdf,
  exportStandardReportPdf,
} from '../utils/pdfExport';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const REPORT_TABS = [
  {
    key: 'birthday',
    label: 'Birthday Report',
    icon: Cake,
    activeCls: 'bg-gradient-to-r from-amber-500 to-orange-500 text-white ring-amber-500 shadow-md',
    idleCls: 'bg-amber-50/80 text-amber-800 ring-amber-200 hover:bg-amber-100',
  },
  {
    key: 'anniversary',
    label: 'Anniversary Report',
    icon: Heart,
    activeCls: 'bg-gradient-to-r from-rose-600 to-pink-600 text-white ring-rose-600 shadow-md',
    idleCls: 'bg-rose-50/80 text-rose-800 ring-rose-200 hover:bg-rose-100',
  },
  {
    key: 'parcel',
    label: 'Parcel Report',
    icon: Package,
    activeCls: 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white ring-emerald-600 shadow-md',
    idleCls: 'bg-emerald-50/80 text-emerald-800 ring-emerald-200 hover:bg-emerald-100',
  },
  {
    key: 'calling',
    label: 'Calling Report',
    icon: PhoneCall,
    activeCls: 'bg-gradient-to-r from-sky-600 to-blue-600 text-white ring-sky-600 shadow-md',
    idleCls: 'bg-sky-50/80 text-sky-800 ring-sky-200 hover:bg-sky-100',
  },
  {
    key: 'devotee',
    label: 'Devotee Report',
    icon: Users,
    activeCls: 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white ring-indigo-600 shadow-md',
    idleCls: 'bg-indigo-50/80 text-indigo-800 ring-indigo-200 hover:bg-indigo-100',
  },
  {
    key: 'id_card',
    label: 'ID Card Issue Report',
    icon: IdCard,
    activeCls: 'bg-gradient-to-r from-cyan-600 to-teal-600 text-white ring-cyan-600 shadow-md',
    idleCls: 'bg-cyan-50/80 text-cyan-800 ring-cyan-200 hover:bg-cyan-100',
  },
];

function extractMonth(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return Number(iso[2]);
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.getMonth() + 1;
  const idx = MONTHS.findIndex((m) => s.toLowerCase().includes(m.toLowerCase()));
  return idx >= 0 ? idx + 1 : null;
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

function hasDevoteePhoto(d) {
  return Boolean(d?.photo_url && String(d.photo_url).trim());
}

function getIdCardMissingFields(d) {
  const missing = [];
  if (!hasDevoteePhoto(d)) missing.push('Photo');
  if (!String(d?.blood_group || '').trim()) missing.push('Blood Group');
  if (!String(d?.dob_iso || d?.dob || '').trim()) missing.push('DOB');
  if (!String(d?.contact_no || d?.phone || '').trim()) missing.push('Phone');
  return missing;
}

function formatIssueDate(raw) {
  if (!raw) return '—';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return String(raw);
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function issueDateKey(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function Reports({ user }) {
  const toast = useToast();
  const { openImage } = useImagePreview();
  const [activeTab, setActiveTab] = useState('birthday');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [devotees, setDevotees] = useState([]);
  const [parcels, setParcels] = useState([]);
  const [devoteeCalls, setDevoteeCalls] = useState([]);
  const [parcelCalls, setParcelCalls] = useState([]);

  // Shared filters
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState('all');
  const [cityFilter, setCityFilter] = useState('all');
  const [parcelMode, setParcelMode] = useState('all');
  const [parcelStatus, setParcelStatus] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [callingType, setCallingType] = useState('devotee');
  const [callingProgress, setCallingProgress] = useState('all');
  const [verifiedFilter, setVerifiedFilter] = useState('all');

  // ID Card Issue Report filters & state
  const [idCardStatus, setIdCardStatus] = useState('all');
  const [idCardPhoto, setIdCardPhoto] = useState('all');
  const [idCardReadiness, setIdCardReadiness] = useState('all');
  const [selectedIdCardIds, setSelectedIdCardIds] = useState(() => new Set());
  const [idCardModal, setIdCardModal] = useState({ open: false, devotee: null, bulk: false });
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const canManageIdCard =
    hasPermission(user, 'reports') || hasPermission(user, 'devotees_edit');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.allSettled([
      apiRequest('/api/devotees', { cache: false }),
      apiRequest('/api/parcels', { cache: false }),
      apiRequest('/api/calling/devotee/list', { cache: false }),
      apiRequest('/api/calling/parcel/list', { cache: false }),
    ])
      .then(([dRes, pRes, cdRes, cpRes]) => {
        if (cancelled) return;
        if (dRes.status === 'fulfilled') setDevotees(dRes.value.devotees || []);
        if (pRes.status === 'fulfilled') setParcels(pRes.value.parcels || []);
        if (cdRes.status === 'fulfilled') setDevoteeCalls(cdRes.value.devotees || []);
        if (cpRes.status === 'fulfilled') setParcelCalls(cpRes.value.parcels || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const cities = useMemo(() => {
    const s = new Set();
    devotees.forEach((d) => {
      const c = String(d.town_city || d.city || '').trim();
      if (c) s.add(c);
    });
    parcels.forEach((p) => {
      const c = String(p.town_city || '').trim();
      if (c) s.add(c);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [devotees, parcels]);

  const idCardScopedRows = useMemo(() => {
    if (activeTab !== 'id_card') return [];
    const q = search.trim().toLowerCase();
    return devotees.filter((d) => {
      if (cityFilter !== 'all' && String(d.town_city || d.city || '').trim() !== cityFilter) {
        return false;
      }
      if (!q) return true;
      return [
        d.full_name,
        d.initiated_name,
        d.devotee_id,
        d.contact_no,
        d.blood_group,
        d.town_city,
        d.id_card_remarks,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [activeTab, devotees, search, cityFilter]);

  const idCardSummary = useMemo(() => {
    let issued = 0;
    let pending = 0;
    let photoAvailable = 0;
    let photoMissing = 0;
    let ready = 0;
    for (const d of idCardScopedRows) {
      if (d.id_card_issued) issued += 1;
      else pending += 1;
      if (hasDevoteePhoto(d)) photoAvailable += 1;
      else photoMissing += 1;
      if (getIdCardMissingFields(d).length === 0) ready += 1;
    }
    return {
      total: idCardScopedRows.length,
      issued,
      pending,
      photoAvailable,
      photoMissing,
      ready,
    };
  }, [idCardScopedRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();

    if (activeTab === 'id_card') {
      return idCardScopedRows.filter((d) => {
        if (idCardStatus === 'issued' && !d.id_card_issued) return false;
        if (idCardStatus === 'pending' && d.id_card_issued) return false;
        if (idCardPhoto === 'available' && !hasDevoteePhoto(d)) return false;
        if (idCardPhoto === 'missing' && hasDevoteePhoto(d)) return false;
        const missing = getIdCardMissingFields(d);
        if (idCardReadiness === 'ready' && missing.length > 0) return false;
        if (idCardReadiness === 'missing' && missing.length === 0) return false;
        if (dateFrom || dateTo) {
          if (!d.id_card_issued) return false;
          const key = issueDateKey(d.id_card_issued_at);
          if (!key) return false;
          if (dateFrom && key < dateFrom) return false;
          if (dateTo && key > dateTo) return false;
        }
        return true;
      });
    }

    if (activeTab === 'birthday') {
      return devotees.filter((d) => {
        if (!d.dob && !d.dob_iso) return false;
        if (monthFilter !== 'all') {
          const m = extractMonth(d.dob_iso || d.dob);
          if (m !== Number(monthFilter)) return false;
        }
        if (cityFilter !== 'all' && String(d.town_city || d.city || '').trim() !== cityFilter) {
          return false;
        }
        if (!q) return true;
        return [d.full_name, d.initiated_name, d.devotee_id, d.contact_no, d.town_city, d.full_address]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      });
    }

    if (activeTab === 'anniversary') {
      return devotees.filter((d) => {
        if (!d.anniversary_date) return false;
        if (monthFilter !== 'all') {
          const m = extractMonth(d.anniversary_date);
          if (m !== Number(monthFilter)) return false;
        }
        if (cityFilter !== 'all' && String(d.town_city || d.city || '').trim() !== cityFilter) {
          return false;
        }
        if (!q) return true;
        return [d.full_name, d.initiated_name, d.spouses_name, d.devotee_id, d.contact_no, d.town_city]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      });
    }

    if (activeTab === 'parcel') {
      return parcels.filter((p) => {
        if (parcelMode === 'delhivery' && p.delivery_method !== 'delhivery') return false;
        if (parcelMode === 'self_delivery' && p.delivery_method === 'delhivery') return false;
        if (parcelStatus === 'Not Delivered' && parcelStatusGroup(p.workflow_status) === 'Delivered') {
          return false;
        } else if (
          parcelStatus !== 'all' &&
          parcelStatus !== 'Not Delivered' &&
          parcelStatusGroup(p.workflow_status) !== parcelStatus
        ) {
          return false;
        }
        if (monthFilter !== 'all') {
          const raw = p.delivery_date || p.dispatch_date || p.updated_at || p.created_at;
          if (extractMonth(raw) !== Number(monthFilter)) return false;
        }
        if (dateFrom || dateTo) {
          const raw = p.delivery_date || p.dispatch_date || p.updated_at || p.created_at;
          const key = raw ? String(raw).slice(0, 10) : '';
          if (!key) return false;
          if (dateFrom && key < dateFrom) return false;
          if (dateTo && key > dateTo) return false;
        }
        if (cityFilter !== 'all' && String(p.town_city || '').trim() !== cityFilter) return false;
        if (!q) return true;
        return [p.parcel_code, p.full_name, p.initiated_name, p.contact_no, p.town_city, p.awb_number]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      });
    }

    if (activeTab === 'calling') {
      const base =
        callingType === 'devotee'
          ? devoteeCalls
          : parcelCalls.filter((p) =>
              callingType === 'parcel_pre'
                ? p.calling_type === 'Pre-Calling'
                : p.calling_type === 'Post-Calling'
            );
      return base.filter((r) => {
        if (callingProgress === 'pending' && r.is_completed) return false;
        if (callingProgress === 'completed' && !r.is_completed) return false;
        if (cityFilter !== 'all' && String(r.town_city || '').trim() !== cityFilter) return false;
        if (!q) return true;
        return [r.devotee_id, r.parcel_code, r.full_name, r.initiated_name, r.contact_no, r.town_city]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      });
    }

    // devotee directory
    return devotees.filter((d) => {
      if (cityFilter !== 'all' && String(d.town_city || d.city || '').trim() !== cityFilter) {
        return false;
      }
      if (verifiedFilter === 'verified' && !d.is_verified) return false;
      if (verifiedFilter === 'unverified' && d.is_verified) return false;
      if (!q) return true;
      return [d.full_name, d.initiated_name, d.devotee_id, d.contact_no, d.town_city, d.full_address]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [
    activeTab,
    devotees,
    parcels,
    devoteeCalls,
    parcelCalls,
    search,
    monthFilter,
    cityFilter,
    parcelMode,
    parcelStatus,
    dateFrom,
    dateTo,
    callingType,
    callingProgress,
    verifiedFilter,
    idCardScopedRows,
    idCardStatus,
    idCardPhoto,
    idCardReadiness,
  ]);

  const selectedIdCardRows = useMemo(
    () => devotees.filter((d) => selectedIdCardIds.has(d.id)),
    [devotees, selectedIdCardIds]
  );

  const idCardPendingIds = useMemo(
    () =>
      activeTab === 'id_card'
        ? filteredRows.filter((d) => !d.id_card_issued).map((d) => d.id)
        : [],
    [activeTab, filteredRows]
  );

  const idCardReadyPendingIds = useMemo(
    () =>
      activeTab === 'id_card'
        ? filteredRows
            .filter((d) => !d.id_card_issued && getIdCardMissingFields(d).length === 0)
            .map((d) => d.id)
        : [],
    [activeTab, filteredRows]
  );

  const toggleIdCardSelect = (id) => {
    setSelectedIdCardIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllIdCards = () => {
    const filteredIds = filteredRows.map((d) => d.id).filter(Boolean);
    const allSelected =
      filteredIds.length > 0 && filteredIds.every((id) => selectedIdCardIds.has(id));
    if (allSelected) {
      setSelectedIdCardIds(new Set());
    } else {
      setSelectedIdCardIds(new Set(filteredIds));
    }
  };

  const applyBulkIdCardRows = (rows = []) => {
    const updatedMap = new Map(rows.map((r) => [r.id, r]));
    setDevotees((prev) =>
      prev.map((d) => {
        const hit = updatedMap.get(d.id);
        if (!hit) return d;
        return {
          ...d,
          id_card_issued: Boolean(hit.id_card_issued),
          id_card_issued_at: hit.id_card_issued_at || null,
          id_card_issued_by: hit.id_card_issued_by || null,
          id_card_issued_by_name: hit.id_card_issued_by_name || null,
          id_card_remarks: hit.id_card_remarks || '',
        };
      })
    );
  };

  const handleSaveIdCardModal = async ({ issued, issued_at, remarks }) => {
    if (idCardModal.bulk) {
      const ids = Array.from(selectedIdCardIds);
      if (ids.length === 0) return;
      const res = await apiRequest('/api/devotees/id-card/bulk', {
        method: 'POST',
        body: JSON.stringify({ ids, issued, issued_at, remarks }),
      });
      applyBulkIdCardRows(res.rows || []);
      setSelectedIdCardIds(new Set());
      toast.success(
        `Marked ${res.updatedCount || ids.length} devotee ID card(s) as ${
          issued ? 'Issued' : 'Pending'
        }.`
      );
      return;
    }

    const target = idCardModal.devotee;
    if (!target) return;
    const res = await apiRequest(`/api/devotees/${target.id}/id-card`, {
      method: 'PUT',
      body: JSON.stringify({ issued, issued_at, remarks }),
    });
    if (res?.devotee) {
      setDevotees((prev) =>
        prev.map((d) => (d.id === target.id ? { ...d, ...res.devotee } : d))
      );
    }
    toast.success(
      `ID card for ${target.full_name} marked as ${issued ? 'Issued' : 'Pending'}.`
    );
  };

  const handleApplyBulkIdCard = async (payload, targetCount) => {
    const res = await apiRequest('/api/devotees/id-card/bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    applyBulkIdCardRows(res.rows || []);
    setSelectedIdCardIds(new Set());
    toast.success(`Updated ID card details for ${res.updatedCount || targetCount} devotee(s).`);
  };

  const handleBulkMarkPending = async () => {
    const ids = Array.from(selectedIdCardIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await apiRequest('/api/devotees/id-card/bulk', {
        method: 'POST',
        body: JSON.stringify({ ids, issued: false, remarks_mode: 'keep' }),
      });
      applyBulkIdCardRows(res.rows || []);
      setSelectedIdCardIds(new Set());
      toast.success(`Marked ${res.updatedCount || ids.length} devotee ID card(s) as Pending.`);
    } catch (err) {
      toast.error(err.message || 'Failed to update ID card status');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleExportSpreadsheet = async () => {
    if (filteredRows.length === 0) return;
    setExporting(true);
    try {
      const XLSX = await import('xlsx');
      const dateStr = new Date().toISOString().slice(0, 10);
      let sheetRows = [];
      let fileName = `ISKCON_Report_${dateStr}.xlsx`;

      if (activeTab === 'birthday') {
        fileName = `ISKCON_Birthday_Report_${dateStr}.xlsx`;
        sheetRows = filteredRows.map((d, idx) => ({
          'SL NO': idx + 1,
          'Devotee ID': d.devotee_id || '',
          Name: d.full_name || '',
          'Initiated Name': d.initiated_name || '',
          DOB: d.dob || '',
          Phone: d.contact_no || '',
          City: d.town_city || '',
          Address: d.full_address || '',
        }));
      } else if (activeTab === 'anniversary') {
        fileName = `ISKCON_Anniversary_Report_${dateStr}.xlsx`;
        sheetRows = filteredRows.map((d, idx) => ({
          'SL NO': idx + 1,
          'Devotee ID': d.devotee_id || '',
          Name: d.full_name || '',
          'Initiated Name': d.initiated_name || '',
          Spouse: d.spouses_name || '',
          'Anniversary Date': d.anniversary_date || '',
          Phone: d.contact_no || '',
          City: d.town_city || '',
          Address: d.full_address || '',
        }));
      } else if (activeTab === 'parcel') {
        fileName = `ISKCON_Parcel_Report_${dateStr}.xlsx`;
        sheetRows = filteredRows.map((p, idx) => ({
          'SL NO': idx + 1,
          'Parcel Code': p.parcel_code || '',
          Name: p.full_name || '',
          Phone: p.contact_no || '',
          City: p.town_city || '',
          Mode: p.delivery_method === 'delhivery' ? 'Courier Care' : 'Durgapur Care',
          Status: parcelStatusGroup(p.workflow_status),
          Category: p.parcel_category || '',
        }));
      } else if (activeTab === 'calling') {
        fileName = `ISKCON_Calling_Report_${callingType}_${dateStr}.xlsx`;
        sheetRows = filteredRows.map((r, idx) => ({
          'SL NO': idx + 1,
          ID: r.parcel_code || r.devotee_id || '',
          Name: r.full_name || '',
          Phone: r.contact_no || r.whatsapp_no || '',
          City: r.town_city || '',
          Outcome: r.last_outcome || r.status || 'Not Called',
          Progress: r.is_completed ? 'Completed' : 'Pending',
          Calls: r.call_count || 0,
        }));
      } else if (activeTab === 'id_card') {
        fileName = `ISKCON_ID_Card_Issue_Report_${dateStr}.xlsx`;
        sheetRows = filteredRows.map((d, idx) => {
          const missing = getIdCardMissingFields(d);
          return {
            'SL NO': idx + 1,
            'Devotee ID': d.devotee_id || '',
            Name: d.full_name || '',
            'Initiated Name': d.initiated_name || '',
            Phone: d.contact_no || '',
            'Blood Group': d.blood_group || 'Missing',
            DOB: d.dob_iso || d.dob || '',
            'Photo Status': hasDevoteePhoto(d) ? 'Available' : 'Missing',
            Readiness: missing.length === 0 ? 'Ready' : `Missing: ${missing.join(', ')}`,
            'ID Card Status': d.id_card_issued ? 'Issued' : 'Pending',
            'Issue Date': d.id_card_issued && d.id_card_issued_at ? formatIssueDate(d.id_card_issued_at) : '',
            'Issued By': d.id_card_issued_by_name || '',
            Remarks: d.id_card_remarks || '',
            City: d.town_city || '',
            Verified: d.is_verified ? 'Yes' : 'No',
          };
        });
      } else {
        fileName = `ISKCON_Devotee_Report_${dateStr}.xlsx`;
        sheetRows = filteredRows.map((d, idx) => ({
          'SL NO': idx + 1,
          'Devotee ID': d.devotee_id || '',
          Name: d.full_name || '',
          'Initiated Name': d.initiated_name || '',
          Phone: d.contact_no || '',
          City: d.town_city || '',
          Address: d.full_address || '',
          Verified: d.is_verified ? 'Yes' : 'No',
        }));
      }

      const ws = XLSX.utils.json_to_sheet(sheetRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Report');
      XLSX.writeFile(wb, fileName);
      toast.success(`Exported ${filteredRows.length} record(s) to Excel.`);
    } catch (err) {
      toast.error(err.message || 'Failed to export Excel');
    } finally {
      setExporting(false);
    }
  };

  const handleExportPdf = async () => {
    if (filteredRows.length === 0) return;
    setExporting(true);
    try {
      const monthName = monthFilter !== 'all' ? MONTHS[Number(monthFilter) - 1] : 'All Months';
      const dateStr = new Date().toISOString().slice(0, 10);

      if (activeTab === 'birthday') {
        await exportCelebrationPdf({
          subtitle: `${monthName} Birthdays — ${filteredRows.length} record(s)`,
          dateColumnLabel: 'DATE OF BIRTH',
          reportTitle: 'Birthday List',
          monthLabel: 'BIRTHDAY MONTH',
          reportMonth: monthName.toUpperCase(),
          accent: 'blue',
          filename: `ISKCON_Birthday_Report_${dateStr}.pdf`,
          rows: filteredRows.map((d) => ({
            name: d.initiated_name ? `${d.initiated_name} (${d.full_name})` : d.full_name,
            date: d.dob_iso || d.dob || '',
            phone: d.contact_no || '',
            address: [d.full_address, d.town_city].filter(Boolean).join(', '),
            verified: Boolean(d.is_verified),
            deliveryDate: d.wished_at || d.parcel_updated_at || null,
          })),
        });
      } else if (activeTab === 'anniversary') {
        await exportCelebrationPdf({
          subtitle: `${monthName} Anniversaries — ${filteredRows.length} record(s)`,
          dateColumnLabel: 'ANNIVERSARY DATE',
          reportTitle: 'Anniversary List',
          monthLabel: 'ANNIVERSARY MONTH',
          reportMonth: monthName.toUpperCase(),
          accent: 'red',
          filename: `ISKCON_Anniversary_Report_${dateStr}.pdf`,
          rows: filteredRows.map((d) => ({
            name: d.initiated_name ? `${d.initiated_name} (${d.full_name})` : d.full_name,
            date: d.anniversary_date || '',
            phone: d.contact_no || '',
            address: [d.full_address, d.town_city].filter(Boolean).join(', '),
            verified: Boolean(d.is_verified),
            deliveryDate: d.wished_at || null,
          })),
        });
      } else if (activeTab === 'parcel') {
        await exportParcelsPdf(filteredRows, {
          subtitle: `${filteredRows.length} parcel(s) · Mode: ${
            parcelMode === 'all' ? 'All' : parcelMode === 'delhivery' ? 'Courier Care' : 'Durgapur Care'
          }`,
          monthLabel: `Month: ${monthName}`,
          reportTitle: 'Parcel Report',
          accent: 'green',
          filename: `ISKCON_Parcel_Report_${dateStr}.pdf`,
        });
      } else if (activeTab === 'calling') {
        const typeLabel =
          callingType === 'devotee'
            ? 'Devotee Calling'
            : callingType === 'parcel_pre'
            ? 'Parcel Pre-Calling'
            : 'Parcel Post-Calling';
        await exportStandardReportPdf({
          reportTitle: `${typeLabel} Report`,
          subtitle: `${typeLabel} · ${filteredRows.length} record(s)`,
          leftMeta: `TYPE: ${typeLabel.toUpperCase()}`,
          rightMeta: `RECORDS: ${filteredRows.length}`,
          head: ['S.NO.', 'ID', 'NAME', 'PHONE', 'CITY / ADDRESS', 'OUTCOME', 'STATUS', 'CALLS'],
          body: filteredRows.map((r, idx) => [
            String(idx + 1),
            r.parcel_code || r.devotee_id || '',
            r.full_name || '',
            r.contact_no || r.whatsapp_no || '',
            [r.town_city, r.full_address].filter(Boolean).join(', ') || '—',
            r.last_outcome || r.status || 'Not Called',
            r.is_completed ? 'Completed' : 'Pending',
            String(r.call_count || 0),
          ]),
          filename: `ISKCON_Calling_Report_${callingType}_${dateStr}.pdf`,
          accent: callingType === 'devotee' ? 'brown' : 'green',
          orientation: 'portrait',
          footerLabel: `ISKCON Radhapur Devotee Care · ${typeLabel} Report`,
        });
      } else if (activeTab === 'id_card') {
        const issuedCount = filteredRows.filter((d) => d.id_card_issued).length;
        const pendingCount = filteredRows.length - issuedCount;
        const statusLabel =
          idCardStatus === 'all' ? 'All' : idCardStatus === 'issued' ? 'Issued' : 'Pending';
        const photoLabel =
          idCardPhoto === 'all' ? 'All' : idCardPhoto === 'available' ? 'Available' : 'Missing';
        await exportStandardReportPdf({
          reportTitle: 'ID Card Issue Report',
          subtitle: `${filteredRows.length} devotee(s) · Status: ${statusLabel} · Photo: ${photoLabel}`,
          leftMeta: `STATUS: ${statusLabel.toUpperCase()} · PHOTO: ${photoLabel.toUpperCase()}${
            cityFilter !== 'all' ? ` · CITY: ${cityFilter.toUpperCase()}` : ''
          }`,
          rightMeta: `ISSUED: ${issuedCount} · PENDING: ${pendingCount}`,
          head: [
            'S.NO.',
            'DEVOTEE ID',
            'DEVOTEE NAME',
            'PHONE',
            'BLOOD',
            'DOB',
            'PHOTO',
            'ID CARD',
            'ISSUE DATE',
            'REMARKS',
          ],
          body: filteredRows.map((d, idx) => [
            String(idx + 1),
            d.devotee_id || '—',
            d.initiated_name ? `${d.full_name}\n(${d.initiated_name})` : d.full_name || '—',
            d.contact_no || '—',
            d.blood_group || 'Missing',
            d.dob_iso || d.dob || '—',
            hasDevoteePhoto(d) ? 'Available' : 'Missing',
            d.id_card_issued ? 'Issued' : 'Pending',
            d.id_card_issued && d.id_card_issued_at ? formatIssueDate(d.id_card_issued_at) : '—',
            d.id_card_remarks || '—',
          ]),
          columnStyles: {
            0: { cellWidth: 32, halign: 'center' },
            1: { cellWidth: 82, halign: 'center' },
            3: { cellWidth: 68, halign: 'center' },
            4: { cellWidth: 44, halign: 'center' },
            5: { cellWidth: 66, halign: 'center' },
            6: { cellWidth: 56, halign: 'center' },
            7: { cellWidth: 56, halign: 'center' },
            8: { cellWidth: 68, halign: 'center' },
          },
          filename: `ISKCON_ID_Card_Issue_Report_${dateStr}.pdf`,
          accent: 'blue',
          orientation: 'landscape',
          footerLabel: 'ISKCON Radhapur Devotee Care · ID Card Issue Report',
        });
      } else {
        await exportDevoteesPdf(filteredRows, {
          subtitle: `ISKCON Radhapur · ${filteredRows.length} devotee(s)`,
        });
      }
      toast.success('PDF exported successfully.');
    } catch (err) {
      toast.error(err.message || 'Failed to export PDF');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Report Type Tabs */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-600">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Reports Center</h2>
              <p className="text-xs text-slate-500">
                Generate and export Birthday, Anniversary, Parcel, Calling, Devotee &amp; ID Card Issue reports from one place
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'id_card' && canManageIdCard && (
              <button
                type="button"
                disabled={filteredRows.length === 0 && selectedIdCardIds.size === 0}
                onClick={() => setBulkModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:from-cyan-700 hover:to-teal-700 disabled:opacity-40"
              >
                <Layers className="h-4 w-4" />
                {selectedIdCardIds.size > 0
                  ? `Bulk Change (${selectedIdCardIds.size})`
                  : 'Bulk Change'}
              </button>
            )}
            <button
              type="button"
              disabled={filteredRows.length === 0 || exporting}
              onClick={handleExportSpreadsheet}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40"
            >
              <FileSpreadsheet className="h-4 w-4" /> Export Excel
            </button>
            <button
              type="button"
              disabled={filteredRows.length === 0 || exporting}
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
            >
              <FileText className="h-4 w-4" /> Export PDF
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          {REPORT_TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setActiveTab(t.key);
                  setSearch('');
                  setMonthFilter('all');
                  setCityFilter('all');
                  setDateFrom('');
                  setDateTo('');
                  setIdCardStatus('all');
                  setIdCardPhoto('all');
                  setIdCardReadiness('all');
                  setSelectedIdCardIds(new Set());
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold ring-1 transition active:scale-95 ${
                  active ? t.activeCls : t.idleCls
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, ID, phone, city..."
            className="w-full rounded-xl border border-slate-200 py-2 pr-3 pl-9 text-xs focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {(activeTab === 'birthday' || activeTab === 'anniversary' || activeTab === 'parcel') && (
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value="all">All Months</option>
            {MONTHS.map((m, idx) => (
              <option key={m} value={String(idx + 1)}>{m}</option>
            ))}
          </select>
        )}

        <select
          value={cityFilter}
          onChange={(e) => setCityFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="all">All Cities</option>
          {cities.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        {activeTab === 'parcel' && (
          <>
            <select
              value={parcelMode}
              onChange={(e) => setParcelMode(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Modes</option>
              <option value="self_delivery">Durgapur Care</option>
              <option value="delhivery">Courier Care</option>
            </select>
            <select
              value={parcelStatus}
              onChange={(e) => setParcelStatus(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Dispatched">Dispatched</option>
              <option value="In Transit">In Transit</option>
              <option value="Delivered">Delivered</option>
              <option value="Returned or Failed">Returned or Failed</option>
            </select>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
            />
          </>
        )}

        {activeTab === 'calling' && (
          <>
            <select
              value={callingType}
              onChange={(e) => setCallingType(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="devotee">Devotee Calling</option>
              <option value="parcel_pre">Parcel Pre-Calling</option>
              <option value="parcel_post">Parcel Post-Calling</option>
            </select>
            <select
              value={callingProgress}
              onChange={(e) => setCallingProgress(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Progress</option>
              <option value="pending">Pending</option>
              <option value="completed">Completed</option>
            </select>
          </>
        )}

        {activeTab === 'devotee' && (
          <select
            value={verifiedFilter}
            onChange={(e) => setVerifiedFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value="all">All Verification</option>
            <option value="verified">Verified</option>
            <option value="unverified">Unverified</option>
          </select>
        )}

        {activeTab === 'id_card' && (
          <>
            <select
              value={idCardStatus}
              onChange={(e) => setIdCardStatus(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Card Status</option>
              <option value="issued">Issued</option>
              <option value="pending">Pending</option>
            </select>
            <select
              value={idCardPhoto}
              onChange={(e) => setIdCardPhoto(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Photos</option>
              <option value="available">Photo Available</option>
              <option value="missing">Photo Missing</option>
            </select>
            <select
              value={idCardReadiness}
              onChange={(e) => setIdCardReadiness(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Readiness</option>
              <option value="ready">Ready (All Info + Photo)</option>
              <option value="missing">Missing Info</option>
            </select>
            <input
              type="date"
              title="Issue Date From"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
            />
            <input
              type="date"
              title="Issue Date To"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
            />
          </>
        )}

        <span className="ml-auto rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700">
          {filteredRows.length} records
        </span>
      </div>

      {/* ID Card Summary KPI Cards & Bulk Bar */}
      {activeTab === 'id_card' && !loading && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => {
                setIdCardStatus('all');
                setIdCardPhoto('all');
                setIdCardReadiness('all');
              }}
              className={`rounded-2xl bg-white p-4 text-left shadow-sm ring-1 transition hover:shadow-md ${
                idCardStatus === 'all' && idCardPhoto === 'all' && idCardReadiness === 'all'
                  ? 'ring-2 ring-cyan-500'
                  : 'ring-slate-200/80'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Total Devotees
                </span>
                <IdCard className="h-4 w-4 text-cyan-600" />
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-slate-900">
                {idCardSummary.total}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {idCardSummary.ready} fully ready for ID card
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setIdCardStatus((prev) => (prev === 'issued' ? 'all' : 'issued'))
              }
              className={`rounded-2xl bg-emerald-50/60 p-4 text-left shadow-sm ring-1 transition hover:shadow-md ${
                idCardStatus === 'issued' ? 'ring-2 ring-emerald-600' : 'ring-emerald-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                  ID Cards Issued
                </span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-emerald-900">
                {idCardSummary.issued}
              </div>
              <div className="mt-0.5 text-[11px] text-emerald-700">
                {idCardSummary.total > 0
                  ? `${Math.round((idCardSummary.issued / idCardSummary.total) * 100)}% issued`
                  : '0% issued'}
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setIdCardStatus((prev) => (prev === 'pending' ? 'all' : 'pending'))
              }
              className={`rounded-2xl bg-amber-50/60 p-4 text-left shadow-sm ring-1 transition hover:shadow-md ${
                idCardStatus === 'pending' ? 'ring-2 ring-amber-500' : 'ring-amber-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                  Pending Issue
                </span>
                <Clock className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-amber-900">
                {idCardSummary.pending}
              </div>
              <div className="mt-0.5 text-[11px] text-amber-700">Click to filter pending</div>
            </button>

            <button
              type="button"
              onClick={() =>
                setIdCardPhoto((prev) => (prev === 'missing' ? 'all' : 'missing'))
              }
              className={`rounded-2xl bg-rose-50/60 p-4 text-left shadow-sm ring-1 transition hover:shadow-md ${
                idCardPhoto === 'missing' ? 'ring-2 ring-rose-500' : 'ring-rose-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                  Photo Status
                </span>
                <Camera className="h-4 w-4 text-rose-600" />
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-rose-900">
                {idCardSummary.photoAvailable}
                <span className="ml-1.5 text-xs font-semibold text-rose-600">
                  / {idCardSummary.photoMissing} missing
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-rose-700">
                Click to view missing photos
              </div>
            </button>
          </div>

          {canManageIdCard && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-cyan-200/80 bg-cyan-50/70 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-cyan-950">
                  {selectedIdCardIds.size > 0
                    ? `${selectedIdCardIds.size} selected`
                    : 'Bulk Actions:'}
                </span>
                <button
                  type="button"
                  disabled={filteredRows.length === 0}
                  onClick={toggleSelectAllIdCards}
                  className="rounded-lg border border-cyan-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-cyan-800 hover:bg-cyan-100 disabled:opacity-40"
                >
                  {filteredRows.length > 0 &&
                  filteredRows.every((d) => selectedIdCardIds.has(d.id))
                    ? 'Deselect All'
                    : `Select Filtered (${filteredRows.length})`}
                </button>
                <button
                  type="button"
                  disabled={idCardPendingIds.length === 0}
                  onClick={() => setSelectedIdCardIds(new Set(idCardPendingIds))}
                  className="rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-40"
                >
                  Select Pending ({idCardPendingIds.length})
                </button>
                <button
                  type="button"
                  disabled={idCardReadyPendingIds.length === 0}
                  onClick={() => setSelectedIdCardIds(new Set(idCardReadyPendingIds))}
                  className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-40"
                >
                  Select Ready &amp; Pending ({idCardReadyPendingIds.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={bulkBusy || (filteredRows.length === 0 && selectedIdCardIds.size === 0)}
                  onClick={() => setBulkModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-cyan-700 disabled:opacity-40"
                >
                  <Layers className="h-3.5 w-3.5" />
                  {selectedIdCardIds.size > 0
                    ? `Bulk Change (${selectedIdCardIds.size})`
                    : 'Bulk Change'}
                </button>
                {selectedIdCardIds.size > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => setIdCardModal({ open: true, devotee: null, bulk: true })}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Issued
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={handleBulkMarkPending}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-600 disabled:opacity-50"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      Mark Pending
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedIdCardIds(new Set())}
                      className="rounded-xl border border-cyan-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Clear
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Preview Table */}
      <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            Loading report data...
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="py-14 text-center text-sm text-slate-500">
            No matching records found for this report.
          </div>
        ) : (
          <div className="max-h-[65vh] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {activeTab === 'id_card' ? (
                  <tr>
                    {canManageIdCard && (
                      <th className="w-9 px-3 py-3 text-center">
                        <button
                          type="button"
                          onClick={toggleSelectAllIdCards}
                          title="Select all matching records"
                          className="text-slate-500 hover:text-cyan-700"
                        >
                          {filteredRows.length > 0 &&
                          filteredRows.every((d) => selectedIdCardIds.has(d.id)) ? (
                            <CheckSquare className="h-4 w-4 text-cyan-600" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                      </th>
                    )}
                    <th className="px-3 py-3">SL</th>
                    <th className="px-3 py-3">Devotee ID</th>
                    <th className="px-3 py-3">Name &amp; Initiated Name</th>
                    <th className="px-3 py-3">Phone</th>
                    <th className="px-3 py-3">Blood Group &amp; DOB</th>
                    <th className="px-3 py-3">Photo</th>
                    <th className="px-3 py-3">ID Card Status</th>
                    <th className="px-3 py-3">Issue Date</th>
                    <th className="px-3 py-3">Remarks</th>
                    {canManageIdCard && <th className="px-3 py-3 text-right">Action</th>}
                  </tr>
                ) : (
                  <tr>
                    <th className="px-3 py-3">SL</th>
                    <th className="px-3 py-3">{activeTab === 'parcel' ? 'Parcel Code' : 'ID'}</th>
                    <th className="px-3 py-3">Name</th>
                    <th className="px-3 py-3">Phone</th>
                    <th className="px-3 py-3">City / Address</th>
                    <th className="px-3 py-3">
                      {activeTab === 'birthday'
                        ? 'DOB'
                        : activeTab === 'anniversary'
                        ? 'Anniversary'
                        : activeTab === 'parcel'
                        ? 'Mode & Status'
                        : activeTab === 'calling'
                        ? 'Outcome & Progress'
                        : 'Verified'}
                    </th>
                  </tr>
                )}
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.slice(0, 200).map((r, idx) =>
                  activeTab === 'id_card' ? (
                    <tr key={r.id || idx} className="hover:bg-cyan-50/30">
                      {canManageIdCard && (
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleIdCardSelect(r.id)}
                            className="text-slate-400 hover:text-cyan-700"
                          >
                            {selectedIdCardIds.has(r.id) ? (
                              <CheckSquare className="h-4 w-4 text-cyan-600" />
                            ) : (
                              <Square className="h-4 w-4" />
                            )}
                          </button>
                        </td>
                      )}
                      <td className="px-3 py-2.5 font-mono text-slate-500">{idx + 1}</td>
                      <td className="px-3 py-2.5 font-mono font-semibold text-slate-700">
                        {r.devotee_id || '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          {hasDevoteePhoto(r) ? (
                            <img
                              src={r.photo_url}
                              alt={r.full_name}
                              onClick={() => openImage(r.photo_url, r.full_name)}
                              className="h-8 w-8 shrink-0 cursor-pointer rounded-full object-cover ring-1 ring-slate-200 hover:ring-cyan-500"
                            />
                          ) : (
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-500">
                              {String(r.full_name || '?').charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                              <span>{r.full_name}</span>
                              <VerifiedBadge verified={r.is_verified} showUnverified={false} />
                            </div>
                            {r.initiated_name && (
                              <div className="text-[11px] text-indigo-600">{r.initiated_name}</div>
                            )}
                            {r.town_city && (
                              <div className="text-[10px] text-slate-400">{r.town_city}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">
                        {r.contact_no || r.whatsapp_no || (
                          <span className="font-medium text-rose-600">Missing</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col gap-0.5">
                          <span
                            className={`inline-flex w-fit rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                              r.blood_group
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {r.blood_group || 'Blood Missing'}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {r.dob_iso || r.dob || 'DOB Missing'}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        {hasDevoteePhoto(r) ? (
                          <button
                            type="button"
                            onClick={() => openImage(r.photo_url, r.full_name)}
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                          >
                            <Camera className="h-3 w-3" />
                            Available
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200">
                            <AlertCircle className="h-3 w-3" />
                            Missing
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {r.id_card_issued ? (
                          <div>
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                              <CheckCircle2 className="h-3 w-3" />
                              Issued
                            </span>
                            {r.id_card_issued_by_name && (
                              <div className="mt-0.5 text-[10px] text-slate-400">
                                by {r.id_card_issued_by_name}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                            <Clock className="h-3 w-3" />
                            Pending
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">
                        {r.id_card_issued ? formatIssueDate(r.id_card_issued_at) : '—'}
                      </td>
                      <td className="max-w-[180px] px-3 py-2.5 text-slate-600">
                        {r.id_card_remarks || '—'}
                      </td>
                      {canManageIdCard && (
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setIdCardModal({ open: true, devotee: r, bulk: false })
                            }
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
                              r.id_card_issued
                                ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                : 'bg-cyan-600 text-white hover:bg-cyan-700'
                            }`}
                          >
                            {r.id_card_issued ? (
                              <>
                                <Pencil className="h-3 w-3" />
                                Edit
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="h-3 w-3" />
                                Mark Issued
                              </>
                            )}
                          </button>
                        </td>
                      )}
                    </tr>
                  ) : (
                    <tr key={r.entry_id || r.assignment_id || r.id || idx} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5 font-mono text-slate-500">{idx + 1}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-500">
                        {r.parcel_code || r.devotee_id || '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                          <span>{r.full_name}</span>
                          <VerifiedBadge verified={r.is_verified} showUnverified={false} />
                        </div>
                        {r.initiated_name && (
                          <div className="text-[11px] text-indigo-600">{r.initiated_name}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">{r.contact_no || r.whatsapp_no || '—'}</td>
                      <td className="max-w-[260px] px-3 py-2.5 text-slate-600">
                        {r.town_city || r.city || '—'}
                        {r.full_address ? ` · ${r.full_address}` : ''}
                      </td>
                      <td className="px-3 py-2.5">
                        {activeTab === 'birthday' && (r.dob || '—')}
                        {activeTab === 'anniversary' && (r.anniversary_date || '—')}
                        {activeTab === 'parcel' && (
                          <span>
                            {r.delivery_method === 'delhivery' ? 'Courier Care' : 'Durgapur Care'} ·{' '}
                            <strong>{parcelStatusGroup(r.workflow_status)}</strong>
                          </span>
                        )}
                        {activeTab === 'calling' && (
                          <span>
                            {r.last_outcome || r.status || 'Not Called'} ·{' '}
                            <strong>{r.is_completed ? 'Completed' : 'Pending'}</strong>
                          </span>
                        )}
                        {activeTab === 'devotee' && (r.is_verified ? 'Verified' : 'Unverified')}
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
            {filteredRows.length > 200 && (
              <div className="border-t border-slate-100 bg-slate-50 px-4 py-2 text-center text-[11px] text-slate-500">
                Showing first 200 rows in preview — all {filteredRows.length} rows will be included in Excel/PDF export.
              </div>
            )}
          </div>
        )}
      </div>

      <IdCardIssueModal
        isOpen={idCardModal.open}
        onClose={() => setIdCardModal({ open: false, devotee: null, bulk: false })}
        onSave={handleSaveIdCardModal}
        targetDevotee={idCardModal.devotee}
        bulkCount={idCardModal.bulk ? selectedIdCardIds.size : 0}
        missingFields={
          idCardModal.devotee ? getIdCardMissingFields(idCardModal.devotee) : []
        }
      />

      <BulkIdCardModal
        isOpen={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        onApply={handleApplyBulkIdCard}
        selectedRows={selectedIdCardRows}
        filteredRows={filteredRows}
        isRowReady={(d) => getIdCardMissingFields(d).length === 0}
      />
    </div>
  );
}
