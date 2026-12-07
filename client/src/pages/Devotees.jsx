import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  FileDown,
  Pencil,
  Trash2,
  ChevronDown,
  PhoneCall,
  Ban,
  Eye,
} from 'lucide-react';
import { apiRequest } from '../api';
import DevoteeModal from '../components/DevoteeModal';
import VerifiedBadge from '../components/VerifiedBadge';
import { useToast } from '../components/Toast';
import { useImagePreview } from '../components/ImagePreviewModal';
import { useConfirm } from '../components/ConfirmModal';
import { exportDevoteesPdf } from '../utils/pdfExport';
import { hasPermission } from '../utils/permissions';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export default function Devotees({ user, t }) {
  const toast = useToast();
  const { openImage } = useImagePreview();
  const confirm = useConfirm();
  const [devotees, setDevotees] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [search, setSearch] = useState('');
  const [month, setMonth] = useState('');
  const [status, setStatus] = useState('all');
  const [verifiedFilter, setVerifiedFilter] = useState('all');
  const [cityFilter, setCityFilter] = useState('');
  const [cityOptions, setCityOptions] = useState([]);
  const [cityOpen, setCityOpen] = useState(false);
  const [citySearch, setCitySearch] = useState('');
  const cityRef = useRef(null);
  const filteredCityOptions = cityOptions.filter((city) =>
    city.toLowerCase().includes(citySearch.trim().toLowerCase())
  );
  const sort = 'devotee_id';
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [sendingToCall, setSendingToCall] = useState(false);

  const isAdmin = user?.role === 'admin';
  const canEdit = isAdmin;

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (devotees.length > 0 && devotees.every((d) => selectedIds.has(d.id))) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(devotees.map((d) => d.id)));
    }
  };

  const handleSendToCalling = async () => {
    if (selectedIds.size === 0) return;
    setSendingToCall(true);
    try {
      const res = await apiRequest('/api/calling/devotee/send', {
        method: 'POST',
        body: JSON.stringify({
          devotee_ids: Array.from(selectedIds),
          source_module: 'Devotee Master',
          calling_type: 'devotee_calling',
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

  const buildQuery = (limit, offset) => {
    const params = new URLSearchParams({ search, month, status, verified: verifiedFilter, city: cityFilter, sort });
    if (limit !== undefined) params.set('limit', String(limit));
    if (offset) params.set('offset', String(offset));
    return params.toString();
  };

  const loadDevotees = async ({ limit = 60, offset = 0, append = false } = {}) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    try {
      const data = await apiRequest(`/api/devotees?${buildQuery(limit, offset)}`, {
        cache: true,
      });
      const rows = data.devotees || [];
      setTotal(data.total ?? rows.length);
      setDevotees((prev) => (append ? [...prev, ...rows] : rows));
    } catch (err) {
      console.error(err);
      if (!append) {
        setDevotees([]);
        setTotal(0);
      }
    } finally {
      if (append) setLoadingMore(false);
      else setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => loadDevotees({ limit: 60, offset: 0 }), 150);
    return () => clearTimeout(timer);
  }, [search, month, status, verifiedFilter, cityFilter]);

  useEffect(() => {
    apiRequest('/api/devotees/cities', { cache: true })
      .then((res) => setCityOptions(res.cities || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (cityRef.current && !cityRef.current.contains(e.target)) {
        setCityOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSave = async (form, id) => {
    if (!isAdmin) return;
    if (id) {
      await apiRequest(`/api/devotees/${id}`, {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      toast.success('Devotee details saved successfully!');
    } else {
      await apiRequest('/api/devotees/applications', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      toast.success('Application submitted! Pending approval in Applications tab.');
    }
    await loadDevotees({ limit: Math.max(60, devotees.length), offset: 0 });
  };

  const handleDelete = async (d) => {
    const ok = await confirm({
      title: 'Move to Recycle Bin?',
      message: `Move "${d.full_name}" (${d.devotee_id}) to the Recycle Bin? The record can be restored later from the Recycle Bin tab.`,
      confirmText: 'Move to Recycle Bin',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/devotees/${d.id}`, { method: 'DELETE' });
      toast.success(`${d.full_name} moved to Recycle Bin.`);
      await loadDevotees({ limit: Math.max(60, devotees.length), offset: 0 });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleExportPdf = async () => {
    if (total === 0) return;
    try {
      const data = await apiRequest(`/api/devotees?${buildQuery(0, 0)}`, { cache: true });
      const list = data.devotees || [];
      if (list.length === 0) return;
      const filters = [];
      if (search.trim()) filters.push(`Search: "${search.trim()}"`);
      if (month) filters.push(`Month: ${MONTHS[Number(month) - 1]}`);
      if (status !== 'all') filters.push(`Status: ${status}`);
      if (cityFilter) filters.push(`City: ${cityFilter}`);
      if (verifiedFilter !== 'all')
        filters.push(
          `Verification: ${verifiedFilter === 'verified' ? 'Verified' : 'Unverified'}`
        );
      await exportDevoteesPdf(list, {
        subtitle: `ISKCON Durgapur · ${list.length} devotee${
          list.length === 1 ? '' : 's'
        }${filters.length ? ` · ${filters.join(' · ')}` : ''}`,
      });
    } catch (err) {
      toast.error(err.message || 'Failed to export PDF');
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute top-2.5 left-3.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder={t.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-300 py-2 pr-4 pl-10 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>

          <div className="relative" ref={cityRef}>
            <button
              type="button"
              onClick={() => setCityOpen((v) => !v)}
              className="inline-flex min-w-[150px] items-center justify-between gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:border-slate-400 focus:border-indigo-500 focus:outline-none"
            >
              <span className="truncate">{cityFilter || 'All Cities'}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </button>
            {cityOpen && (
              <div className="absolute left-0 z-30 mt-1 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                <div className="relative border-b border-slate-100 p-2">
                  <Search className="absolute top-4 left-5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={citySearch}
                    onChange={(e) => setCitySearch(e.target.value)}
                    placeholder="Search city..."
                    className="w-full rounded-lg border border-slate-200 py-1.5 pr-2 pl-8 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="max-h-52 overflow-y-auto py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setCityFilter('');
                      setCitySearch('');
                      setCityOpen(false);
                    }}
                    className={`block w-full px-3 py-2 text-left text-xs font-semibold ${cityFilter === '' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50'}`}
                  >
                    All Cities
                  </button>
                  {filteredCityOptions.map((city) => (
                    <button
                      key={city}
                      type="button"
                      onClick={() => {
                        setCityFilter(city);
                        setCitySearch('');
                        setCityOpen(false);
                      }}
                      className={`block w-full px-3 py-2 text-left text-xs ${cityFilter === city ? 'bg-indigo-50 font-semibold text-indigo-700' : 'text-slate-600 hover:bg-slate-50'}`}
                    >
                      {city}
                    </button>
                  ))}
                  {filteredCityOptions.length === 0 && (
                    <p className="px-3 py-3 text-center text-[11px] text-slate-400">No city found</p>
                  )}
                </div>
              </div>
            )}
          </div>

          <select
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          >
            <option value="">{t.allMonths}</option>
            {MONTHS.map((m, idx) => (
              <option key={m} value={idx + 1}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          >
            <option value="all">{t.allStatus}</option>
            <option value="active">{t.active}</option>
            <option value="inactive">{t.inactive}</option>
          </select>

          <select
            value={verifiedFilter}
            onChange={(e) => setVerifiedFilter(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          >
            <option value="all">All Verification</option>
            <option value="verified">Verified</option>
            <option value="unverified">Unverified</option>
          </select>
        </div>

        <div className="flex items-center gap-2.5">
          {canEdit && selectedIds.size > 0 && (
            <button
              type="button"
              onClick={handleSendToCalling}
              disabled={sendingToCall}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <PhoneCall className="h-4 w-4" />
              {sendingToCall ? 'Sending...' : `SEND TO CALL (${selectedIds.size})`}
            </button>
          )}
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={devotees.length === 0}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileDown className="h-4 w-4" />
            {t.exportPdf}
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                {canEdit && (
                  <th className="w-10 px-3 py-3.5">
                    <input
                      type="checkbox"
                      checked={devotees.length > 0 && devotees.every((d) => selectedIds.has(d.id))}
                      onChange={toggleSelectAll}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </th>
                )}
                <th className="px-4 py-3.5">SL NO</th>
                <th className="px-5 py-3.5">{t.devoteeId}</th>
                <th className="px-5 py-3.5">{t.fullName}</th>
                <th className="px-5 py-3.5">Phone Number</th>
                <th className="px-5 py-3.5">Address</th>
                <th className="px-5 py-3.5">City</th>
                <th className="px-5 py-3.5">{t.status}</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`skeleton-${i}`} className="animate-pulse">
                    <td className="px-4 py-4"><div className="h-4 w-6 rounded bg-slate-100" /></td>
                    <td className="px-5 py-4"><div className="h-4 w-24 rounded bg-slate-100" /></td>
                    <td className="px-5 py-4"><div className="h-4 w-40 rounded bg-slate-100" /></td>
                    <td className="px-5 py-4"><div className="h-4 w-28 rounded bg-slate-100" /></td>
                    <td className="px-5 py-4"><div className="h-4 w-32 rounded bg-slate-100" /></td>
                    <td className="px-5 py-4"><div className="h-4 w-20 rounded bg-slate-100" /></td>
                    <td className="px-5 py-4"><div className="h-4 w-16 rounded bg-slate-100" /></td>
                    <td className="px-5 py-4"><div className="ml-auto h-4 w-16 rounded bg-slate-100" /></td>
                  </tr>
                ))
              ) : devotees.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 9 : 8} className="px-5 py-10 text-center text-slate-500">
                    {t.noData}
                  </td>
                </tr>
              ) : (
                devotees.map((d, idx) => {
                  const isInactive = d.status === 'inactive';
                  return (
                  <tr
                    key={d.id}
                    className={
                      isInactive
                        ? 'bg-rose-50/70 opacity-75 hover:bg-rose-50'
                        : 'hover:bg-slate-50/70'
                    }
                  >
                    {canEdit && (
                      <td className="px-3 py-4">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(d.id)}
                          onChange={() => toggleSelect(d.id)}
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                      </td>
                    )}
                    <td className="px-4 py-4 font-mono text-xs font-semibold text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`inline-flex rounded-lg px-2.5 py-1 font-mono text-xs font-bold ring-1 ${
                          isInactive
                            ? 'bg-rose-100 text-rose-700 ring-rose-200 line-through'
                            : 'bg-indigo-50 text-indigo-700 ring-indigo-200/80'
                        }`}
                      >
                        {d.devotee_id || '—'}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        {d.photo_url ? (
                          <img
                            src={d.photo_url}
                            alt={d.full_name}
                            loading="lazy"
                            onClick={() =>
                              openImage(d.photo_url, d.full_name, d.devotee_id)
                            }
                            title="Click to enlarge photo"
                            className={`h-10 w-9 shrink-0 cursor-zoom-in rounded-lg object-cover ring-1 transition hover:ring-2 ${
                              isInactive
                                ? 'grayscale opacity-70 ring-rose-200 hover:ring-rose-400'
                                : 'ring-slate-200 hover:ring-indigo-400'
                            }`}
                          />
                        ) : (
                          <div
                            className={`flex h-10 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                              isInactive
                                ? 'bg-rose-100 text-rose-600'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {d.full_name?.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`font-semibold ${
                                isInactive
                                  ? 'text-rose-800 line-through'
                                  : 'text-slate-900'
                              }`}
                            >
                              {d.full_name}
                            </span>
                            <VerifiedBadge
                              verified={d.is_verified}
                              verifiedBy={d.verified_by_name}
                              verifiedAt={d.verified_at}
                            />
                          </div>
                          {(d.initiated_name || d.spiritual_name) && (
                            <div
                              className={`text-xs ${
                                isInactive
                                  ? 'text-rose-600/80 line-through'
                                  : 'text-indigo-600'
                              }`}
                            >
                              {d.initiated_name || d.spiritual_name}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    <td
                      className={`px-5 py-4 ${
                        isInactive
                          ? 'text-rose-700/75 line-through'
                          : 'text-slate-700'
                      }`}
                    >
                      {d.contact_no || d.phone || '—'}
                    </td>

                    <td
                      className={`max-w-[260px] px-5 py-4 ${
                        isInactive
                          ? 'text-rose-700/75 line-through'
                          : 'text-slate-600'
                      }`}
                    >
                      <span className="block break-words text-xs leading-relaxed">
                        {d.full_address || d.address || '—'}
                      </span>
                    </td>

                    <td
                      className={`px-5 py-4 ${
                        isInactive
                          ? 'text-rose-700/75 line-through'
                          : 'text-slate-600'
                      }`}
                    >
                      <span className="text-xs font-medium">
                        {d.town_city || d.city || '—'}
                      </span>
                    </td>

                    <td className="px-5 py-4">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          d.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                            : 'bg-rose-100 text-rose-700 ring-1 ring-rose-300'
                        }`}
                      >
                        {isInactive && <Ban className="h-3 w-3" />}
                        {d.status === 'active' ? t.active : `${t.inactive} (Cancelled)`}
                      </span>
                    </td>

                    {canEdit ? (
                      <td className="px-5 py-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(d);
                              setModalOpen(true);
                            }}
                            className="rounded-lg p-2 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600"
                            title={t.edit}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(d)}
                            className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                            title={t.delete}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    ) : (
                      <td className="px-5 py-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(d);
                            setModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          title="View Profile (Read-Only)"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </button>
                      </td>
                    )}
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {devotees.length < total && (
          <div className="flex items-center justify-center gap-3 border-t border-slate-100 bg-slate-50/80 px-4 py-3">
            <button
              type="button"
              onClick={() =>
                loadDevotees({ limit: 60, offset: devotees.length, append: true })
              }
              disabled={loadingMore}
              className="rounded-xl border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loadingMore
                ? 'Loading...'
                : `Show 60 More (${total - devotees.length} remaining)`}
            </button>
            <button
              type="button"
              onClick={() => loadDevotees({ limit: 0, offset: 0 })}
              disabled={loadingMore}
              className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Show All ({total})
            </button>
          </div>
        )}
      </div>

      <DevoteeModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSave={handleSave}
        devotee={editing}
        readOnly={!isAdmin}
        t={t}
      />
    </div>
  );
}
