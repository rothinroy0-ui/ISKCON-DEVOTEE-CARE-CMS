import React, { useEffect, useRef, useState } from 'react';
import {
  Users,
  Cake,
  CalendarClock,
  HeartHandshake,
  CheckCircle2,
  Phone,
  Sparkles,
  History,
  Package,
  TrendingUp,
  ChevronDown,
  ClipboardCheck,
  Clock,
  XCircle,
  Truck,
  Bike,
  Heart,
  MessageCircle,
  Sun,
  Star,
  ChevronRight,
} from 'lucide-react';
import { apiRequest } from '../api';
import StatCard from '../components/StatCard';
import PageSkeleton from '../components/PageSkeleton';
import VerifiedBadge from '../components/VerifiedBadge';

function DevoteeAvatar({ photoUrl, name }) {
  const initials = String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('') || 'D';
  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={name || 'Devotee'}
        loading="lazy"
        className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-slate-200"
      />
    );
  }
  return (
    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700 ring-1 ring-indigo-200">
      {initials}
    </span>
  );
}

// ─── Greeting Dropdown ────────────────────────────────────────────────────────
function GreetingDropdown({ devotee, type, onNavigate }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const phone = devotee.phone || devotee.contact_no || devotee.whatsapp_no || '';
  const name = devotee.full_name || devotee.full_name || '';

  const buildWAUrl = (msgTemplate) => {
    const msg = msgTemplate.replace(/\{Name\}/g, name);
    const num = phone.replace(/\D/g, '');
    return `https://wa.me/${num.startsWith('91') ? num : '91' + num}?text=${encodeURIComponent(msg)}`;
  };

  const BIRTHDAY_MSG = `Hare Krishna ${name}! 🎂 Wishing you a very Happy Krishna Conscious Birthday! May Sri Sri Radha Madhav shower Their choicest blessings upon you and your family. — ISKCON Durgapur`;
  const ANNIVERSARY_MSG = `Hare Krishna ${name}! 💐 Wishing you a blessed and blissful Marriage Anniversary! May Sri Sri Radha Madhav bless your family with devotion, harmony, and peace. — ISKCON Durgapur`;
  const FESTIVAL_MSG = `Hare Krishna ${name}! 🙏 Wishing you and your family a blessed and joyful festival! May Sri Sri Radha Madhav's divine grace be always with you. — ISKCON Durgapur`;
  const SPECIAL_MSG = `Hare Krishna ${name}! 🌸 Sending you special devotional blessings from ISKCON Durgapur (RADHAPUR Devotee Care). May Lord Sri Krishna guide and protect you always. 🙏`;

  const options = [
    ...(type === 'birthday' ? [{ label: '🎂 Birthday Wishes', msg: BIRTHDAY_MSG, color: 'text-pink-700' }] : []),
    ...(type === 'anniversary' ? [{ label: '💐 Anniversary Wishes', msg: ANNIVERSARY_MSG, color: 'text-rose-700' }] : []),
    { label: '🎉 Festival Greetings', msg: FESTIVAL_MSG, color: 'text-amber-700' },
    { label: '🌸 Special Devotional Greeting', msg: SPECIAL_MSG, color: 'text-indigo-700' },
    { divider: true },
    { label: '✉️ Open Messenger Tool', action: () => { onNavigate('devotee-greetings'); }, color: 'text-slate-700' },
  ];

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 transition"
      >
        <MessageCircle className="h-3.5 w-3.5" />
        Send Greeting
        <ChevronDown className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
          {options.map((opt, i) =>
            opt.divider ? (
              <div key={i} className="my-1 border-t border-slate-100" />
            ) : opt.action ? (
              <button
                key={i}
                type="button"
                onClick={() => { setOpen(false); opt.action(); }}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium hover:bg-slate-50 transition ${opt.color}`}
              >
                <ChevronRight className="h-3.5 w-3.5 opacity-60" />
                {opt.label}
              </button>
            ) : (
              <a
                key={i}
                href={buildWAUrl(opt.msg)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium hover:bg-slate-50 transition ${opt.color}`}
              >
                <ChevronRight className="h-3.5 w-3.5 opacity-60" />
                {opt.label}
              </a>
            )
          )}
        </div>
      )}
    </div>
  );
}

