import React, { useMemo } from 'react';
import { Calendar, BarChart3, X } from 'lucide-react';

function formatShortDate(iso) {
  if (!iso) return '—';
  const dt = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatKm(meters) {
  return `${((Number(meters) || 0) / 1000).toFixed(1)} km`;
}

export default function DateTripsChart({
  dailySummary = [],
  selectedDate = '',
  onSelectDate,
  onSelectTrip,
  title = 'Date-wise Trips & Delivery Chart',
}) {
  const maxStops = useMemo(() => {
    const vals = dailySummary.map((d) => Number(d.total_devotees) || 0);
    return Math.max(1, ...vals);
  }, [dailySummary]);

  const totals = useMemo(
    () =>
      dailySummary.reduce(
        (acc, d) => {
          acc.lots += Number(d.trip_count) || 0;
          acc.devotees += Number(d.total_devotees) || 0;
          acc.delivered += Number(d.delivered_count) || 0;
          acc.distanceM += Number(d.total_distance_m) || 0;
          return acc;
        },
        { lots: 0, devotees: 0, delivered: 0, distanceM: 0 }
      ),
    [dailySummary]
  );

  if (dailySummary.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
        No scheduled trips or delivery lots yet. Select devotees in <strong>Transferred Devotees</strong> and click <strong>Create Auto Trip</strong> to start tracking by date and lot.
      </div>
    );
  }

  return (
    <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <BarChart3 className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">{title}</h3>
            <p className="text-[11px] text-slate-500">
              {dailySummary.length} active date(s) · {totals.lots} Trip Lot(s) · {totals.delivered}/
              {totals.devotees} delivered · {formatKm(totals.distanceM)} total
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1.5 text-emerald-700">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Delivered
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-800">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
            Pending
          </span>
          <span className="inline-flex items-center gap-1.5 text-rose-700">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
            Not Delivered
          </span>
          {selectedDate && onSelectDate && (
            <button
              type="button"
              onClick={() => onSelectDate('')}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-slate-800"
            >
              <X className="h-3 w-3" />
              Show All Dates
            </button>
          )}
        </div>
      </div>

      {/* Interactive Stacked Bar Chart by Date */}
      <div className="space-y-2.5">
        {dailySummary.map((day) => {
          const isSelected = selectedDate === day.date;
          const total = Number(day.total_devotees) || 0;
          const delPct = Math.round(((Number(day.delivered_count) || 0) / maxStops) * 100);
          const pendPct = Math.round(((Number(day.pending_count) || 0) / maxStops) * 100);
          const failPct = Math.round(((Number(day.not_delivered_count) || 0) / maxStops) * 100);

          return (
            <div
              key={day.date}
              className={`rounded-2xl border p-3 transition ${
                isSelected
                  ? 'border-blue-500 bg-blue-50/50 ring-2 ring-blue-500/20'
                  : 'border-slate-200/80 bg-slate-50/50 hover:bg-slate-50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => onSelectDate?.(isSelected ? '' : day.date)}
                  className="inline-flex items-center gap-2 text-left font-extrabold text-slate-900 hover:text-blue-700"
                >
                  <Calendar className="h-3.5 w-3.5 text-blue-600" />
                  <span>{formatShortDate(day.date)}</span>
                  <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                    {day.trip_count} {day.trip_count === 1 ? 'Trip Lot' : 'Trip Lots'}
                  </span>
                </button>

                <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-600">
                  <span className="text-emerald-700">{day.delivered_count} delivered</span>
                  <span>/ {total} devotees</span>
                  <span className="text-blue-700">{formatKm(day.total_distance_m)}</span>
                </div>
              </div>

              {/* Stacked Bar */}
              <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-slate-200/80">
                {delPct > 0 && (
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${delPct}%` }}
                    title={`Delivered: ${day.delivered_count}`}
                  />
                )}
                {pendPct > 0 && (
                  <div
                    className="h-full bg-amber-400 transition-all"
                    style={{ width: `${pendPct}%` }}
                    title={`Pending: ${day.pending_count}`}
                  />
                )}
                {failPct > 0 && (
                  <div
                    className="h-full bg-rose-500 transition-all"
                    style={{ width: `${failPct}%` }}
                    title={`Not Delivered: ${day.not_delivered_count}`}
                  />
                )}
              </div>

              {/* Exact Trips / Lots created on this date */}
              {Array.isArray(day.trips) && day.trips.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {day.trips.map((tr) => (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => onSelectTrip?.(tr.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-blue-50 hover:text-blue-700"
                    >
                      <span className="font-mono font-bold text-indigo-700">
                        {tr.trip_code || `#${tr.id}`}
                      </span>
                      <span className="max-w-[160px] truncate">{tr.trip_name}</span>
                      <span className="text-[10px] text-slate-500">
                        ({tr.delivered_count}/{tr.member_count})
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
