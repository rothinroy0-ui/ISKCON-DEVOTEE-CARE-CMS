import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Users,
  Cake,
  CalendarClock,
  CheckCircle2,
  Phone,
  PhoneCall,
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
  ChevronRight,
  ClipboardList,
  BarChart3,
  ArrowUpRight,
  BadgeCheck,
  Database,
} from 'lucide-react';
import { apiRequest } from '../api';
import PageSkeleton from '../components/PageSkeleton';
import VerifiedBadge from '../components/VerifiedBadge';
import { hasPermission } from '../utils/permissions';

function DevoteeAvatar({ photoUrl, name }) {
  const initials =
    String(name || '')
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
  const name = devotee.full_name || '';

  const buildWAUrl = (msgTemplate) => {
    const msg = msgTemplate.replace(/\{Name\}/g, name);
    const num = phone.replace(/\D/g, '');
    return `https://wa.me/${num.startsWith('91') ? num : '91' + num}?text=${encodeURIComponent(msg)}`;
  };

  const BIRTHDAY_MSG = `Hare Krishna ${name}! Wishing you a very Happy Krishna Conscious Birthday! May Sri Sri Radha Madhav shower Their choicest blessings upon you and your family. — ISKCON Durgapur`;
  const ANNIVERSARY_MSG = `Hare Krishna ${name}! Wishing you a blessed and blissful Marriage Anniversary! May Sri Sri Radha Madhav bless your family with devotion, harmony, and peace. — ISKCON Durgapur`;
  const FESTIVAL_MSG = `Hare Krishna ${name}! Wishing you and your family a blessed and joyful festival! May Sri Sri Radha Madhav's divine grace be always with you. — ISKCON Durgapur`;
  const SPECIAL_MSG = `Hare Krishna ${name}! Sending you special devotional blessings from ISKCON Durgapur (RADHAPUR Devotee Care). May Lord Sri Krishna guide and protect you always.`;

  const options = [
    ...(type === 'birthday' ? [{ label: 'Birthday Wishes', msg: BIRTHDAY_MSG, color: 'text-pink-700' }] : []),
    ...(type === 'anniversary' ? [{ label: 'Anniversary Wishes', msg: ANNIVERSARY_MSG, color: 'text-rose-700' }] : []),
    { label: 'Festival Greetings', msg: FESTIVAL_MSG, color: 'text-amber-700' },
    { label: 'Special Devotional Greeting', msg: SPECIAL_MSG, color: 'text-indigo-700' },
    { divider: true },
    { label: 'Open Messenger Tool', action: () => onNavigate('devotee-greetings'), color: 'text-slate-700' },
  ];

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 transition hover:bg-indigo-100"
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
                onClick={() => {
                  setOpen(false);
                  opt.action();
                }}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition hover:bg-slate-50 ${opt.color}`}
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
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition hover:bg-slate-50 ${opt.color}`}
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

const SEVA_STATUS_COLORS = {
  Completed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  'In Progress': 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  Accepted: 'bg-sky-50 text-sky-700 ring-sky-200',
  Assigned: 'bg-amber-50 text-amber-700 ring-amber-200',
  Rejected: 'bg-rose-50 text-rose-700 ring-rose-200',
  Cancelled: 'bg-slate-100 text-slate-500 ring-slate-200',
};