export default function Dashboard({ user, t, onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [parcelData, setParcelData] = useState(null);
  const [parcelDash, setParcelDash] = useState(null);
  const [parcelYear, setParcelYear] = useState(new Date().getFullYear());
  const canEdit = user?.role === 'admin' || user?.role === 'editor';

  const loadAnalytics = async () => {
    try {
      const [res, pDash] = await Promise.all([
        apiRequest('/api/analytics/birthdays', { cache: true }),
        apiRequest('/api/parcels/dashboard', { cache: false }).catch(() => null),
      ]);
      setData(res);
      if (pDash) setParcelDash(pDash);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const loadParcelData = async (year) => {
    try {
      const res = await apiRequest(`/api/analytics/monthly-parcels?year=${year}`, { cache: false });
      setParcelData(res);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadAnalytics();
    loadParcelData(parcelYear);
  }, []);

  useEffect(() => {
    loadParcelData(parcelYear);
  }, [parcelYear]);

  const toggleWish = async (devotee) => {
    if (!canEdit) return;
    try {
      await apiRequest(`/api/devotees/${devotee.id}/wish`, {
        method: 'POST',
        body: JSON.stringify({ wished: !devotee.wished_this_year }),
      });
      await loadAnalytics();
    } catch (err) {
      alert(err.message);
    }
  };

  if (loading) {
    return <PageSkeleton />;
  }

  const summary = data?.summary || {};
  const appStats = data?.applicationStats || { pending: 0, approved: 0, rejected: 0, total: 0 };
  const recentApps = data?.recentApplications || [];
  const todayList = data?.todayBirthdays || [];
  const upcomingList = data?.upcoming30Days?.filter((d) => !d.is_birthday_today) || [];
  const logs = data?.recentLogs || [];
  const todayAnniversaries = data?.todayAnniversaries || [];
  const upcomingAnniversaries = data?.upcomingAnniversaries?.filter((d) => !d.is_anniversary_today) || [];

  // Parcel chart helpers
  const parcelMonths = parcelData?.months || [];
  const parcelSummary = parcelData?.summary || {};
  const availableYears = parcelData?.availableYears?.length
    ? parcelData.availableYears
    : [new Date().getFullYear()];
  const maxParcelVal = Math.max(1, ...parcelMonths.map((m) => m.total));

  const STATUS_META = [
    { key: 'delivered', label: 'Delivered', color: 'bg-emerald-500', light: 'bg-emerald-50', text: 'text-emerald-700' },
    { key: 'in_transit', label: 'In Transit', color: 'bg-amber-400', light: 'bg-amber-50', text: 'text-amber-700' },
    { key: 'packed', label: 'Packed', color: 'bg-indigo-400', light: 'bg-indigo-50', text: 'text-indigo-700' },
    { key: 'none', label: 'Pending', color: 'bg-slate-300', light: 'bg-slate-50', text: 'text-slate-600' },
  ];

  return (
    <div className="space-y-6">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title={t.totalDevotees}
          value={summary.totalDevotees ?? 0}
          subtitle={`${t.activeDevotees}: ${summary.activeDevotees ?? 0}`}
          icon={Users}
          accent="indigo"
        />
        <StatCard
          title={t.todayBirthdays}
          value={summary.todayCount ?? 0}
          icon={Cake}
          accent="rose"
        />
        <StatCard
          title={t.upcoming7Days}
          value={summary.upcoming7Count ?? 0}
          subtitle={`${t.upcoming30Days}: ${summary.upcoming30Count ?? 0}`}
          icon={CalendarClock}
          accent="amber"
        />
        <StatCard
          title={t.wishedThisYear}
          value={summary.wishedThisYearCount ?? 0}
          icon={HeartHandshake}
          accent="emerald"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Today's Birthdays */}
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80 lg:col-span-3">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-rose-50 p-2 text-rose-600">
                <Sparkles className="h-5 w-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900">{t.todayBirthdays}</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('birthdays')}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              {t.navBirthdays} →
            </button>
          </div>

          {todayList.length === 0 ? (
            <div className="rounded-xl bg-slate-50 py-8 text-center text-sm text-slate-500">
              {t.noData}
            </div>
          ) : (
            <div className="space-y-3">
              {todayList.map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-100 bg-rose-50/40 p-4"
                >
                  <div className="flex items-center gap-3">
                    <DevoteeAvatar photoUrl={d.photo_url} name={d.full_name} />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{d.full_name}</span>
                        <VerifiedBadge verified={d.is_verified} showUnverified={false} />
                        {d.spiritual_name && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                            {d.spiritual_name}
                          </span>
                        )}
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700">
                          {t.turningAge.replace('{n}', d.turning_age)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5" /> {d.phone}
                        </span>
                        {d.city && <span>• {d.city}</span>}
                      </div>
                    </div>
                  </div>

                  {canEdit && (
                    <div className="flex items-center gap-2">
                      <GreetingDropdown devotee={d} type="birthday" onNavigate={onNavigate} />
                      <button
                        type="button"
                        onClick={() => toggleWish(d)}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                          d.wished_this_year
                            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {d.wished_this_year ? t.wished : t.markWished}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Upcoming 30 Days - Birthdays */}
          <h4 className="mt-7 mb-3 text-sm font-bold text-slate-800">{t.upcoming30Days}</h4>
          {upcomingList.length === 0 ? (
            <div className="rounded-xl bg-slate-50 py-6 text-center text-sm text-slate-500">
              {t.noData}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80">
              {upcomingList.slice(0, 6).map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="flex items-center gap-3">
                    <DevoteeAvatar photoUrl={d.photo_url} name={d.full_name} />
                    <div>
                      <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <span>{d.full_name}</span>
                        <VerifiedBadge verified={d.is_verified} showUnverified={false} />
                        {d.spiritual_name && (
                          <span className="text-xs font-normal text-slate-500">
                            ({d.spiritual_name})
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">
                        {d.dob} • {d.city || d.phone}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <GreetingDropdown devotee={d} type="birthday" onNavigate={onNavigate} />
                    <span className="inline-block rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 ring-1 ring-amber-200/70">
                      {t.inDays.replace('{n}', d.days_until_birthday)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Today's Anniversaries */}
          {(todayAnniversaries.length > 0 || upcomingAnniversaries.length > 0) && (
            <>
              <div className="mt-7 mb-3 flex items-center gap-2">
                <Heart className="h-4 w-4 text-rose-500" />
                <h4 className="text-sm font-bold text-slate-800">Today's Anniversaries</h4>
                {todayAnniversaries.length > 0 && (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700">
                    {todayAnniversaries.length} today
                  </span>
                )}
              </div>
              {todayAnniversaries.length > 0 && (
                <div className="space-y-3 mb-4">
                  {todayAnniversaries.map((d) => (
                    <div
                      key={`ann-${d.id}`}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-100 bg-rose-50/40 p-4"
                    >
                      <div className="flex items-center gap-3">
                        <DevoteeAvatar photoUrl={d.photo_url} name={d.full_name} />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{d.full_name}</span>
                            <VerifiedBadge verified={d.is_verified} showUnverified={false} />
                            {d.spiritual_name && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                                {d.spiritual_name}
                              </span>
                            )}
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700">
                              💍 Anniversary
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1">
                              <Phone className="h-3.5 w-3.5" /> {d.phone}
                            </span>
                            {d.city && <span>• {d.city}</span>}
                          </div>
                        </div>
                      </div>
                      <GreetingDropdown devotee={d} type="anniversary" onNavigate={onNavigate} />
                    </div>
                  ))}
                </div>
              )}

              {/* Upcoming Anniversaries */}
              {upcomingAnniversaries.length > 0 && (
                <>
                  <h5 className="mb-2 text-xs font-semibold text-slate-600">Upcoming Anniversaries (30 days)</h5>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80">
                    {upcomingAnniversaries.slice(0, 5).map((d) => (
                      <div key={`uann-${d.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                        <div className="flex items-center gap-3">
                          <DevoteeAvatar photoUrl={d.photo_url} name={d.full_name} />
                          <div>
                            <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                              <span>{d.full_name}</span>
                              <VerifiedBadge verified={d.is_verified} showUnverified={false} />
                            </p>
                            <p className="text-xs text-slate-500">{d.city || d.phone}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <GreetingDropdown devotee={d} type="anniversary" onNavigate={onNavigate} />
                          <span className="inline-block rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200/70">
                            {t.inDays.replace('{n}', d.days_until_anniversary)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* ── Applications Overview & Monthly Delivered Parcels ── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Applications Data Card */}
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
                <ClipboardCheck className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Applications</h3>
                <p className="text-xs text-slate-500">Registration status summary</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('applications')}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              View All →
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-amber-50/80 p-3 ring-1 ring-amber-200/70">
              <div className="flex items-center justify-between text-xs font-semibold text-amber-700">
                <span>Pending</span>
                <Clock className="h-3.5 w-3.5" />
              </div>
              <p className="mt-1 text-xl font-bold text-amber-800">{appStats.pending ?? 0}</p>
            </div>
            <div className="rounded-xl bg-emerald-50/80 p-3 ring-1 ring-emerald-200/70">
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-700">
                <span>Approved</span>
                <CheckCircle2 className="h-3.5 w-3.5" />
              </div>
              <p className="mt-1 text-xl font-bold text-emerald-800">{appStats.approved ?? 0}</p>
            </div>
            <div className="rounded-xl bg-rose-50/80 p-3 ring-1 ring-rose-200/70">
              <div className="flex items-center justify-between text-xs font-semibold text-rose-700">
                <span>Rejected</span>
                <XCircle className="h-3.5 w-3.5" />
              </div>
              <p className="mt-1 text-xl font-bold text-rose-800">{appStats.rejected ?? 0}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/80">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Total</span>
                <ClipboardCheck className="h-3.5 w-3.5" />
              </div>
              <p className="mt-1 text-xl font-bold text-slate-900">{appStats.total ?? 0}</p>
            </div>
          </div>

          <div className="mt-4">
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              Recent Applications
            </h4>
            {recentApps.length === 0 ? (
              <div className="rounded-xl bg-slate-50 py-5 text-center text-xs text-slate-500">
                No applications submitted yet
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80">
                {recentApps.map((app) => (
                  <div
                    key={app.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-800">
                        {app.full_name}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {app.contact_no}
                        {app.town_city ? ` · ${app.town_city}` : ''}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        app.status === 'approved'
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          : app.status === 'rejected'
                          ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                          : 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
                      }`}
                    >
                      {app.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Monthly Delivered Parcels Chart */}
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80 lg:col-span-2">
          {/* Header */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
                <Package className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Monthly Delivered Parcels
                </h3>
                <p className="text-xs text-slate-500">
                  Month-wise delivered &amp; dispatch status breakdown
                </p>
              </div>
            </div>
          <div className="flex items-center gap-3">
            {/* Year Selector */}
            <div className="relative">
              <select
                value={parcelYear}
                onChange={(e) => setParcelYear(Number(e.target.value))}
                className="appearance-none rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-8 pl-3 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            </div>
            <button
              type="button"
              onClick={() => onNavigate('parcels')}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              View Parcels →
            </button>
          </div>
        </div>

        {/* Summary Chips */}
        <div className="mb-5 flex flex-wrap gap-2">
          {STATUS_META.map((s) => (
            <div key={s.key} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${s.light} ${s.text}`}>
              <span className={`h-2 w-2 rounded-full ${s.color}`} />
              {s.label}: {parcelSummary[s.key] ?? 0}
            </div>
          ))}
          <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            <TrendingUp className="h-3 w-3" />
            Total: {parcelSummary.total ?? 0}
          </div>
        </div>

        {/* Bar Chart */}
        {parcelMonths.length === 0 || parcelSummary.total === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl bg-slate-50 py-12 text-center">
            <Package className="mb-2 h-8 w-8 text-slate-300" />
            <p className="text-sm font-medium text-slate-500">No parcel data for {parcelYear}</p>
            <p className="text-xs text-slate-400 mt-1">Add parcels in the Parcels tab to see monthly trends</p>
          </div>
        ) : (
          <div className="overflow-x-auto pb-1">
            <div className="flex min-w-[520px] items-end gap-1.5" style={{ height: '180px' }}>
              {parcelMonths.map((m) => {
                const totalH = maxParcelVal > 0 ? Math.round((m.total / maxParcelVal) * 148) : 0;
                const delivH = m.total > 0 ? Math.round((m.delivered / m.total) * totalH) : 0;
                const transitH = m.total > 0 ? Math.round((m.in_transit / m.total) * totalH) : 0;
                const packedH = m.total > 0 ? Math.round((m.packed / m.total) * totalH) : 0;
                const noneH = totalH - delivH - transitH - packedH;

                return (
                  <div key={m.month} className="group relative flex flex-1 flex-col items-center">
                    {/* Tooltip */}
                    {m.total > 0 && (
                      <div className="pointer-events-none absolute bottom-full mb-2 hidden rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-xl group-hover:block z-10 whitespace-nowrap">
                        <p className="mb-1 font-bold text-slate-800">{m.name}</p>
                        <p className="text-emerald-700">✓ Delivered: {m.delivered}</p>
                        <p className="text-amber-600">⟳ In Transit: {m.in_transit}</p>
                        <p className="text-indigo-600">□ Packed: {m.packed}</p>
                        <p className="text-slate-500">○ Pending: {m.none}</p>
                        <p className="mt-1 font-semibold text-slate-700">Total: {m.total}</p>
                      </div>
                    )}
                    {/* Stacked bar */}
                    <div className="flex w-full flex-col-reverse items-stretch rounded-t-md overflow-hidden" style={{ height: `${totalH}px` }}>
                      {m.none > 0 && <div style={{ height: `${noneH}px` }} className="bg-slate-200" />}
                      {m.packed > 0 && <div style={{ height: `${packedH}px` }} className="bg-indigo-400" />}
                      {m.in_transit > 0 && <div style={{ height: `${transitH}px` }} className="bg-amber-400" />}
                      {m.delivered > 0 && <div style={{ height: `${delivH}px` }} className="bg-emerald-500" />}
                    </div>
                    {/* Month label */}
                    <span className="mt-1.5 text-[10px] font-medium text-slate-500">{m.shortName}</span>
                    {/* Count badge */}
                    {m.total > 0 && (
                      <span className="text-[9px] font-bold text-slate-600">{m.total}</span>
                    )}
                  </div>
                );
              })}
            </div>
            {/* Legend */}
            <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
              {STATUS_META.map((s) => (
                <div key={s.key} className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                  <span className={`h-2.5 w-2.5 rounded-sm ${s.color}`} />
                  {s.label}
                </div>
              ))}
            </div>
          </div>
        )}
        </div>
      </div>

      {/* ── Parcel Management Overview, Workflow Status Breakdown & Recent Parcel Activity ── */}
      {parcelDash && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
              <div className="text-xs font-semibold text-slate-500">Total Active Parcels</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">
                {parcelDash.summary?.total ?? 0}
              </div>
            </div>
            <div className="rounded-2xl bg-amber-50/70 p-4 shadow-sm ring-1 ring-amber-200">
              <div className="flex items-center justify-between text-xs font-semibold text-amber-800">
                <span>Delhivery Courier</span>
                <Truck className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-1 text-2xl font-bold text-amber-900">
                {parcelDash.summary?.delhivery_total ?? 0}
              </div>
            </div>
            <div className="rounded-2xl bg-emerald-50/70 p-4 shadow-sm ring-1 ring-emerald-200">
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-800">
                <span>Self Delivery</span>
                <Bike className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-1 text-2xl font-bold text-emerald-900">
                {parcelDash.summary?.self_total ?? 0}
              </div>
            </div>
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-emerald-200">
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-700">
                <span>Delivered</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-1 text-2xl font-bold text-emerald-700">
                {parcelDash.summary?.delivered_total ?? 0}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  Workflow Status Breakdown
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate('parcels')}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  Open Parcels →
                </button>
              </div>
              {(parcelDash.byStatus || []).length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No active parcel statuses yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {parcelDash.byStatus.map((row, idx) => (
                    <div
                      key={`${row.delivery_method}-${row.workflow_status}-${idx}`}
                      className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            row.delivery_method === 'delhivery'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {row.delivery_method === 'delhivery' ? 'Delhivery' : 'Self'}
                        </span>
                        <span className="font-semibold text-slate-800">
                          {row.workflow_status}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-slate-900">
                        {row.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
              <div className="mb-4 flex items-center gap-2">
                <History className="h-4 w-4 text-indigo-600" />
                <h3 className="text-base font-bold text-slate-900">
                  Recent Parcel Activity
                </h3>
              </div>
              {(parcelDash.recentHistory || []).length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No recent parcel activity yet.
                </p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {parcelDash.recentHistory.map((h) => (
                    <div
                      key={h.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900">
                          {h.parcel_code || `#${h.parcel_id}`} · {h.full_name}
                        </div>
                        <div className="truncate text-[11px] text-slate-600">
                          {h.action} {h.to_status ? `(${h.to_status})` : ''} — {h.details}
                        </div>
                      </div>
                      <div className="shrink-0 text-right text-[10px] text-slate-400">
                        <div>{h.changed_by_name}</div>
                        <div>{new Date(h.created_at).toLocaleDateString()}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
