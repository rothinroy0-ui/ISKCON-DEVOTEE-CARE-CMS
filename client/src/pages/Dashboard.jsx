import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  Cake,
  Heart,
  Package,
  PhoneCall,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../api';
import PageSkeleton from '../components/PageSkeleton';
import { hasPermission, hasAnyParcelPermission } from '../utils/permissions';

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
      const [execRes, parcelRes] = await Promise.allSettled([
        apiRequest('/api/analytics/executive-dashboard', { cache: false }),
        apiRequest(`/api/analytics/monthly-parcels?year=${parcelYear}`, { cache: false }),
      ]);
      if (execRes.status === 'fulfilled') setExec(execRes.value);
      if (parcelRes.status === 'fulfilled') setParcelData(parcelRes.value);
    } catch (err) {
      console.error(err);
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

  return (
    <div className="space-y-5">
      {/* Simple Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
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
                  <p className="text-[11px] font-semibold opacity-80">{item.label}</p>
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