export default function Dashboard({ user, t, onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [parcelData, setParcelData] = useState(null);
  const [parcelDash, setParcelDash] = useState(null);
  const [devoteeCallSummary, setDevoteeCallSummary] = useState(null);
  const [parcelCallSummary, setParcelCallSummary] = useState(null);
  const [sevaSummary, setSevaSummary] = useState(null);
  const [sevaList, setSevaList] = useState([]);
  const [parcelYear, setParcelYear] = useState(new Date().getFullYear());

  const [celebTab, setCelebTab] = useState('today_bday');
  const [sevaFilter, setSevaFilter] = useState('all');

  const canEdit = user?.role === 'admin' || user?.role === 'editor';
  const isSevaAdmin = hasPermission(user, 'seva_manage');

  const loadAnalytics = async () => {
    try {
      const [res, pDash, cdSum, cpSum, sSum, sAssign] = await Promise.allSettled([
        apiRequest('/api/analytics/birthdays', { cache: true }),
        apiRequest('/api/parcels/dashboard', { cache: false }),
        apiRequest('/api/calling/devotee/summary', { cache: false }),
        apiRequest('/api/calling/parcel/summary', { cache: false }),
        isSevaAdmin ? apiRequest('/api/seva/admin/summary', { cache: false }) : Promise.resolve(null),
        isSevaAdmin
          ? apiRequest('/api/seva/admin/assignments?limit=15', { cache: false })
          : apiRequest('/api/seva/my', { cache: false }),
      ]);
      if (res.status === 'fulfilled') setData(res.value);
      if (pDash.status === 'fulfilled') setParcelDash(pDash.value);
      if (cdSum.status === 'fulfilled') setDevoteeCallSummary(cdSum.value?.summary || null);
      if (cpSum.status === 'fulfilled') setParcelCallSummary(cpSum.value?.summary || null);
      if (sSum.status === 'fulfilled' && sSum.value) setSevaSummary(sSum.value?.summary || sSum.value);
      if (sAssign.status === 'fulfilled' && sAssign.value) {
        setSevaList(sAssign.value?.assignments || []);
      }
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

  const filteredSevas = useMemo(() => {
    if (sevaFilter === 'completed') return sevaList.filter((s) => s.status === 'Completed');
    if (sevaFilter === 'pending') return sevaList.filter((s) => s.status !== 'Completed' && s.status !== 'Cancelled');
    return sevaList;
  }, [sevaList, sevaFilter]);

  if (loading) {
    return <PageSkeleton />;
  }

  const summary = data?.summary || {};
  const appStats = data?.applicationStats || { pending: 0, approved: 0, rejected: 0, total: 0 };
  const recentApps = data?.recentApplications || [];
  const todayList = data?.todayBirthdays || [];
  const upcomingList = data?.upcoming30Days?.filter((d) => !d.is_birthday_today) || [];
  const todayAnniversaries = data?.todayAnniversaries || [];
  const upcomingAnniversaries = data?.upcomingAnniversaries?.filter((d) => !d.is_anniversary_today) || [];
  const logs = data?.recentLogs || [];

  const pSum = parcelDash?.summary || {};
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

  const sevaTotal = sevaSummary?.total ?? sevaList.length;
  const sevaCompleted =
    sevaSummary?.completed ?? sevaList.filter((s) => s.status === 'Completed').length;
  const sevaActive =
    sevaSummary?.active ??
    sevaList.filter((s) => ['Assigned', 'Accepted', 'In Progress'].includes(s.status)).length;

  const quickNavItems = [
    { id: 'devotee-care', label: 'Devotee Care', icon: Users, perm: 'devotees', cls: 'bg-indigo-50 text-indigo-700 ring-indigo-200 hover:bg-indigo-100' },
    { id: 'parcels', label: 'Parcel Care', icon: Package, perm: 'parcels', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100' },
    { id: 'calling-care', label: 'Calling Care', icon: PhoneCall, perm: 'devotee_calling', cls: 'bg-sky-50 text-sky-700 ring-sky-200 hover:bg-sky-100' },
    { id: 'reports', label: 'Reports Center', icon: BarChart3, perm: 'reports', cls: 'bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100' },
    { id: isSevaAdmin ? 'seva-management' : 'seva-requests', label: 'Seva Care', icon: ClipboardList, perm: isSevaAdmin ? 'seva_manage' : 'seva_view', cls: 'bg-violet-50 text-violet-700 ring-violet-200 hover:bg-violet-100' },
    { id: 'data-care', label: 'Data Care', icon: Database, perm: 'insights', cls: 'bg-slate-100 text-slate-700 ring-slate-200 hover:bg-slate-200' },
  ].filter((q) => hasPermission(user, q.perm));

  return (
    <div className="space-y-6">
      {/* ── Interactive Command Header & Quick Jump ── */}
      <div className="rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-700 to-violet-700 p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-200">
              ISKCON Radhapur · Unified Command Center
            </p>
            <h1 className="mt-1 text-xl font-bold sm:text-2xl">
              Hare Krishna, {user?.name || 'Devotee'}!
            </h1>
            <p className="mt-0.5 text-xs text-indigo-100">
              All Devotees, Birthdays, Anniversaries, Parcels, Calling &amp; Seva insights in one interactive view
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {quickNavItems.map((q) => {
              const Icon = q.icon;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onNavigate(q.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white ring-1 ring-white/25 backdrop-blur-xs transition hover:bg-white/25"
                >
                  <Icon className="h-3.5 w-3.5" />
                  {q.label}
                  <ArrowUpRight className="h-3 w-3 opacity-75" />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── 4 Module Overview Cards (Devotee Care, Parcel Care, Calling Care, Seva Care) ── */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {/* 1. Devotee Care Summary */}
        <div className="flex flex-col justify-between rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
                  <Users className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Devotee Care</h3>
                  <p className="text-[11px] text-slate-500">Master directory &amp; celebrations</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('devotees')}
                className="text-xs font-semibold text-indigo-600 hover:underline"
              >
                Open →
              </button>
            </div>

            <div className="mt-4 flex items-baseline justify-between">
              <div>
                <p className="text-3xl font-extrabold text-slate-900">{summary.totalDevotees ?? 0}</p>
                <p className="text-[11px] text-slate-500">Total Devotees</p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                <BadgeCheck className="h-3.5 w-3.5" />
                {summary.verifiedCount ?? 0} Verified
              </span>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => onNavigate('birthdays')}
              className="rounded-xl bg-rose-50/70 p-2.5 text-left ring-1 ring-rose-200/70 transition hover:bg-rose-100/70"
            >
              <div className="flex items-center justify-between text-[11px] font-bold text-rose-700">
                <span>Birthdays</span>
                <Cake className="h-3.5 w-3.5" />
              </div>
              <p className="mt-1 text-base font-extrabold text-rose-900">
                {summary.todayCount ?? 0} <span className="text-[11px] font-medium">today</span>
              </p>
              <p className="text-[10px] text-rose-600">
                {summary.upcoming30Count ?? 0} in 30d · {summary.birthdayTotalCount ?? 0} total
              </p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('anniversaries')}
              className="rounded-xl bg-amber-50/70 p-2.5 text-left ring-1 ring-amber-200/70 transition hover:bg-amber-100/70"
            >
              <div className="flex items-center justify-between text-[11px] font-bold text-amber-800">
                <span>Anniversaries</span>
                <Heart className="h-3.5 w-3.5" />
              </div>
              <p className="mt-1 text-base font-extrabold text-amber-900">
                {summary.todayAnniversaryCount ?? todayAnniversaries.length}{' '}
                <span className="text-[11px] font-medium">today</span>
              </p>
              <p className="text-[10px] text-amber-700">
                {summary.upcoming30AnniversaryCount ?? upcomingAnniversaries.length} in 30d ·{' '}
                {summary.anniversaryTotalCount ?? 0} total
              </p>
            </button>
          </div>
        </div>

        {/* 2. Parcel Care Summary */}
        <div className="flex flex-col justify-between rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
                  <Package className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Parcel Care</h3>
                  <p className="text-[11px] text-slate-500">Durgapur Care vs Courier Care</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('parcels')}
                className="text-xs font-semibold text-indigo-600 hover:underline"
              >
                Open →
              </button>
            </div>

            <div className="mt-4 flex items-baseline justify-between">
              <div>
                <p className="text-3xl font-extrabold text-slate-900">{pSum.total ?? 0}</p>
                <p className="text-[11px] text-slate-500">Active Parcels</p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {pSum.delivered_total ?? 0} Delivered
              </span>
            </div>
          </div>

          <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-emerald-50/70 px-2.5 py-2 ring-1 ring-emerald-200/60">
                <div className="flex items-center gap-1 font-semibold text-emerald-800">
                  <Bike className="h-3.5 w-3.5" /> Durgapur Care
                </div>
                <p className="mt-0.5 text-base font-bold text-emerald-900">{pSum.self_total ?? 0}</p>
              </div>
              <div className="rounded-xl bg-sky-50/70 px-2.5 py-2 ring-1 ring-sky-200/60">
                <div className="flex items-center gap-1 font-semibold text-sky-800">
                  <Truck className="h-3.5 w-3.5" /> Courier Care
                </div>
                <p className="mt-0.5 text-base font-bold text-sky-900">{pSum.delhivery_total ?? 0}</p>
              </div>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600">
              <span>
                🎂 Birthday Sent: <strong className="text-slate-900">{pSum.birthday_delivered ?? 0}</strong>/{pSum.birthday_total ?? 0}
              </span>
              <span>
                💍 Anniv Sent: <strong className="text-slate-900">{pSum.anniversary_delivered ?? 0}</strong>/{pSum.anniversary_total ?? 0}
              </span>
            </div>
          </div>
        </div>

        {/* 3. Calling Care Summary */}
        <div className="flex flex-col justify-between rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="rounded-xl bg-sky-50 p-2 text-sky-600">
                  <PhoneCall className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Calling Care</h3>
                  <p className="text-[11px] text-slate-500">Devotee, Pre &amp; Post Calling</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('calling-care')}
                className="text-xs font-semibold text-indigo-600 hover:underline"
              >
                Open →
              </button>
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            <button
              type="button"
              onClick={() => onNavigate('calling-devotee')}
              className="flex w-full items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-left ring-1 ring-slate-200/70 transition hover:bg-indigo-50/50"
            >
              <div>
                <p className="text-xs font-bold text-slate-800">Devotee Calling</p>
                <p className="text-[10px] text-slate-500">
                  Pending: {devoteeCallSummary?.not_called ?? 0}
                </p>
              </div>
              <div className="text-right">
                <span className="text-sm font-extrabold text-emerald-700">
                  {devoteeCallSummary?.called ?? 0}
                </span>
                <span className="text-xs text-slate-400"> / {devoteeCallSummary?.total ?? 0}</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('calling-parcel')}
              className="flex w-full items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-left ring-1 ring-slate-200/70 transition hover:bg-indigo-50/50"
            >
              <div>
                <p className="text-xs font-bold text-slate-800">Parcel Pre-Calling</p>
                <p className="text-[10px] text-slate-500">
                  Pending: {parcelCallSummary?.pre_pending ?? 0}
                </p>
              </div>
              <div className="text-right">
                <span className="text-sm font-extrabold text-indigo-700">
                  {parcelCallSummary?.pre_called ?? 0}
                </span>
                <span className="text-xs text-slate-400"> / {parcelCallSummary?.pre_total ?? 0}</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('calling-parcel')}
              className="flex w-full items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-left ring-1 ring-slate-200/70 transition hover:bg-indigo-50/50"
            >
              <div>
                <p className="text-xs font-bold text-slate-800">Parcel Post-Calling</p>
                <p className="text-[10px] text-slate-500">
                  Pending: {parcelCallSummary?.post_pending ?? 0}
                </p>
              </div>
              <div className="text-right">
                <span className="text-sm font-extrabold text-rose-700">
                  {parcelCallSummary?.post_called ?? 0}
                </span>
                <span className="text-xs text-slate-400"> / {parcelCallSummary?.post_total ?? 0}</span>
              </div>
            </button>
          </div>
        </div>

        {/* 4. Seva Care Summary */}
        <div className="flex flex-col justify-between rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="rounded-xl bg-violet-50 p-2 text-violet-600">
                  <ClipboardList className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Seva Care</h3>
                  <p className="text-[11px] text-slate-500">Assigned &amp; completed sevas</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(isSevaAdmin ? 'seva-management' : 'seva-requests')}
                className="text-xs font-semibold text-indigo-600 hover:underline"
              >
                Open →
              </button>
            </div>

            <div className="mt-4 flex items-baseline justify-between">
              <div>
                <p className="text-3xl font-extrabold text-slate-900">{sevaTotal}</p>
                <p className="text-[11px] text-slate-500">Total Sevas</p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {sevaCompleted} Completed
              </span>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs">
            <div className="rounded-xl bg-amber-50/70 px-3 py-2 ring-1 ring-amber-200/60">
              <span className="font-semibold text-amber-800">Active / Pending</span>
              <p className="mt-0.5 text-lg font-extrabold text-amber-900">{sevaActive}</p>
            </div>
            <div className="rounded-xl bg-violet-50/70 px-3 py-2 ring-1 ring-violet-200/60">
              <span className="font-semibold text-violet-800">Completion</span>
              <p className="mt-0.5 text-lg font-extrabold text-violet-900">
                {sevaTotal > 0 ? Math.round((sevaCompleted / sevaTotal) * 100) : 0}%
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ── Interactive Celebrations Hub + Seva Assignments Board ── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Celebrations Hub (Birthdays & Anniversaries) */}
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-rose-50 p-2 text-rose-600">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Celebrations &amp; Wishes</h3>
                <p className="text-xs text-slate-500">Send wishes &amp; mark wished directly from Dashboard</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: 'today_bday', label: `Today's B'day (${todayList.length})` },
                { key: 'up_bday', label: `Upcoming B'day (${upcomingList.length})` },
                { key: 'today_anniv', label: `Today's Anniv (${todayAnniversaries.length})` },
                { key: 'up_anniv', label: `Upcoming Anniv (${upcomingAnniversaries.length})` },
              ].map((tabItem) => (
                <button
                  key={tabItem.key}
                  type="button"
                  onClick={() => setCelebTab(tabItem.key)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    celebTab === tabItem.key
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {tabItem.label}
                </button>
              ))}
            </div>
          </div>

          {celebTab === 'today_bday' && (
            todayList.length === 0 ? (
              <div className="rounded-xl bg-slate-50 py-10 text-center text-sm text-slate-500">
                No birthdays today.
              </div>
            ) : (
              <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
                {todayList.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-100 bg-rose-50/40 p-3.5"
                  >
                    <div className="flex items-center gap-3">
                      <DevoteeAvatar photoUrl={d.photo_url} name={d.full_name} />
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-900">{d.full_name}</span>
                          <VerifiedBadge verified={d.is_verified} showUnverified={false} />
                          {d.spiritual_name && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                              {d.spiritual_name}
                            </span>
                          )}
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            {t.turningAge.replace('{n}', d.turning_age)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3" /> {d.phone}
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
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                            d.wished_this_year
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                              : 'bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {d.wished_this_year ? t.wished : t.markWished}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )
          )}

          {celebTab === 'up_bday' && (
            upcomingList.length === 0 ? (
              <div className="rounded-xl bg-slate-50 py-10 text-center text-sm text-slate-500">
                No upcoming birthdays in next 30 days.
              </div>
            ) : (
              <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200/80">
                {upcomingList.slice(0, 15).map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                    <div className="flex items-center gap-3">
                      <DevoteeAvatar photoUrl={d.photo_url} name={d.full_name} />
                      <div>
                        <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                          <span>{d.full_name}</span>
                          <VerifiedBadge verified={d.is_verified} showUnverified={false} />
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
            )
          )}

          {celebTab === 'today_anniv' && (
            todayAnniversaries.length === 0 ? (
              <div className="rounded-xl bg-slate-50 py-10 text-center text-sm text-slate-500">
                No anniversaries today.
              </div>
            ) : (
              <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
                {todayAnniversaries.map((d) => (
                  <div
                    key={`ann-${d.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-100 bg-rose-50/40 p-3.5"
                  >
                    <div className="flex items-center gap-3">
                      <DevoteeAvatar photoUrl={d.photo_url} name={d.full_name} />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900">{d.full_name}</span>
                          <VerifiedBadge verified={d.is_verified} showUnverified={false} />
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            Anniversary
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3" /> {d.phone}
                          </span>
                          {d.city && <span>• {d.city}</span>}
                        </div>
                      </div>
                    </div>
                    <GreetingDropdown devotee={d} type="anniversary" onNavigate={onNavigate} />
                  </div>
                ))}
              </div>
            )
          )}

          {celebTab === 'up_anniv' && (
            upcomingAnniversaries.length === 0 ? (
              <div className="rounded-xl bg-slate-50 py-10 text-center text-sm text-slate-500">
                No upcoming anniversaries in next 30 days.
              </div>
            ) : (
              <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200/80">
                {upcomingAnniversaries.slice(0, 15).map((d) => (
                  <div key={`uann-${d.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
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
            )
          )}
        </div>

        {/* Seva Assignments Live Board ("কাকে কী কী সেবা দেওয়া হয়েছে") */}
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-violet-50 p-2 text-violet-600">
                <ClipboardList className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Seva Assignments</h3>
                <p className="text-xs text-slate-500">Who has been assigned which Seva</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(isSevaAdmin ? 'seva-management' : 'seva-requests')}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              View All →
            </button>
          </div>

          <div className="mb-3 flex gap-1.5">
            {[
              { key: 'all', label: 'All' },
              { key: 'pending', label: 'Active' },
              { key: 'completed', label: 'Completed' },
            ].map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setSevaFilter(f.key)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  sevaFilter === f.key
                    ? 'bg-violet-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredSevas.length === 0 ? (
            <div className="rounded-xl bg-slate-50 py-10 text-center text-xs text-slate-500">
              No seva assignments found.
            </div>
          ) : (
            <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200/80">
              {filteredSevas.slice(0, 12).map((s) => (
                <div key={s.id} className="px-3.5 py-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold text-slate-900">{s.title || s.seva_type}</p>
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        Assigned to:{' '}
                        <span className="font-semibold text-indigo-700">
                          {s.assigned_to_name || user?.name || 'Staff'}
                        </span>
                        {s.seva_type && s.title ? ` · ${s.seva_type}` : ''}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${
                        SEVA_STATUS_COLORS[s.status] || 'bg-slate-100 text-slate-700 ring-slate-200'
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                  {s.due_date && (
                    <p className="mt-1 text-[10px] text-slate-400">
                      Due: {String(s.due_date).slice(0, 10)}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Monthly Delivered Parcels Chart & Applications Overview ── */}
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
                  <div key={app.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-800">{app.full_name}</p>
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
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
                <Package className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Monthly Delivered Parcels</h3>
                <p className="text-xs text-slate-500">Month-wise delivered &amp; dispatch status breakdown</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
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

          {parcelMonths.length === 0 || parcelSummary.total === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl bg-slate-50 py-12 text-center">
              <Package className="mb-2 h-8 w-8 text-slate-300" />
              <p className="text-sm font-medium text-slate-500">No parcel data for {parcelYear}</p>
            </div>
          ) : (
            <div className="overflow-x-auto pb-1">
              <div className="flex min-w-[520px] items-end gap-1.5" style={{ height: '180px' }}>
                {parcelMonths.map((m) => {
                  const pct = (val) => Math.round((val / maxParcelVal) * 140);
                  const dH = pct(m.delivered);
                  const tH = pct(m.in_transit);
                  const pH = pct(m.packed);
                  const nH = pct(m.none);
                  const isCurrent =
                    parcelYear === new Date().getFullYear() &&
                    m.month === new Date().getMonth() + 1;

                  return (
                    <div
                      key={m.month}
                      className="group relative flex flex-1 flex-col items-center justify-end gap-1"
                      style={{ height: '100%' }}
                    >
                      <div className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 hidden w-36 -translate-x-1/2 rounded-xl bg-slate-900 p-2.5 text-[11px] text-white shadow-xl group-hover:block">
                        <p className="mb-1 font-bold text-slate-100">
                          {m.name} {parcelYear}
                        </p>
                        <div className="space-y-0.5">
                          <div className="flex justify-between">
                            <span className="text-emerald-300">Delivered</span>
                            <span className="font-semibold">{m.delivered}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-amber-300">In Transit</span>
                            <span className="font-semibold">{m.in_transit}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-indigo-300">Packed</span>
                            <span className="font-semibold">{m.packed}</span>
                          </div>
                          <div className="flex justify-between border-t border-slate-700 pt-0.5 font-bold">
                            <span>Total</span>
                            <span>{m.total}</span>
                          </div>
                        </div>
                      </div>

                      {m.total > 0 && (
                        <span className="text-[10px] font-bold text-slate-600">{m.total}</span>
                      )}

                      <div
                        className="flex w-full max-w-[32px] flex-col-reverse overflow-hidden rounded-t-lg transition-all duration-300 group-hover:opacity-90"
                        style={{ height: `${Math.max(m.total > 0 ? 6 : 2, dH + tH + pH + nH)}px` }}
                      >
                        {dH > 0 && <div className="w-full bg-emerald-500" style={{ height: `${dH}px` }} />}
                        {tH > 0 && <div className="w-full bg-amber-400" style={{ height: `${tH}px` }} />}
                        {pH > 0 && <div className="w-full bg-indigo-400" style={{ height: `${pH}px` }} />}
                        {nH > 0 && <div className="w-full bg-slate-300" style={{ height: `${nH}px` }} />}
                        {m.total === 0 && <div className="w-full bg-slate-100" style={{ height: '3px' }} />}
                      </div>

                      <span
                        className={`text-[10px] font-semibold ${
                          isCurrent ? 'font-bold text-indigo-600' : 'text-slate-400'
                        }`}
                      >
                        {m.shortName}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Parcel Workflow Breakdown + Recent Parcel Activity + Recent Portal Activity ── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Parcel Workflow Breakdown */}
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
                <Truck className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Workflow Breakdown</h3>
                <p className="text-xs text-slate-500">Live parcel status counts</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('parcels')}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Parcels →
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-emerald-50/70 p-3 ring-1 ring-emerald-200/70">
              <span className="text-xs font-semibold text-emerald-700">Delivered</span>
              <p className="mt-1 text-xl font-bold text-emerald-800">{pSum.delivered_total ?? 0}</p>
            </div>
            <div className="rounded-xl bg-amber-50/70 p-3 ring-1 ring-amber-200/70">
              <span className="text-xs font-semibold text-amber-700">In Transit</span>
              <p className="mt-1 text-xl font-bold text-amber-800">{pSum.in_transit_total ?? 0}</p>
            </div>
            <div className="rounded-xl bg-indigo-50/70 p-3 ring-1 ring-indigo-200/70">
              <span className="text-xs font-semibold text-indigo-700">Pending / Ready</span>
              <p className="mt-1 text-xl font-bold text-indigo-800">{pSum.pending_total ?? 0}</p>
            </div>
            <div className="rounded-xl bg-rose-50/70 p-3 ring-1 ring-rose-200/70">
              <span className="text-xs font-semibold text-rose-700">Returned / Failed</span>
              <p className="mt-1 text-xl font-bold text-rose-800">{pSum.failed_total ?? 0}</p>
            </div>
          </div>
        </div>

        {/* Recent Parcel Activity */}
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-sky-50 p-2 text-sky-600">
                <Package className="h-5 w-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900">Recent Parcel Activity</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('parcels')}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              View All →
            </button>
          </div>
          {!parcelDash?.recentHistory?.length ? (
            <div className="rounded-xl bg-slate-50 py-8 text-center text-xs text-slate-500">
              No parcel activity yet
            </div>
          ) : (
            <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto">
              {parcelDash.recentHistory.slice(0, 8).map((h) => (
                <div key={h.id} className="flex items-start justify-between gap-2 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-800">
                      {h.full_name} <span className="font-mono text-[10px] text-slate-400">({h.parcel_code})</span>
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {h.to_status || h.action} {h.details ? `· ${h.details}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-[10px] text-slate-400">
                    {h.created_at ? new Date(h.created_at).toLocaleDateString() : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Portal Activity */}
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
          <div className="mb-4 flex items-center gap-2.5">
            <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <History className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900">{t.recentActivity}</h3>
          </div>
          {logs.length === 0 ? (
            <div className="rounded-xl bg-slate-50 py-8 text-center text-sm text-slate-500">
              {t.noData}
            </div>
          ) : (
            <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
              {logs.map((log) => (
                <div key={log.id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">{log.user_name}</span>
                    <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-700">
                      {log.action}
                    </span>
                  </div>
                  {log.details && <p className="mt-1 text-slate-600">{log.details}</p>}
                  <p className="mt-1 text-[10px] text-slate-400">
                    {new Date(log.created_at).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
