import React, { Suspense, useEffect, useState } from 'react';
import PageSkeleton from '../components/PageSkeleton';
import { hasPermission } from '../utils/permissions';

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
      {/* Compact Top Sub-Section Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {allowedItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`group flex items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-left transition ${
                active
                  ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                  : 'border-slate-200/80 bg-white text-slate-700 shadow-2xs hover:border-indigo-200 hover:bg-indigo-50/40'
              }`}
            >
              <span
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition ${
                  active
                    ? 'bg-white/20 text-white'
                    : 'bg-indigo-50 text-indigo-600 group-hover:bg-indigo-100'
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
