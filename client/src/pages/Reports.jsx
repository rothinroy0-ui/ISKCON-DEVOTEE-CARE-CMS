import React, { useEffect, useMemo, useState } from 'react';
import {
  Cake,
  Heart,
  Package,
  PhoneCall,
  Users,
  FileSpreadsheet,
  FileText,
  Search,
  Loader2,
  BarChart3,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import VerifiedBadge from '../components/VerifiedBadge';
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
  if (['returned', 'failed', 'rescheduled'].includes(raw)) return 'Return';
  if (raw === 'in transit') return 'In Transit';
  if (['handed over', 'volunteer assigned', 'out for delivery', 'dispatched'].includes(raw)) {
    return 'Dispatched';
  }
  return 'Ready to Dispatched';
}

export default function Reports() {
  const toast = useToast();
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

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();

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
  ]);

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
                Generate and export Birthday, Anniversary, Parcel, Calling &amp; Devotee reports from one place
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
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
              <option value="Not Delivered">Not Delivered</option>
              <option value="Ready to Dispatched">Ready to Dispatched</option>
              <option value="Dispatched">Dispatched</option>
              <option value="In Transit">In Transit</option>
              <option value="Delivered">Delivered</option>
              <option value="Return">Return</option>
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

        <span className="ml-auto rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700">
          {filteredRows.length} records
        </span>
      </div>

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
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.slice(0, 200).map((r, idx) => (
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
                ))}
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
    </div>
  );
}
