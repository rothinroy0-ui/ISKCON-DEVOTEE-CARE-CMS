import React, { useEffect, useMemo, useState } from 'react';
import {
  ArchiveX,
  CalendarDays,
  Cake,
  CheckCircle2,
  GitMerge,
  Heart,
  History,
  Package,
  Phone,
  RotateCcw,
  Search,
  Users,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';
import { useImagePreview } from '../components/ImagePreviewModal';
import { hasPermission } from '../utils/permissions';
import VerifiedBadge from '../components/VerifiedBadge';
import {
  REMOVAL_REASONS,
  removalReasonLabel,
  removalStatusMeta,
} from '../utils/removalReasons';

const CATEGORY_META = {
  birthday: {
    label: 'Birthdays',
    badgeClass: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
    icon: Cake,
  },
  anniversary: {
    label: 'Anniversaries',
    badgeClass: 'bg-rose-50 text-rose-700 ring-rose-200',
    icon: Heart,
  },
  parcel: {
    label: 'Parcels',
    badgeClass: 'bg-amber-50 text-amber-700 ring-amber-200',
    icon: Package,
  },
};

function StatusBadge({ status }) {
  const meta = removalStatusMeta(status);
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

function MemberCell({ item, openImage }) {
  return (
    <div className="flex items-center gap-3">
      {item.photo_url ? (
        <img
          src={item.photo_url}
          alt={item.full_name || 'Member'}
          loading="lazy"
          onClick={() => openImage(item.photo_url, item.full_name, item.devotee_id)}
          className="h-9 w-8 shrink-0 cursor-zoom-in rounded-lg object-cover ring-1 ring-slate-200"
        />
      ) : (
        <span className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-500">
          {(item.full_name || '?').slice(0, 2).toUpperCase()}
        </span>
      )}
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-slate-900">{item.full_name || '—'}</span>
          <VerifiedBadge
            verified={item.is_verified}
            verifiedBy={item.verified_by_name}
            verifiedAt={item.verified_at}
          />
        </div>
        {item.initiated_name && (
          <div className="text-xs text-indigo-600">{item.initiated_name}</div>
        )}
        <div className="font-mono text-[11px] text-slate-400">
          {item.devotee_id || (item.id ? `#${item.id}` : '—')}
        </div>
      </div>
    </div>
  );
}

function ReasonCell({ item }) {
  const label = removalReasonLabel(item.reason_code, item.reason);
  return (
    <div className="max-w-[260px]">
      <p className="text-xs font-semibold text-slate-800">{label}</p>
      {item.reason_code === 'married_consolidation' && item.couple_id && (
        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200">
          <Heart className="h-2.5 w-2.5" />
          Married Couple
        </span>
      )}
      {item.merged_full_name && (
        <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-indigo-600">
          <GitMerge className="h-3 w-3" />
          Merged into {item.merged_full_name}
          {item.merged_devotee_code ? ` (${item.merged_devotee_code})` : ''}
        </p>
      )}
      {item.notes && (
        <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500">
          {item.notes}
        </p>
      )}
    </div>
  );
}

export default function Removals({ user }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { openImage } = useImagePreview();
  const [removals, setRemovals] = useState([]);
  const [history, setHistory] = useState([]);
  const [couples, setCouples] = useState([]);
  const [view, setView] = useState('active');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [reasonFilter, setReasonFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const canEdit =
    hasPermission(user, 'removals') || hasPermission(user, 'devotees_edit');

  const loadRemovals = async () => {
    setLoading(true);
    setError('');
    try {
      const [res, coupleRes] = await Promise.all([
        apiRequest('/api/devotees/removals/list'),
        apiRequest('/api/devotees/couples').catch(() => ({ couples: [] })),
      ]);
      setRemovals(res.removals || []);
      setHistory(res.history || []);
      setCouples(coupleRes.couples || []);
    } catch (err) {
      setError(err.message || 'Failed to load removal records');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRemovals();
  }, []);

  const counts = useMemo(
    () => ({
      all: removals.length,
      birthday: removals.filter((r) => r.category === 'birthday').length,
      anniversary: removals.filter((r) => r.category === 'anniversary').length,
      parcel: removals.filter((r) => r.category === 'parcel').length,
    }),
    [removals]
  );

  const filtered = useMemo(() => {
    const source = view === 'history' ? history : view === 'active' ? removals : [];
    let list = source;

    if (categoryFilter !== 'all') {
      list = list.filter((r) => r.category === categoryFilter);
    }
    if (reasonFilter !== 'all') {
      list = list.filter((r) => (r.reason_code || '') === reasonFilter);
    }
    if (dateFrom) {
      const from = new Date(`${dateFrom}T00:00:00`).getTime();
      list = list.filter((r) => new Date(r.removed_at).getTime() >= from);
    }
    if (dateTo) {
      const to = new Date(`${dateTo}T23:59:59`).getTime();
      list = list.filter((r) => new Date(r.removed_at).getTime() <= to);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((r) => {
        const haystack = [
          r.full_name,
          r.devotee_id,
          r.initiated_name,
          r.spouses_name,
          r.contact_no,
          r.town_city,
          r.reason,
          r.reason_label,
          r.notes,
          r.merged_full_name,
          r.merged_devotee_code,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      });
    }
    return list;
  }, [removals, history, view, categoryFilter, reasonFilter, dateFrom, dateTo, search]);

  const filteredCouples = useMemo(() => {
    if (!search.trim()) return couples;
    const q = search.trim().toLowerCase();
    return couples.filter((couple) =>
      [
        couple.primary_name,
        couple.spouse_name,
        couple.primary_code,
        couple.spouse_code,
        couple.primary_town_city,
        couple.spouse_town_city,
        couple.anniversary_date,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [couples, search]);

  const handleRestore = async (item) => {
    if (!canEdit) return;
    const ok = await confirm({
      title: 'Restore member?',
      message: `Restore "${item.full_name}" to ${
        CATEGORY_META[item.category]?.label || item.category
      }? The removal history entry will remain.`,
      confirmText: 'Yes, Restore',
      variant: 'warning',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/devotees/${item.id}/remove-from-tab/${item.category}`, {
        method: 'DELETE',
      });
      const tabName = CATEGORY_META[item.category]?.label || item.category;
      toast.success(`Restored ${item.full_name} back to ${tabName}!`);
      await loadRemovals();
    } catch (err) {
      toast.error(err.message || 'Failed to restore record');
    }
  };

  const viewTabs = [
    {
      id: 'active',
      label: 'Active Removals',
      count: removals.length,
      icon: ArchiveX,
    },
    {
      id: 'history',
      label: 'Removal History',
      count: history.length,
      icon: History,
    },
    {
      id: 'couples',
      label: 'Married Couples',
      count: couples.length,
      icon: Users,
    },
  ];

  return (
    <div className="space-y-6">
      {/* KPI / Filter Cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setView('active');
            setCategoryFilter('all');
          }}
          className={`rounded-2xl bg-white p-4 text-left shadow-sm ring-1 transition ${
            categoryFilter === 'all' && view === 'active'
              ? 'ring-2 ring-slate-700'
              : 'ring-slate-200/80 hover:ring-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Removed</span>
            <ArchiveX className="h-4 w-4 text-slate-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{counts.all}</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setView('active');
            setCategoryFilter(categoryFilter === 'birthday' ? 'all' : 'birthday');
          }}
          className={`rounded-2xl bg-white p-4 text-left shadow-sm ring-1 transition ${
            categoryFilter === 'birthday' && view === 'active'
              ? 'ring-2 ring-indigo-500'
              : 'ring-indigo-200/80 hover:ring-indigo-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-indigo-700">From Birthdays</span>
            <Cake className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-indigo-700">{counts.birthday}</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setView('active');
            setCategoryFilter(categoryFilter === 'anniversary' ? 'all' : 'anniversary');
          }}
          className={`rounded-2xl bg-white p-4 text-left shadow-sm ring-1 transition ${
            categoryFilter === 'anniversary' && view === 'active'
              ? 'ring-2 ring-rose-500'
              : 'ring-rose-200/80 hover:ring-rose-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-rose-700">From Anniversaries</span>
            <Heart className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-rose-700">{counts.anniversary}</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setView('active');
            setCategoryFilter(categoryFilter === 'parcel' ? 'all' : 'parcel');
          }}
          className={`rounded-2xl bg-white p-4 text-left shadow-sm ring-1 transition ${
            categoryFilter === 'parcel' && view === 'active'
              ? 'ring-2 ring-amber-500'
              : 'ring-amber-200/80 hover:ring-amber-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-700">From Parcels</span>
            <Package className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-amber-700">{counts.parcel}</p>
        </button>
      </div>

      {/* Main List */}
      <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
        <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-slate-100 p-2 text-slate-700">
              {view === 'couples' ? (
                <Users className="h-5 w-5" />
              ) : view === 'history' ? (
                <History className="h-5 w-5" />
              ) : (
                <ArchiveX className="h-5 w-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {view === 'couples'
                  ? `Married Couples (${filteredCouples.length})`
                  : view === 'history'
                  ? `Removal History (${filtered.length})`
                  : `Removal Record (${filtered.length})`}
              </h3>
              <p className="text-xs text-slate-500">
                {view === 'couples'
                  ? 'Member A is the shared anniversary parcel recipient; both profiles remain active.'
                  : view === 'history'
                  ? 'Every removal event with reason, notes, admin and final status.'
                  : 'Members removed from Birthdays, Anniversaries, or Parcels — profiles stay in the main database.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {viewTabs.map((tab) => {
              const Icon = tab.icon;
              const active = view === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setView(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                      active ? 'bg-white/20' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {view !== 'couples' && (
          <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-5">
            <div className="relative">
              <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search name, ID, reason, notes..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All categories</option>
              <option value="birthday">Birthdays</option>
              <option value="anniversary">Anniversaries</option>
              <option value="parcel">Parcels</option>
            </select>

            <select
              value={reasonFilter}
              onChange={(event) => setReasonFilter(event.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All reasons</option>
              {REMOVAL_REASONS.map((reason) => (
                <option key={reason.value} value={reason.value}>
                  {reason.label}
                </option>
              ))}
            </select>

            <label className="flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm">
              <CalendarDays className="h-4 w-4 shrink-0 text-slate-400" />
              <input
                type="date"
                value={dateFrom}
                onChange={(event) => setDateFrom(event.target.value)}
                className="w-full min-w-0 bg-transparent text-xs text-slate-700 focus:outline-none"
                title="Removed from date"
              />
            </label>

            <label className="flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm">
              <CalendarDays className="h-4 w-4 shrink-0 text-slate-400" />
              <input
                type="date"
                value={dateTo}
                onChange={(event) => setDateTo(event.target.value)}
                className="w-full min-w-0 bg-transparent text-xs text-slate-700 focus:outline-none"
                title="Removed to date"
              />
            </label>
          </div>
        )}

        {view === 'couples' && (
          <div className="relative mb-4 w-full sm:w-80">
            <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search couple name, ID or city..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
        )}

        {loading ? (
          <div className="py-10 text-center text-sm text-slate-500">
            Loading removal records...
          </div>
        ) : error ? (
          <div className="rounded-xl bg-rose-50 py-8 text-center text-sm text-rose-700">
            {error}
          </div>
        ) : view === 'couples' ? (
          filteredCouples.length === 0 ? (
            <div className="rounded-xl bg-slate-50 py-10 text-center text-sm text-slate-500">
              No married-couple relationships found
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {filteredCouples.map((couple) => (
                <div
                  key={couple.id}
                  className="rounded-2xl border border-rose-200/70 bg-gradient-to-br from-rose-50/70 to-white p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200">
                      <Heart className="h-3 w-3" />
                      Married Couple
                    </span>
                    {couple.anniversary_date && (
                      <span className="text-[11px] font-semibold text-rose-700">
                        Anniversary: {couple.anniversary_date}
                      </span>
                    )}
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {[
                      {
                        photo: couple.primary_photo_url,
                        name: couple.primary_name,
                        code: couple.primary_code,
                        city: couple.primary_town_city,
                        phone: couple.primary_contact_no,
                        badge: 'Member A · Parcel Recipient',
                      },
                      {
                        photo: couple.spouse_photo_url,
                        name: couple.spouse_name,
                        code: couple.spouse_code,
                        city: couple.spouse_town_city,
                        phone: couple.spouse_contact_no,
                        badge: 'Member B · Spouse',
                      },
                    ].map((person) => (
                      <div key={person.badge} className="flex items-center gap-2.5 rounded-xl bg-white p-2.5 ring-1 ring-slate-200/80">
                        {person.photo ? (
                          <img
                            src={person.photo}
                            alt={person.name || 'Member'}
                            onClick={() => openImage(person.photo, person.name, person.code)}
                            className="h-9 w-9 shrink-0 cursor-zoom-in rounded-full object-cover ring-1 ring-slate-200"
                          />
                        ) : (
                          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-100 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200">
                            {(person.name || '?').slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900">{person.name || '—'}</p>
                          <p className="truncate font-mono text-[10px] text-slate-500">
                            {person.code || '—'}
                          </p>
                          <p className="truncate text-[10px] text-slate-400">
                            {person.badge}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                    {couple.primary_town_city && <span>{couple.primary_town_city}</span>}
                    {couple.created_by_name && (
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                        Linked by {couple.created_by_name}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : filtered.length === 0 ? (
          <div className="rounded-xl bg-slate-50 py-10 text-center text-sm text-slate-500">
            No {view === 'history' ? 'removal history' : 'removed records'} found
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200/80">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">SL NO</th>
                  <th className="px-4 py-3">Devotee</th>
                  <th className="px-4 py-3">Removed From</th>
                  <th className="px-4 py-3">Reason &amp; Notes</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Date &amp; Admin</th>
                  {view === 'active' && canEdit && (
                    <th className="px-4 py-3 text-right">Action</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item, idx) => {
                  const meta = CATEGORY_META[item.category] || {
                    label: item.category,
                    badgeClass: 'bg-slate-100 text-slate-700 ring-slate-200',
                  };
                  return (
                    <tr
                      key={`${view}-${item.removal_id || item.history_id || item.id}-${item.category}`}
                      className="align-top hover:bg-slate-50/70"
                    >
                      <td className="px-4 py-3.5 font-mono text-xs font-semibold text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-3.5">
                        <MemberCell item={item} openImage={openImage} />
                        <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-500">
                          <Phone className="h-3 w-3 text-slate-400" />
                          {item.contact_no || '—'}
                          {item.town_city ? ` · ${item.town_city}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <ReasonCell item={item} />
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-500">
                        <div>
                          {item.removed_at
                            ? new Date(item.removed_at).toLocaleString()
                            : '—'}
                        </div>
                        {item.removed_by_name && (
                          <div className="text-[11px] text-slate-400">
                            by {item.removed_by_name}
                          </div>
                        )}
                      </td>
                      {view === 'active' && canEdit && (
                        <td className="px-4 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleRestore(item)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Restore
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
