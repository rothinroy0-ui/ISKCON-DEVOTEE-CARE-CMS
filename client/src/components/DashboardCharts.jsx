import React from 'react';
import { TrendingUp, PhoneCall, Package } from 'lucide-react';

function DonutRing({ segments, total, darkMode, onSegmentClick, centerLabel }) {
  const size = 140;
  const stroke = 18;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="relative flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={darkMode ? '#1e293b' : '#f1f5f9'}
          strokeWidth={stroke}
        />
        {total > 0 &&
          segments.map((seg) => {
            if (!seg.value) return null;
            const dash = (seg.value / total) * circumference;
            const currentOffset = offset;
            offset += dash;
            return (
              <circle
                key={seg.key}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={seg.hex}
                strokeWidth={stroke}
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-currentOffset}
                className="cursor-pointer transition-opacity hover:opacity-80"
                onClick={() => onSegmentClick?.(seg)}
              >
                <title>{`${seg.label}: ${seg.value}`}</title>
              </circle>
            );
          })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className={`text-xl font-extrabold ${darkMode ? 'text-white' : 'text-slate-900'}`}>
          {total}
        </span>
        <span className={`text-[10px] font-semibold uppercase tracking-wider ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
          {centerLabel}
        </span>
      </div>
    </div>
  );
}

export function DevoteeGrowthChart({
  series = [],
  range,
  from,
  to,
  onRangeChange,
  onFromChange,
  onToChange,
  onBarClick,
  darkMode,
  cardCls,
}) {
  const maxVal = Math.max(1, ...series.map((s) => s.total || 0));

  return (
    <div className={`flex flex-col justify-between rounded-2xl p-5 shadow-sm ring-1 ${cardCls}`}>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={`rounded-xl p-2 ${darkMode ? 'bg-indigo-500/20 text-indigo-300' : 'bg-indigo-50 text-indigo-600'}`}>
              <TrendingUp className="h-4 w-4" />
            </span>
            <div>
              <h3 className={`text-sm font-bold ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                Devotee Growth
              </h3>
              <p className={`text-[11px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Registrations trend (click bar to open)
              </p>
            </div>
          </div>
          <select
            value={range}
            onChange={(e) => onRangeChange(e.target.value)}
            className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold focus:outline-none ${
              darkMode
                ? 'border-slate-700 bg-slate-800 text-slate-200'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <option value="7d">7 Days</option>
            <option value="30d">30 Days</option>
            <option value="this_month">This Month</option>
            <option value="last_month">Last Month</option>
            <option value="this_year">This Year</option>
            <option value="custom">Custom Date</option>
          </select>
        </div>

        {range === 'custom' && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={from}
              onChange={(e) => onFromChange(e.target.value)}
              className={`rounded-lg border px-2 py-1 text-xs ${
                darkMode ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-white text-slate-700'
              }`}
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              value={to}
              onChange={(e) => onToChange(e.target.value)}
              className={`rounded-lg border px-2 py-1 text-xs ${
                darkMode ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-white text-slate-700'
              }`}
            />
          </div>
        )}
      </div>

      {series.length === 0 ? (
        <div className={`my-8 rounded-xl border border-dashed py-10 text-center text-xs ${darkMode ? 'border-slate-700 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
          No registration records found for this date range.
        </div>
      ) : (
        <div className="mt-5 flex h-44 items-end gap-2 overflow-x-auto pb-1">
          {series.map((pt) => {
            const pct = Math.max(8, Math.round(((pt.total || 0) / maxVal) * 100));
            return (
              <button
                key={pt.label}
                type="button"
                onClick={() => onBarClick?.(pt)}
                className="group flex min-w-[36px] flex-1 flex-col items-center gap-1.5 text-center"
                title={`${pt.label}: ${pt.total} registration(s) (${pt.approved || 0} approved, ${pt.pending || 0} pending)`}
              >
                <span className={`text-[10px] font-bold ${darkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                  {pt.total}
                </span>
                <div className="flex h-28 w-full items-end justify-center">
                  <div
                    className="w-full max-w-[28px] rounded-t-lg bg-gradient-to-t from-indigo-600 to-sky-400 transition-all group-hover:from-indigo-500 group-hover:to-sky-300"
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <span className={`truncate text-[10px] font-medium ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {pt.label}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function CallingPerformanceChart({
  data,
  category,
  staff,
  from,
  to,
  staffOptions = [],
  onCategoryChange,
  onStaffChange,
  onFromChange,
  onToChange,
  onSegmentClick,
  darkMode,
  cardCls,
}) {
  const perf = data || { completed: 0, pending: 0, callback: 0, notAnswered: 0 };
  const segments = [
    { key: 'completed', label: 'Completed', value: perf.completed || 0, hex: '#10b981', dot: 'bg-emerald-500' },
    { key: 'pending', label: 'Pending', value: perf.pending || 0, hex: '#3b82f6', dot: 'bg-blue-500' },
    { key: 'callback', label: 'Callback', value: perf.callback || 0, hex: '#8b5cf6', dot: 'bg-violet-500' },
    { key: 'notAnswered', label: 'Not Answered', value: perf.notAnswered || 0, hex: '#64748b', dot: 'bg-slate-500' },
  ];
  const total = segments.reduce((s, x) => s + x.value, 0);

  return (
    <div className={`flex flex-col justify-between rounded-2xl p-5 shadow-sm ring-1 ${cardCls}`}>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={`rounded-xl p-2 ${darkMode ? 'bg-sky-500/20 text-sky-300' : 'bg-sky-50 text-sky-600'}`}>
              <PhoneCall className="h-4 w-4" />
            </span>
            <div>
              <h3 className={`text-sm font-bold ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                Calling Seva Performance
              </h3>
              <p className={`text-[11px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Click any status to open Calling Seva
              </p>
            </div>
          </div>
          <select
            value={category}
            onChange={(e) => onCategoryChange(e.target.value)}
            className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold focus:outline-none ${
              darkMode ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <option value="all">All Categories</option>
            <option value="sambandha">Sambandha Seva</option>
            <option value="prasthana">Prasadam Prasthana</option>
            <option value="prapti">Prasadam Prapti</option>
          </select>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {staffOptions.length > 0 && (
            <select
              value={staff}
              onChange={(e) => onStaffChange(e.target.value)}
              className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                darkMode ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <option value="">All Staff</option>
              {staffOptions.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          )}
          <input
            type="date"
            value={from}
            onChange={(e) => onFromChange(e.target.value)}
            className={`rounded-lg border px-2 py-1 text-[11px] ${
              darkMode ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-white text-slate-700'
            }`}
          />
          <input
            type="date"
            value={to}
            onChange={(e) => onToChange(e.target.value)}
            className={`rounded-lg border px-2 py-1 text-[11px] ${
              darkMode ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-white text-slate-700'
            }`}
          />
        </div>
      </div>

      {total === 0 ? (
        <div className={`my-8 rounded-xl border border-dashed py-10 text-center text-xs ${darkMode ? 'border-slate-700 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
          No calling records found for these filters.
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <DonutRing
            segments={segments}
            total={total}
            darkMode={darkMode}
            centerLabel="Calls"
            onSegmentClick={onSegmentClick}
          />
          <div className="min-w-[150px] flex-1 space-y-2">
            {segments.map((seg) => (
              <button
                key={seg.key}
                type="button"
                onClick={() => onSegmentClick?.(seg)}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs transition ${
                  darkMode ? 'hover:bg-slate-800' : 'hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-2 font-semibold">
                  <span className={`h-2.5 w-2.5 rounded-full ${seg.dot}`} />
                  {seg.label}
                </span>
                <span className="font-bold">{seg.value}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function ParcelPerformanceChart({
  data,
  method,
  from,
  to,
  onMethodChange,
  onFromChange,
  onToChange,
  onSegmentClick,
  darkMode,
  cardCls,
}) {
  if (!data) {
    return (
      <div className={`flex items-center justify-center rounded-2xl p-5 text-xs shadow-sm ring-1 ${cardCls}`}>
        Parcel analytics are restricted to authorized roles.
      </div>
    );
  }
  const segments = [
    { key: 'pending', label: 'Pending', value: data.pending || 0, hex: '#6366f1', dot: 'bg-indigo-500' },
    { key: 'dispatched', label: 'Dispatched', value: data.dispatched || 0, hex: '#0ea5e9', dot: 'bg-sky-500' },
    { key: 'in_transit', label: 'In Transit', value: data.in_transit || 0, hex: '#8b5cf6', dot: 'bg-violet-500' },
    { key: 'delivered', label: 'Delivered', value: data.delivered || 0, hex: '#10b981', dot: 'bg-emerald-500' },
    { key: 'returned', label: 'Returned', value: data.returned || 0, hex: '#ef4444', dot: 'bg-rose-500' },
  ];
  const total = segments.reduce((s, x) => s + x.value, 0);

  return (
    <div className={`flex flex-col justify-between rounded-2xl p-5 shadow-sm ring-1 ${cardCls}`}>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={`rounded-xl p-2 ${darkMode ? 'bg-emerald-500/20 text-emerald-300' : 'bg-emerald-50 text-emerald-600'}`}>
              <Package className="h-4 w-4" />
            </span>
            <div>
              <h3 className={`text-sm font-bold ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                Parcel Performance
              </h3>
              <p className={`text-[11px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Click any status to open Parcel Care
              </p>
            </div>
          </div>
          <select
            value={method}
            onChange={(e) => onMethodChange(e.target.value)}
            className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold focus:outline-none ${
              darkMode ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <option value="all">All Methods</option>
            <option value="self_delivery">Local Delivery</option>
            <option value="delhivery">Courier</option>
          </select>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={from}
            onChange={(e) => onFromChange(e.target.value)}
            className={`rounded-lg border px-2 py-1 text-[11px] ${
              darkMode ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-white text-slate-700'
            }`}
          />
          <input
            type="date"
            value={to}
            onChange={(e) => onToChange(e.target.value)}
            className={`rounded-lg border px-2 py-1 text-[11px] ${
              darkMode ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-white text-slate-700'
            }`}
          />
        </div>
      </div>

      {total === 0 ? (
        <div className={`my-8 rounded-xl border border-dashed py-10 text-center text-xs ${darkMode ? 'border-slate-700 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
          No parcel records found for these filters.
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <DonutRing
            segments={segments}
            total={total}
            darkMode={darkMode}
            centerLabel="Parcels"
            onSegmentClick={onSegmentClick}
          />
          <div className="min-w-[150px] flex-1 space-y-1.5">
            {segments.map((seg) => (
              <button
                key={seg.key}
                type="button"
                onClick={() => onSegmentClick?.(seg)}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs transition ${
                  darkMode ? 'hover:bg-slate-800' : 'hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-2 font-semibold">
                  <span className={`h-2.5 w-2.5 rounded-full ${seg.dot}`} />
                  {seg.label}
                </span>
                <span className="font-bold">{seg.value}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
