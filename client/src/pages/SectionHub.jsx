import React, { Suspense, useEffect, useState } from 'react';
import PageSkeleton from '../components/PageSkeleton';
import { hasPermission } from '../utils/permissions';

const COLOR_STYLES = {
  indigo: {
    active: 'border-indigo-600 bg-indigo-50/80 text-indigo-950 ring-2 ring-indigo-600 shadow-sm',
    idle: 'border-slate-200 border-l-4 border-l-indigo-500 bg-white text-slate-800 hover:bg-indigo-50/30',
    iconActive: 'bg-indigo-100 text-indigo-700',
    iconIdle: 'bg-indigo-50 text-indigo-600',
  },
  amber: {
    active: 'border-amber-600 bg-amber-50/80 text-amber-950 ring-2 ring-amber-600 shadow-sm',
    idle: 'border-slate-200 border-l-4 border-l-amber-500 bg-white text-slate-800 hover:bg-amber-50/30',
    iconActive: 'bg-amber-100 text-amber-700',
    iconIdle: 'bg-amber-50 text-amber-600',
  },
  rose: {
    active: 'border-rose-600 bg-rose-50/80 text-rose-950 ring-2 ring-rose-600 shadow-sm',
    idle: 'border-slate-200 border-l-4 border-l-rose-500 bg-white text-slate-800 hover:bg-rose-50/30',
    iconActive: 'bg-rose-100 text-rose-700',
    iconIdle: 'bg-rose-50 text-rose-600',
  },
  orange: {
    active: 'border-orange-600 bg-orange-50/80 text-orange-950 ring-2 ring-orange-600 shadow-sm',
    idle: 'border-slate-200 border-l-4 border-l-orange-500 bg-white text-slate-800 hover:bg-orange-50/30',
    iconActive: 'bg-orange-100 text-orange-700',
    iconIdle: 'bg-orange-50 text-orange-600',
  },
  emerald: {
    active: 'border-emerald-600 bg-emerald-50/80 text-emerald-950 ring-2 ring-emerald-600 shadow-sm',
    idle: 'border-slate-200 border-l-4 border-l-emerald-500 bg-white text-slate-800 hover:bg-emerald-50/30',
    iconActive: 'bg-emerald-100 text-emerald-700',
    iconIdle: 'bg-emerald-50 text-emerald-600',
  },
  sky: {
    active: 'border-sky-600 bg-sky-50/80 text-sky-950 ring-2 ring-sky-600 shadow-sm',
    idle: 'border-slate-200 border-l-4 border-l-sky-500 bg-white text-slate-800 hover:bg-sky-50/30',
    iconActive: 'bg-sky-100 text-sky-700',
    iconIdle: 'bg-sky-50 text-sky-600',
  },
  teal: {
    active: 'border-teal-600 bg-teal-50/80 text-teal-950 ring-2 ring-teal-600 shadow-sm',
    idle: 'border-slate-200 border-l-4 border-l-teal-500 bg-white text-slate-800 hover:bg-teal-50/30',
    iconActive: 'bg-teal-100 text-teal-700',
    iconIdle: 'bg-teal-50 text-teal-600',
  },
  purple: {
    active: 'border-purple-600 bg-purple-50/80 text-purple-950 ring-2 ring-purple-600 shadow-sm',
    idle: 'border-slate-200 border-l-4 border-l-purple-500 bg-white text-slate-800 hover:bg-purple-50/30',
    iconActive: 'bg-purple-100 text-purple-700',
    iconIdle: 'bg-purple-50 text-purple-600',
  },
};

export default function SectionHub({
  user,
  title,
  subtitle,
  items = [],
  initialTab,
  onTabChange,
  renderTab,
}) {
  const allowedItems = items.filter((item) => hasPermission(user, item.perm));
  const [activeTab, setActiveTab] = useState(() => {
    if (initialTab && allowedItems.some((i) => i.id === initialTab)) {
      return initialTab;
    }
    return allowedItems[0]?.id || '';
  });

  useEffect(() => {
    if (initialTab && allowedItems.some((i) => i.id === initialTab)) {
      setActiveTab(initialTab);
    } else if (!allowedItems.some((i) => i.id === activeTab) && allowedItems[0]) {
      setActiveTab(allowedItems[0].id);
    }
  }, [initialTab, allowedItems.length]);

  const selectTab = (tabId) => {
    setActiveTab(tabId);
    onTabChange?.(tabId);
  };

  if (allowedItems.length === 0) return null;

  return (
    <div className="space-y-5">
      {title && (
        <div>
          <h1 className="text-xl font-bold text-slate-900">{title}</h1>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
      )}
      {/* Colorful Top Sub-Section Cards (or large open header when user has a single Seva) */}
      {allowedItems.length === 1 && allowedItems[0].quote ? (
        <div className="py-1">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              {allowedItems[0].label}
            </h2>
            {allowedItems[0].subtitle && (
              <span className="text-xs font-bold uppercase tracking-widest text-indigo-700">
                · {allowedItems[0].subtitle}
              </span>
            )}
          </div>
          <p className="mt-1 text-base font-semibold italic text-slate-600 sm:text-lg">
            “{allowedItems[0].quote}”
          </p>
        </div>
      ) : (
        <div
          className={
            allowedItems.some((i) => i.quote)
              ? 'grid grid-cols-1 gap-4 sm:grid-cols-3'
              : 'grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7'
          }
        >
        {allowedItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const palette = COLOR_STYLES[item.color] || COLOR_STYLES.indigo;
          if (item.quote) {
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`group flex flex-col justify-between gap-2.5 rounded-3xl border p-5 text-left transition-all active:scale-[0.98] ${
                  active ? `${palette.active} shadow-lg` : `${palette.idle} shadow-sm`
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-extrabold tracking-tight">{item.label}</p>
                    {item.subtitle && (
                      <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        {item.subtitle}
                      </p>
                    )}
                  </div>
                  <span
                    className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl transition ${
                      active ? palette.iconActive : palette.iconIdle
                    }`}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                </div>
                <p className="border-t border-slate-200/80 pt-2.5 text-sm font-bold italic leading-snug text-slate-700">
                  “{item.quote}”
                </p>
              </button>
            );
          }
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`group flex items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-left transition active:scale-95 ${
                active ? palette.active : palette.idle
              }`}
            >
              <span
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition ${
                  active ? palette.iconActive : palette.iconIdle
                }`}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 truncate text-xs font-bold leading-tight">
                {item.label}
              </span>
            </button>
          );
        })}
        </div>
      )}

      {/* Active Sub-Page Content */}
      <Suspense fallback={<PageSkeleton />}>{renderTab(activeTab)}</Suspense>
    </div>
  );
}
