import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Cake,
  Calendar,
  Landmark,
  Pencil,
  Phone,
  Plus,
  Search,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';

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

function formatDob(raw) {
  if (!raw) return '—';
  const s = String(raw).trim();
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const dt = iso
    ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    : new Date(s);
  if (Number.isNaN(dt.getTime())) return s;
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function parseBirthdayParts(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    const [, y, m, d] = iso.map(Number);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return { year: y, month: m, day: d };
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    return { year: dt.getFullYear(), month: dt.getMonth() + 1, day: dt.getDate() };
  }
  return null;
}

function computeCelebrationInfo(rawDob) {
  const parsed = parseBirthdayParts(rawDob);
  if (!parsed) {
    return {
      birth_month: null,
      days_until_birthday: 999,
      turning_age: null,
      is_birthday_today: false,
    };
  }
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const refYear = today.getFullYear();

  let nextBday = new Date(refYear, parsed.month - 1, parsed.day);
  if (nextBday < today) {
    nextBday = new Date(refYear + 1, parsed.month - 1, parsed.day);
  }
  const daysUntil = Math.round(
    (nextBday.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
  );
  const turningAge = nextBday.getFullYear() - parsed.year;

  return {
    birth_month: parsed.month,
    days_until_birthday: daysUntil,
    turning_age: turningAge > 0 && turningAge < 130 ? turningAge : null,
    is_birthday_today: daysUntil === 0,
  };
}

export default function TempleDevotees() {
  const toast = useToast();
  const confirm = useConfirm();

  const [activeTab, setActiveTab] = useState('registration'); // 'registration' | 'celebration'
  const [devotees, setDevotees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState('');
  const [phone, setPhone] = useState('');
  const [editingId, setEditingId] = useState(null);

  const [search, setSearch] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('all');

  const loadDevotees = async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/temple-devotees', { cache: false });
      setDevotees(res.devotees || []);
    } catch (err) {
      toast.error(err.message || 'Failed to load temple devotees');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDevotees();
  }, []);

  const enrichedDevotees = useMemo(
    () =>
      devotees.map((d) => ({
        ...d,
        ...computeCelebrationInfo(d.dob),
      })),
    [devotees]
  );

  const resetForm = () => {
    setFullName('');
    setDob('');
    setPhone('');
    setEditingId(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!fullName.trim() || !dob.trim() || !phone.trim()) {
      toast.error('Please enter Name, Date of Birth, and Phone Number');
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        const res = await apiRequest(`/api/temple-devotees/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({
            full_name: fullName.trim(),
            dob: dob.trim(),
            phone: phone.trim(),
          }),
        });
        setDevotees((prev) =>
          prev.map((d) => (d.id === editingId ? res.devotee : d))
        );
        toast.success('Temple devotee updated');
      } else {
        const res = await apiRequest('/api/temple-devotees', {
          method: 'POST',
          body: JSON.stringify({
            full_name: fullName.trim(),
            dob: dob.trim(),
            phone: phone.trim(),
          }),
        });
        setDevotees((prev) => [res.devotee, ...prev]);
        toast.success('Temple devotee registered');
      }
      resetForm();
    } catch (err) {
      toast.error(err.message || 'Failed to save temple devotee');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (d) => {
    setActiveTab('registration');
    setEditingId(d.id);
    setFullName(d.full_name || '');
    setDob(d.dob ? String(d.dob).slice(0, 10) : '');
    setPhone(d.phone || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (d) => {
    const ok = await confirm({
      title: 'Delete Temple Devotee?',
      message: `Remove "${d.full_name}" from Temple Devotees?`,
      confirmText: 'Yes, Delete',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await apiRequest(`/api/temple-devotees/${d.id}`, { method: 'DELETE' });
      setDevotees((prev) => prev.filter((item) => item.id !== d.id));
      if (editingId === d.id) resetForm();
      toast.success('Deleted successfully');
    } catch (err) {
      toast.error(err.message || 'Failed to delete record');
    }
  };

  const monthlyCounts = useMemo(() => {
    const counts = new Array(12).fill(0);
    for (const d of enrichedDevotees) {
      const m = Number(d.birth_month);
      if (m >= 1 && m <= 12) counts[m - 1] += 1;
    }
    return counts.map((count, idx) => ({
      month: idx + 1,
      name: MONTH_NAMES[idx],
      shortName: MONTH_NAMES[idx].slice(0, 3),
      count,
    }));
  }, [enrichedDevotees]);

  const maxMonthCount = useMemo(
    () => Math.max(1, ...monthlyCounts.map((m) => m.count)),
    [monthlyCounts]
  );

  const todayAndTomorrowCount = useMemo(
    () =>
      enrichedDevotees.filter(
        (d) => d.days_until_birthday === 0 || d.days_until_birthday === 1
      ).length,
    [enrichedDevotees]
  );

  const filtered = useMemo(() => {
    let list = enrichedDevotees;
    if (selectedMonth !== 'all') {
      const target = Number(selectedMonth);
      list = list.filter((d) => d.birth_month === target);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (d) =>
          (d.full_name && d.full_name.toLowerCase().includes(q)) ||
          (d.phone && d.phone.toLowerCase().includes(q))
      );
    }
    if (activeTab === 'celebration') {
      return [...list].sort(
        (a, b) => (a.days_until_birthday ?? 999) - (b.days_until_birthday ?? 999)
      );
    }
    return list;
  }, [enrichedDevotees, selectedMonth, search, activeTab]);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-amber-600 via-orange-600 to-rose-600 p-5 text-white shadow-md">
        <div className="flex items-center gap-3.5">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-sm">
            <Landmark className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">
              Temple Devotees — Birthday Management
            </h2>
            <p className="text-xs text-amber-100">
              Admin-only standalone section for Temple Management &amp; Temple Devotees (not linked to Devotee Care, Parcels, or Calling)
            </p>
          </div>
        </div>
        <div className="rounded-xl bg-white/15 px-4 py-2 text-right backdrop-blur-sm">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-100">
            Total Registered
          </div>
          <div className="text-xl font-extrabold">{devotees.length}</div>
        </div>
      </div>

      {/* Sub-Tabs: Registration & List | Celebration */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('registration')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold ring-1 transition active:scale-95 ${
            activeTab === 'registration'
              ? 'bg-amber-600 text-white ring-amber-600 shadow-md'
              : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
          }`}
        >
          <User className="h-3.5 w-3.5" />
          Registration &amp; List ({devotees.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('celebration')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold ring-1 transition active:scale-95 ${
            activeTab === 'celebration'
              ? 'bg-gradient-to-r from-rose-600 to-pink-600 text-white ring-rose-600 shadow-md'
              : 'bg-rose-50/80 text-rose-800 ring-rose-200 hover:bg-rose-100'
          }`}
        >
          <Cake className="h-3.5 w-3.5" />
          Celebration ({todayAndTomorrowCount > 0 ? `${todayAndTomorrowCount} upcoming` : devotees.length})
        </button>
      </div>

      {activeTab === 'registration' ? (
        <>
          {/* Registration Form */}
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80"
          >
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cake className="h-4 w-4 text-amber-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  {editingId
                    ? 'Edit Temple Devotee'
                    : 'New Temple Devotee Registration'}
                </h3>
              </div>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <User className="h-3.5 w-3.5 text-slate-400" />
                  Name *
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter devotee full name"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  Date of Birth *
                </label>
                <input
                  type="date"
                  required
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Phone className="h-3.5 w-3.5 text-slate-400" />
                  Phone Number *
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Enter 10-digit phone number"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-amber-700 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                {saving
                  ? 'Saving...'
                  : editingId
                  ? 'Update Temple Devotee'
                  : 'Register Temple Devotee'}
              </button>
            </div>
          </form>

          {/* Registered Temple Devotees Table */}
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-bold text-slate-900">
                Temple Devotees List ({filtered.length})
              </h3>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name or phone..."
                    className="w-56 rounded-xl border border-slate-300 py-1.5 pr-3 pl-9 text-sm focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-700 focus:border-amber-500 focus:outline-none"
                >
                  <option value="all">All Months</option>
                  {MONTH_NAMES.map((m, idx) => (
                    <option key={m} value={String(idx + 1)}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {loading ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Loading temple devotees...
              </div>
            ) : filtered.length === 0 ? (
              <div className="rounded-xl bg-slate-50 py-12 text-center text-sm text-slate-500">
                No temple devotees registered yet. Use the form above to add one.
              </div>
            ) : (
              <div className="max-h-[600px] overflow-auto rounded-xl border border-slate-200/80">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="w-16 px-3 py-3 text-center">SL NO.</th>
                      <th className="px-3 py-3">NAME</th>
                      <th className="px-3 py-3">DATE OF BIRTH</th>
                      <th className="px-3 py-3">PHONE NUMBER</th>
                      <th className="px-3 py-3">REGISTERED ON</th>
                      <th className="px-3 py-3 text-right">ACTION</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((d, idx) => (
                      <tr key={d.id} className="hover:bg-slate-50/80">
                        <td className="px-3 py-3 text-center font-mono text-xs text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="px-3 py-3 font-semibold text-slate-900">
                          {d.full_name}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-700">
                          {formatDob(d.dob)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-slate-700">
                          {d.phone}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-500">
                          {formatDob(d.created_at)}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleEdit(d)}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              <Pencil className="h-3 w-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(d)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3 w-3" />
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          {/* Celebration KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">
                  Birthdays in View
                </span>
                <Cake className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {filtered.length}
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

          {/* Monthly Birthday Distribution */}
          <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-amber-50 p-2 text-amber-600">
                  <BarChart3 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Monthly Birthday Distribution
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
                        ? 'bg-amber-50 ring-2 ring-amber-500'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="mb-2 text-xs font-bold text-slate-700">
                      {m.count}
                    </span>
                    <div className="flex h-24 w-full items-end justify-center rounded-lg bg-slate-100 p-1">
                      <div
                        style={{
                          height: `${Math.max(pct, m.count > 0 ? 12 : 4)}%`,
                        }}
                        className={`w-full rounded-md transition-all ${
                          isSelected
                            ? 'bg-amber-600'
                            : 'bg-amber-400/80 group-hover:bg-amber-500'
                        }`}
                      />
                    </div>
                    <span
                      className={`mt-2 text-xs font-semibold ${
                        isSelected ? 'text-amber-700' : 'text-slate-500'
                      }`}
                    >
                      {m.shortName}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Celebration Countdown Table */}
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-rose-50 p-2 text-rose-600">
                  <Cake className="h-5 w-5" />
                </div>
                <h3 className="text-base font-bold text-slate-900">
                  {selectedMonth === 'all'
                    ? 'Upcoming Temple Birthdays'
                    : `${MONTH_NAMES[Number(selectedMonth) - 1]} Birthdays`}{' '}
                  ({filtered.length})
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name or phone..."
                    className="w-56 rounded-xl border border-slate-300 py-1.5 pr-3 pl-9 text-sm focus:border-rose-500 focus:outline-none"
                  />
                </div>

                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-700 focus:border-rose-500 focus:outline-none"
                >
                  <option value="all">All Months</option>
                  {monthlyCounts.map((m) => (
                    <option key={m.month} value={String(m.month)}>
                      {m.name} ({m.count})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {loading ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Loading celebrations...
              </div>
            ) : filtered.length === 0 ? (
              <div className="rounded-xl bg-slate-50 py-12 text-center text-sm text-slate-500">
                No temple devotees match this month or search.
              </div>
            ) : (
              <div className="max-h-[600px] overflow-auto rounded-xl border border-slate-200/80">
                <table className="w-full min-w-[700px] text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="w-16 px-3 py-3 text-center">SL NO.</th>
                      <th className="px-3 py-3">NAME</th>
                      <th className="px-3 py-3">DATE OF BIRTH</th>
                      <th className="px-3 py-3">MONTH</th>
                      <th className="px-3 py-3">TURNING AGE</th>
                      <th className="px-3 py-3">DAYS LEFT</th>
                      <th className="px-3 py-3">PHONE NUMBER</th>
                      <th className="px-3 py-3 text-right">ACTION</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((d, idx) => {
                      const days = d.days_until_birthday;
                      const monthName = d.birth_month
                        ? MONTH_NAMES[d.birth_month - 1]
                        : '—';
                      return (
                        <tr
                          key={d.id}
                          className={
                            days === 0
                              ? 'bg-rose-50/60'
                              : days === 1
                              ? 'bg-amber-50/40'
                              : 'hover:bg-slate-50/80'
                          }
                        >
                          <td className="px-3 py-3 text-center font-mono text-xs text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-3 font-semibold text-slate-900">
                            {d.full_name}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-slate-700">
                            {formatDob(d.dob)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-slate-600">
                            {monthName}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-slate-700">
                            {d.turning_age ? `${d.turning_age} yrs` : '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            {days === 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-700 ring-1 ring-rose-200">
                                🎉 Today
                              </span>
                            ) : days === 1 ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800 ring-1 ring-amber-200">
                                Tomorrow (1 day)
                              </span>
                            ) : days < 999 ? (
                              <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200">
                                In {days} days
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-slate-700">
                            {d.phone}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleEdit(d)}
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(d)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                <Trash2 className="h-3 w-3" />
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
