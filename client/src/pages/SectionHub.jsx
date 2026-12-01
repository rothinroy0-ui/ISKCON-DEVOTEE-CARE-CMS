import React, { Suspense, useEffect, useState } from 'react';
import PageSkeleton from '../components/PageSkeleton';
import { hasPermission } from '../utils/permissions';

const COLOR_STYLES = {
  indigo: {
    active: 'border-indigo-600 bg-gradient-to-r from-indigo-600 to-indigo-700 text-white shadow-md',
    idle: 'border-indigo-200/80 bg-indigo-50/70 text-indigo-800 hover:bg-indigo-100/80',
    iconActive: 'bg-white/20 text-white',
    iconIdle: 'bg-white text-indigo-600 shadow-2xs',
  },
  amber: {
    active: 'border-amber-500 bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-md',
    idle: 'border-amber-200/80 bg-amber-50/70 text-amber-900 hover:bg-amber-100/80',
    iconActive: 'bg-white/20 text-white',
    iconIdle: 'bg-white text-amber-600 shadow-2xs',
  },
  rose: {
    active: 'border-rose-600 bg-gradient-to-r from-rose-600 to-pink-600 text-white shadow-md',
    idle: 'border-rose-200/80 bg-rose-50/70 text-rose-800 hover:bg-rose-100/80',
    iconActive: 'bg-white/20 text-white',
    iconIdle: 'bg-white text-rose-600 shadow-2xs',
  },
  orange: {
    active: 'border-orange-600 bg-gradient-to-r from-orange-600 to-red-500 text-white shadow-md',
    idle: 'border-orange-200/80 bg-orange-50/70 text-orange-900 hover:bg-orange-100/80',
    iconActive: 'bg-white/20 text-white',
    iconIdle: 'bg-white text-orange-600 shadow-2xs',
  },
  emerald: {
    active: 'border-emerald-600 bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md',
    idle: 'border-emerald-200/80 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100/80',
    iconActive: 'bg-white/20 text-white',
    iconIdle: 'bg-white text-emerald-600 shadow-2xs',
  },
  sky: {
    active: 'border-sky-600 bg-gradient-to-r from-sky-600 to-blue-600 text-white shadow-md',
    idle: 'border-sky-200/80 bg-sky-50/70 text-sky-800 hover:bg-sky-100/80',
    iconActive: 'bg-white/20 text-white',
    iconIdle: 'bg-white text-sky-600 shadow-2xs',
  },
  teal: {
    active: 'border-teal-600 bg-gradient-to-r from-teal-600 to-cyan-600 text-white shadow-md',
    idle: 'border-teal-200/80 bg-teal-50/70 text-teal-800 hover:bg-teal-100/80',
    iconActive: 'bg-white/20 text-white',
    iconIdle: 'bg-white text-teal-600 shadow-2xs',
  },
  purple: {
    active: 'border-purple-600 bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white shadow-md',
    idle: 'border-purple-200/80 bg-purple-50/70 text-purple-800 hover:bg-purple-100/80',
    iconActive: 'bg-white/20 text-white',
    iconIdle: 'bg-white text-purple-600 shadow-2xs',
  },
};

export default function SectionHub({
  user,
  title,
  subtitle,
  items = [],
  initialTab,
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

  if (allowedItems.length === 0) return null;

  return (
    <div className="space-y-5">
      {title && (
        <div>
          <h1 className="text-xl font-bold text-slate-900">{title}</h1>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
      )}
      {/* Colorful Top Sub-Section Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
        {allowedItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const palette = COLOR_STYLES[item.color] || COLOR_STYLES.indigo;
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

      {/* Active Sub-Page Content */}
      <Suspense fallback={<PageSkeleton />}>{renderTab(activeTab)}</Suspense>
    </div>
  );
}
