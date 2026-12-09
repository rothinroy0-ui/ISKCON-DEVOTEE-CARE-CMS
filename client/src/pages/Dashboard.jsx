import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  Cake,
  Heart,
  Package,
  PhoneCall,
  RefreshCw,
  MessageCircle,
  Phone,
  ArrowRight,
} from 'lucide-react';
import { apiRequest } from '../api';
import PageSkeleton from '../components/PageSkeleton';
import { useImagePreview } from '../components/ImagePreviewModal';
import { hasPermission, hasAnyParcelPermission } from '../utils/permissions';

function buildWhatsAppUrl(rawPhone, message) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  const phone = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

function dayBadge(daysUntil) {
  if (daysUntil === 0) {
    return { label: 'Today', cls: 'bg-rose-100 text-rose-700 ring-rose-200' };
  }
  if (daysUntil === 1) {
    return { label: 'Tomorrow', cls: 'bg-amber-100 text-amber-800 ring-amber-200' };
  }
  return { label: `In ${daysUntil}d`, cls: 'bg-indigo-50 text-indigo-700 ring-indigo-200' };
}

function CelebrationListCard({
  title,
  emptyText,
  icon: Icon,
  accent = 'indigo',
  items = [],
  type = 'birthday',
  onViewAll,
}) {
  const { openImage } = useImagePreview();
  const isRose = accent === 'rose';
  return (
    <div className="flex flex-col rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${
              isRose ? 'bg-rose-50 text-rose-600' : 'bg-indigo-50 text-indigo-600'
            }`}
          >
            <Icon className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              {title} ({items.length})
            </h2>
            <p className="text-[11px] text-slate-500">
              Today &amp; next 15 days · Direct message or call
            </p>
          </div>
        </div>
        {onViewAll && (
          <button
            type="button"
            onClick={onViewAll}
            className={`inline-flex items-center gap-1 text-xs font-semibold hover:underline ${
              isRose ? 'text-rose-600' : 'text-indigo-600'
            }`}
          >
            View All <ArrowRight className="h-3 w-3" />
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="flex flex-1 items-center justify-center rounded-xl bg-slate-50 py-8 text-xs text-slate-500">
          {emptyText}
        </div>
      ) : (
        <div className="max-h-[320px] divide-y divide-slate-100 overflow-y-auto pr-1">
          {items.map((item) => {
            const phone = item.whatsapp_no || item.contact_no || '';
            const badge = dayBadge(item.days_until);
            const displayName = item.initiated_name
              ? `${item.initiated_name} (${item.full_name})`
              : item.full_name;
            const initials = (item.full_name || 'D')
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((w) => w[0])
              .join('')
              .toUpperCase();
            const message =
              type === 'anniversary'
                ? `Hare Krishna ${displayName || 'Devotee'}! Wishing you and ${
                    item.spouses_name ? item.spouses_name : 'your spouse'
                  } a very Happy & Krishna Conscious Marriage Anniversary! From ISKCON Radhapur (Durgapur) Devotee Care.`
                : `Hare Krishna ${displayName || 'Devotee'}! Wishing you a very Happy & Krishna Conscious Birthday! May Sri Sri Radha Madhav shower their choicest blessings upon you. From ISKCON Radhapur (Durgapur) Devotee Care.`;
            const waUrl = buildWhatsAppUrl(phone, message);
            const telDigits = String(item.contact_no || item.whatsapp_no || '').replace(/\D/g, '');

            return (
              <div
                key={`${type}-${item.id}`}
                className="flex items-center justify-between gap-2.5 py-2.5 first:pt-1 last:pb-1"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {item.photo_url ? (
                    <img
                      src={item.photo_url}
                      alt={item.full_name}
                      loading="lazy"
                      onClick={() =>
                        openImage(item.photo_url, item.full_name, item.devotee_id)
                      }
                      title="Click to enlarge photo"
                      className="h-9 w-9 shrink-0 cursor-zoom-in rounded-full object-cover ring-1 ring-slate-200 transition hover:ring-2 hover:ring-indigo-400"
                    />
                  ) : (
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ring-1 ${
                        isRose
                          ? 'bg-rose-100 text-rose-700 ring-rose-200'
                          : 'bg-indigo-100 text-indigo-700 ring-indigo-200'
                      }`}
                    >
                      {initials}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-slate-900" title={displayName}>
                        {displayName || '—'}
                      </span>
                      <span
                        className={`inline-flex shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold ring-1 ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-slate-500">
                      {type === 'anniversary'
                        ? item.anniversary_date || '—'
                        : item.dob || '—'}
                      {item.spouses_name ? ` · Spouse: ${item.spouses_name}` : ''}
                      {item.town_city ? ` · ${item.town_city}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {waUrl ? (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Send WhatsApp wish to ${item.full_name}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-100"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Message
                    </a>
                  ) : (
                    <span className="text-[10px] text-slate-400">No Phone</span>
                  )}
                  {telDigits && (
                    <a
                      href={`tel:${telDigits}`}
                      title={`Call ${item.contact_no || item.whatsapp_no}`}
                      className="inline-flex items-center justify-center rounded-lg bg-slate-50 p-1.5 text-slate-600 ring-1 ring-slate-200 transition hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <Phone className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MonthlyDistributionCard({
  title,
  subtitle,
  icon: Icon,
  months = [],
  accent = 'indigo',
  onOpen,
  rightExtra = null,
}) {
  const maxVal = Math.max(1, ...months.map((m) => m.count || 0));
  const totalCount = months.reduce((sum, m) => sum + (m.count || 0), 0);

  const ACCENTS = {
    indigo: {
      icon: 'bg-indigo-50 text-indigo-600',
      bar: 'bg-indigo-400/85 group-hover:bg-indigo-600',
      link: 'text-indigo-600',
    },
    rose: {
      icon: 'bg-rose-50 text-rose-600',
      bar: 'bg-rose-400/85 group-hover:bg-rose-600',
      link: 'text-rose-600',
    },
    emerald: {
      icon: 'bg-emerald-50 text-emerald-600',
      bar: 'bg-emerald-400/85 group-hover:bg-emerald-600',
      link: 'text-emerald-600',
    },
    sky: {
      icon: 'bg-sky-50 text-sky-600',
      bar: 'bg-sky-400/85 group-hover:bg-sky-600',
      link: 'text-sky-600',
    },
  };
  const theme = ACCENTS[accent] || ACCENTS.indigo;

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${theme.icon}`}>
            <Icon className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-slate-900">{title}</h2>
            <p className="text-[11px] text-slate-500">
              {subtitle} · Total: <strong className="text-slate-700">{totalCount}</strong>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {rightExtra}
          {onOpen && (
            <button
              type="button"
              onClick={onOpen}
              className={`text-xs font-semibold hover:underline ${theme.link}`}
            >
              View All →
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-6 gap-2 sm:grid-cols-12 sm:gap-3">
        {months.map((m) => {
          const count = m.count || 0;
          const pct = Math.round((count / maxVal) * 100);
          return (
            <button
              key={m.month}
              type="button"
              onClick={onOpen}
              title={`${m.name || m.shortName}: ${count}`}
              className="group flex flex-col items-center rounded-xl p-1.5 transition hover:bg-slate-50"
            >
              <span className="mb-1.5 text-xs font-bold text-slate-700">
                {count}
              </span>
              <div className="flex h-24 w-full items-end justify-center rounded-lg bg-slate-100 p-1">
                <div
                  style={{ height: `${Math.max(pct, count > 0 ? 12 : 4)}%` }}
                  className={`w-full rounded-md transition-all ${theme.bar}`}
                />
              </div>
              <span className="mt-1.5 text-[11px] font-semibold text-slate-500">
                {m.shortName}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function Dashboard({ user, onNavigate }) {
  const [exec, setExec] = useState(null);
  const [parcelData, setParcelData] = useState(null);
  const [parcelYear, setParcelYear] = useState(new Date().getFullYear());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    else setRefreshing(true);
    try {
      // Render the KPI/celebrations block as soon as the executive payload
      // arrives; the parcel chart loads independently so it never blocks the
      // first paint of the dashboard.
      const execPromise = apiRequest('/api/analytics/executive-dashboard', { cache: false })
        .then((value) => setExec(value))
        .catch((err) => console.error(err));
      const parcelPromise = apiRequest(`/api/analytics/monthly-parcels?year=${parcelYear}`, { cache: false })
        .then((value) => setParcelData(value))
        .catch((err) => console.error(err));
      await Promise.allSettled([execPromise, parcelPromise]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [parcelYear]);

  useEffect(() => {
    loadData({ quiet: Boolean(exec) });
  }, [loadData]);

  if (loading && !exec) {
    return <PageSkeleton />;
  }

  const kpi = exec?.kpi || {};
  const parcelOv = exec?.parcelOverview;
  const charts = exec?.charts || {};
  const parcelMonths = (parcelData?.months || []).map((m) => ({
    month: m.month,
    shortName: m.shortName || m.label?.slice(0, 3) || '',
    name: m.name || m.label || '',
    count: m.total || 0,
  }));
  const availableYears = parcelData?.availableYears?.length
    ? parcelData.availableYears
    : [new Date().getFullYear()];

  const canDevotees = hasPermission(user, 'devotees');
  const canBirthdays = hasPermission(user, 'birthdays') || canDevotees;
  const canAnniversaries = hasPermission(user, 'anniversaries') || canDevotees;
  const canParcels = hasAnyParcelPermission(user);
  const canCalling =
    hasPermission(user, 'devotee_calling') || hasPermission(user, 'parcel_calling');

  const statCards = [
    {
      label: 'Total Devotees',
      value: kpi.totalDevotees ?? '—',
      sub: `${kpi.activeDevotees ?? 0} verified`,
      icon: Users,
      target: canDevotees ? 'devotees' : null,
      accent: 'border-l-indigo-500',
      iconCls: 'bg-indigo-50 text-indigo-600',
    },
    {
      label: "Today's Birthdays",
      value: kpi.todayBirthdays ?? '—',
      sub: `${exec?.celebrations?.upcomingBirthdaysCount ?? 0} upcoming (30d)`,
      icon: Cake,
      target: canBirthdays ? 'birthdays' : null,
      accent: 'border-l-rose-500',
      iconCls: 'bg-rose-50 text-rose-600',
    },
    {
      label: "Today's Anniversaries",
      value: kpi.todayAnniversaries ?? '—',
      sub: `${exec?.celebrations?.upcomingAnniversariesCount ?? 0} upcoming (30d)`,
      icon: Heart,
      target: canAnniversaries ? 'anniversaries' : null,
      accent: 'border-l-pink-500',
      iconCls: 'bg-pink-50 text-pink-600',
    },
    {
      label: 'Total Parcels',
      value: parcelOv?.total ?? '—',
      sub: `${parcelOv?.delivered ?? 0} delivered · ${parcelOv?.pending ?? 0} pending`,
      icon: Package,
      target: canParcels ? 'parcels' : null,
      accent: 'border-l-emerald-500',
      iconCls: 'bg-emerald-50 text-emerald-600',
    },
    {
      label: 'Calling Pending',
      value: exec?.dailySeva?.sambandha?.pending ?? '—',
      sub: 'Sambandha Seva',
      icon: PhoneCall,
      target: canCalling ? 'calling-care' : null,
      accent: 'border-l-sky-500',
      iconCls: 'bg-sky-50 text-sky-600',
    },
  ];

  const upcomingBirthdays = exec?.celebrations?.upcomingBirthdays || [];
  const upcomingAnniversaries = exec?.celebrations?.upcomingAnniversaries || [];

  const quickShortcuts = [
    canBirthdays && { label: 'Birthdays', target: 'birthdays', icon: Cake, cls: 'bg-indigo-50 text-indigo-700 ring-indigo-200 hover:bg-indigo-100' },
    canAnniversaries && { label: 'Anniversaries', target: 'anniversaries', icon: Heart, cls: 'bg-rose-50 text-rose-700 ring-rose-200 hover:bg-rose-100' },
    canParcels && { label: 'All Parcels', target: 'parcels', icon: Package, cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100' },
    hasPermission(user, 'devotee_calling') && { label: 'Sambandha Seva', target: 'calling-devotee', icon: PhoneCall, cls: 'bg-sky-50 text-sky-700 ring-sky-200 hover:bg-sky-100' },
    hasPermission(user, 'parcel_calling_pre') && { label: 'Prasadam Prasthana', target: 'calling-pre', icon: PhoneCall, cls: 'bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100' },
    hasPermission(user, 'parcel_calling_post') && { label: 'Prasadam Prapti', target: 'calling-post', icon: PhoneCall, cls: 'bg-violet-50 text-violet-700 ring-violet-200 hover:bg-violet-100' },
  ].filter(Boolean);

  return (
    <div className="space-y-5">
      {/* Header + Quick Shortcuts */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
              ISKCON Radhapur (Durgapur) · Devotee Care CMS
            </p>
            <h1 className="mt-0.5 text-xl font-bold text-slate-900">
              Hare Krishna, {user?.name || 'Devotee'}!
            </h1>
          </div>
          <button
            type="button"
            onClick={() => loadData({ quiet: true })}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {quickShortcuts.length > 0 && (
          <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3.5">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
              Quick Access:
            </span>
            {quickShortcuts.map((s) => {
              const SIcon = s.icon;
              return (
                <button
                  key={s.target}
                  type="button"
                  onClick={() => onNavigate(s.target)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ring-1 transition ${s.cls}`}
                >
                  <SIcon className="h-3.5 w-3.5" />
                  {s.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Simple Summary Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {statCards.map((c) => {
          const Icon = c.icon;
          return (
            <button
              key={c.label}
              type="button"
              disabled={!c.target}
              onClick={() => c.target && onNavigate(c.target)}
              className={`flex items-center justify-between rounded-2xl border border-slate-200 border-l-4 bg-white p-4 text-left shadow-sm transition ${
                c.target ? 'hover:bg-slate-50/70' : 'cursor-default'
              } ${c.accent}`}
            >
              <div>
                <p className="text-xs font-semibold text-slate-500">{c.label}</p>
                <p className="mt-1 text-2xl font-extrabold text-slate-900">{c.value}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">{c.sub}</p>
              </div>
              <span className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${c.iconCls}`}>
                <Icon className="h-5 w-5" />
              </span>
            </button>
          );
        })}
      </div>

      {/* Recent & Upcoming Celebrations (Direct Message & Call) */}
      {(canBirthdays || canAnniversaries) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {canBirthdays && (
            <CelebrationListCard
              title="Recent & Upcoming Birthdays"
              emptyText="No birthdays in the next 15 days"
              icon={Cake}
              accent="indigo"
              items={upcomingBirthdays}
              type="birthday"
              onViewAll={() => onNavigate('birthdays')}
            />
          )}
          {canAnniversaries && (
            <CelebrationListCard
              title="Recent & Upcoming Anniversaries"
              emptyText="No anniversaries in the next 15 days"
              icon={Heart}
              accent="rose"
              items={upcomingAnniversaries}
              type="anniversary"
              onViewAll={() => onNavigate('anniversaries')}
            />
          )}
        </div>
      )}

      {/* 1. Monthly Birthday Distribution */}
      <MonthlyDistributionCard
        title="Monthly Birthday Distribution"
        subtitle="Month-wise devotee birthdays"
        icon={Cake}
        months={charts.monthlyBirthdays || []}
        accent="indigo"
        onOpen={canBirthdays ? () => onNavigate('birthdays') : undefined}
      />

      {/* 2. Monthly Anniversary Distribution */}
      <MonthlyDistributionCard
        title="Monthly Anniversary Distribution"
        subtitle="Month-wise devotee marriage anniversaries"
        icon={Heart}
        months={charts.monthlyAnniversaries || []}
        accent="rose"
        onOpen={canAnniversaries ? () => onNavigate('anniversaries') : undefined}
      />

      {/* 3. Monthly Parcel Care Distribution + Parcel Analytics */}
      <div className="space-y-3">
        {parcelOv && (
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Parcel Care Analytics</h2>
                <p className="text-[11px] text-slate-500">
                  Local Delivery: <strong className="text-emerald-700">{parcelOv.localDelivery}</strong> · Courier: <strong className="text-sky-700">{parcelOv.courier}</strong>
                </p>
              </div>
              {canParcels && (
                <button
                  type="button"
                  onClick={() => onNavigate('parcels')}
                  className="text-xs font-semibold text-emerald-600 hover:underline"
                >
                  Open Parcel Care →
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: 'Total Parcels', val: parcelOv.total, cls: 'text-slate-900 bg-slate-50 ring-slate-200' },
                { label: 'Pending', val: parcelOv.pending, cls: 'text-indigo-700 bg-indigo-50/70 ring-indigo-200' },
                { label: 'Dispatched', val: parcelOv.dispatched, cls: 'text-sky-700 bg-sky-50/70 ring-sky-200' },
                { label: 'In Transit', val: parcelOv.inTransit, cls: 'text-violet-700 bg-violet-50/70 ring-violet-200' },
                { label: 'Delivered', val: parcelOv.delivered, cls: 'text-emerald-700 bg-emerald-50/70 ring-emerald-200' },
                { label: 'Returned / Failed', val: parcelOv.returnedFailed, cls: 'text-rose-700 bg-rose-50/70 ring-rose-200' },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={!canParcels}
                  onClick={() => canParcels && onNavigate('parcels')}
                  className={`rounded-xl p-3 text-left ring-1 transition ${
                    canParcels ? 'hover:opacity-85' : 'cursor-default'
                  } ${item.cls}`}
                >
                  <p className="text-xs font-semibold">{item.label}</p>
                  <p className="mt-1 text-xl font-extrabold">{item.val}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        <MonthlyDistributionCard
          title="Monthly Parcel Care Distribution"
          subtitle={`Month-wise parcels sent (${parcelYear})`}
          icon={Package}
          months={parcelMonths}
          accent="emerald"
          onOpen={canParcels ? () => onNavigate('parcels') : undefined}
          rightExtra={
            <select
              aria-label="Parcel chart year"
              value={parcelYear}
              onChange={(e) => setParcelYear(Number(e.target.value))}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          }
        />
      </div>

      {/* 4. Monthly Calling Seva Distribution */}
      <MonthlyDistributionCard
        title="Monthly Calling Seva Distribution"
        subtitle={`Month-wise calling seva (${new Date().getFullYear()})`}
        icon={PhoneCall}
        months={charts.monthlyCalling || []}
        accent="sky"
        onOpen={canCalling ? () => onNavigate('calling-care') : undefined}
      />
    </div>
  );
}
