import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Loader2,
  Navigation,
  Package,
  Search,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../api';
import { useToast } from '../Toast';
import { useConfirm } from '../ConfirmModal';
import DateTripsChart from './DateTripsChart';

function formatKm(meters) {
  return `${((Number(meters) || 0) / 1000).toFixed(1)} km`;
}

function formatDuration(seconds) {
  const s = Number(seconds) || 0;
  if (s <= 0) return '0 min';
  const mins = Math.max(1, Math.round(s / 60));
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

function formatDateTime(ts) {
  if (!ts) return '—';
  const dt = new Date(ts);
  if (Number.isNaN(dt.getTime())) return String(ts);
  return dt.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function tripBadge(status) {
  if (status === 'Completed') return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  if (status === 'In Progress') return 'bg-blue-50 text-blue-700 ring-blue-200';
  return 'bg-amber-50 text-amber-800 ring-amber-200';
}

function memberBadge(status) {
  if (status === 'Delivered') return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  if (status === 'Not Delivered') return 'bg-rose-50 text-rose-700 ring-rose-200';
  return 'bg-amber-50 text-amber-800 ring-amber-200';
}

export default function LotDeliveryHistory({ onOpenAutoTrip }) {
  const toast = useToast();
  const confirm = useConfirm();

  const [lots, setLots] = useState([]);
  const [dailySummary, setDailySummary] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const [busyId, setBusyId] = useState(null);

  const loadLotHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/smart-delivery/trips/lot-history');
      const nextLots = res.lots || [];
      setLots(nextLots);
      setDailySummary(res.dailySummary || []);
      if (nextLots[0]?.id) {
        setExpandedIds(new Set([nextLots[0].id]));
      }
    } catch (err) {
      toast.error(err.message || 'Failed to load lot-wise delivery history');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadLotHistory();
  }, [loadLotHistory]);

  const filteredLots = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lots.filter((lot) => {
      if (selectedDate && lot.trip_date_str !== selectedDate) return false;
      if (statusFilter !== 'all' && lot.status !== statusFilter) return false;
      if (!q) return true;
      const inHeader = [lot.trip_code, lot.trip_name, lot.trip_date_str]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
      if (inHeader) return true;
      return (lot.members || []).some((m) =>
        [m.devotee_name, m.phone, m.address, m.city, m.parcel_code]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
    });
  }, [lots, selectedDate, statusFilter, search]);

  const toggleExpand = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleOpenLotAutoTrip = async (lot) => {
    setBusyId(`open-${lot.id}`);
    try {
      const res = await apiRequest(`/api/smart-delivery/trips/${lot.id}/open-session`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (res?.sessionPayload) {
        onOpenAutoTrip?.(res.sessionPayload);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to open lot in Auto Trip');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteLot = async (lot) => {
    const ok = await confirm({
      title: `Delete Delivery Lot ${lot.trip_code || lot.trip_name}?`,
      message:
        'Delete this delivery lot record from Smart Delivery? Original records in Parcel Care and Devotee Directory will NOT be affected.',
      confirmText: 'Delete Lot',
      variant: 'danger',
    });
    if (!ok) return;

    setBusyId(`del-${lot.id}`);
    try {
      await apiRequest(`/api/smart-delivery/trips/${lot.id}`, { method: 'DELETE' });
      toast.info(`Deleted lot ${lot.trip_code || lot.trip_name}.`);
      await loadLotHistory();
    } catch (err) {
      toast.error(err.message || 'Failed to delete lot');
    } finally {
      setBusyId(null);
    }
  };

  const exportLotCsv = (lot) => {
    const header = [
      'Lot Code',
      'Lot Name',
      'Trip Date',
      'Seq',
      'Devotee Name',
      'Phone',
      'Address',
      'City',
      'Delivery Status',
      'Delivered At',
      'Notes',
    ];
    const rows = (lot.members || []).map((m) => [
      `"${String(lot.trip_code || '').replace(/"/g, '""')}"`,
      `"${String(lot.trip_name || '').replace(/"/g, '""')}"`,
      lot.trip_date_str || '',
      m.sequence_order || '',
      `"${String(m.devotee_name || '').replace(/"/g, '""')}"`,
      `"${String(m.phone || '').replace(/"/g, '""')}"`,
      `"${String(m.address || '').replace(/"/g, '""')}"`,
      `"${String(m.city || '').replace(/"/g, '""')}"`,
      m.delivery_status || 'Pending',
      m.delivered_at ? formatDateTime(m.delivered_at) : '',
      `"${String(m.delivery_notes || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${lot.trip_code || `lot-${lot.id}`}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-3xl bg-white py-16 text-xs text-slate-500 shadow-sm ring-1 ring-slate-200/80">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-600" />
        Loading Lot-wise Delivery History &amp; Date Chart...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Date-wise Trips & Delivery Chart */}
      <DateTripsChart
        dailySummary={dailySummary}
        selectedDate={selectedDate}
        onSelectDate={(d) => setSelectedDate(d)}
        onSelectTrip={(tripId) => {
          setExpandedIds((prev) => new Set([...prev, tripId]));
        }}
        title="Date-wise Trips & Delivery Lots Chart"
      />

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search lot code, trip name, devotee..."
              className="w-full rounded-xl border border-slate-300 py-1.5 pr-3 pl-8 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>

          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:outline-none"
          />

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">All Lot Statuses</option>
            <option value="Planned">Planned</option>
            <option value="In Progress">In Progress</option>
            <option value="Completed">Completed</option>
          </select>
        </div>

        <span className="text-xs font-bold text-slate-600">
          {filteredLots.length} Delivery Lot(s)
        </span>
      </div>

      {/* Lot-by-Lot History Cards */}
      {filteredLots.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-200 bg-white py-12 text-center text-xs text-slate-500">
          No delivery lots match the selected date or filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredLots.map((lot) => {
            const expanded = expandedIds.has(lot.id);
            const total = Number(lot.member_count ?? lot.total_devotees ?? 0);
            const delivered = Number(lot.delivered_count || 0);
            return (
              <div
                key={lot.id}
                className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200/80"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 px-5 py-3.5">
                  <button
                    type="button"
                    onClick={() => toggleExpand(lot.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
                      {expanded ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-white px-2 py-0.5 font-mono text-[11px] font-extrabold text-indigo-800 ring-1 ring-indigo-200">
                          {lot.trip_code || `LOT-${lot.id}`}
                        </span>
                        <span className="truncate text-sm font-extrabold text-slate-900">
                          {lot.trip_name}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${tripBadge(
                            lot.status
                          )}`}
                        >
                          {lot.status}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                        <span>
                          Date: <strong>{lot.trip_date_str}</strong>
                        </span>
                        <span>
                          Delivered: <strong className="text-emerald-700">{delivered}</strong> /{' '}
                          <strong>{total}</strong>
                        </span>
                        <span>
                          Route: <strong>{formatKm(lot.total_distance_m)}</strong> ·{' '}
                          <strong>{formatDuration(lot.total_duration_s)}</strong>
                        </span>
                      </div>
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {onOpenAutoTrip && (
                      <button
                        type="button"
                        disabled={busyId === `open-${lot.id}`}
                        onClick={() => handleOpenLotAutoTrip(lot)}
                        className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        {busyId === `open-${lot.id}` ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Navigation className="h-3 w-3" />
                        )}
                        Open Auto Trip
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => exportLotCsv(lot)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3 w-3" />
                      CSV
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `del-${lot.id}`}
                      onClick={() => handleDeleteLot(lot)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3 w-3" />
                      Delete
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="overflow-x-auto border-t border-slate-100 px-5 py-3">
                    {(lot.members || []).length === 0 ? (
                      <div className="py-4 text-center text-xs text-slate-400">
                        <Package className="mx-auto mb-1 h-5 w-5" />
                        No devotees recorded inside this lot.
                      </div>
                    ) : (
                      <table className="w-full min-w-[680px] text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                            <th className="py-2 pr-3">Seq</th>
                            <th className="py-2 pr-3">Devotee</th>
                            <th className="py-2 pr-3">Phone</th>
                            <th className="py-2 pr-3">Address</th>
                            <th className="py-2 pr-3">Status</th>
                            <th className="py-2 pr-3">Delivered At</th>
                            <th className="py-2">Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {lot.members.map((m, idx) => (
                            <tr key={m.id} className="hover:bg-slate-50/70">
                              <td className="py-2.5 pr-3 font-mono font-bold text-slate-500">
                                #{m.sequence_order || idx + 1}
                              </td>
                              <td className="py-2.5 pr-3">
                                <div className="font-bold text-slate-900">{m.devotee_name}</div>
                                {m.parcel_code && (
                                  <div className="font-mono text-[10px] text-slate-400">
                                    {m.parcel_code}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 pr-3 whitespace-nowrap text-slate-600">
                                {m.phone || '—'}
                              </td>
                              <td className="max-w-[230px] py-2.5 pr-3 text-slate-600">
                                {m.address}
                                {m.city ? `, ${m.city}` : ''}
                              </td>
                              <td className="py-2.5 pr-3">
                                <span
                                  className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${memberBadge(
                                    m.delivery_status
                                  )}`}
                                >
                                  {m.delivery_status}
                                </span>
                              </td>
                              <td className="py-2.5 pr-3 whitespace-nowrap text-slate-600">
                                {m.delivered_at ? formatDateTime(m.delivered_at) : '—'}
                              </td>
                              <td className="py-2.5 text-slate-500">{m.delivery_notes || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
