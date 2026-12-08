import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  MapPin,
  Phone,
  CheckSquare,
  Square,
  ChevronLeft,
  ChevronRight,
  Route as RouteIcon,
  Loader2,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Clock,
  XCircle,
  X,
} from 'lucide-react';
import { apiRequest } from '../../api';
import { useToast } from '../Toast';
import { useConfirm } from '../ConfirmModal';
import LocationFixModal from './LocationFixModal';
import TripSchedulerModal from './TripSchedulerModal';

function statusBadge(status) {
  if (status === 'Delivered') return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  if (status === 'Not Delivered') return 'bg-rose-50 text-rose-700 ring-rose-200';
  return 'bg-amber-50 text-amber-800 ring-amber-200';
}

function formatDate(ts) {
  if (!ts) return '—';
  const dt = new Date(ts);
  if (Number.isNaN(dt.getTime())) return String(ts);
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function SmartDeliveryDashboard({ onTripCreated, onOpenTrip }) {
  const toast = useToast();
  const confirm = useConfirm();

  const [transfers, setTransfers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [cityFilter, setCityFilter] = useState('all');
  const [pinFilter, setPinFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [deletingBulk, setDeletingBulk] = useState(false);

  // Create New Trip Wizard Modal
  const [createOpen, setCreateOpen] = useState(false);

  // Location fix modal
  const [fixingRecord, setFixingRecord] = useState(null);

  const loadTransfers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/smart-delivery/transfers');
      setTransfers(res.transfers || []);
    } catch (err) {
      toast.error(err.message || 'Failed to load transferred devotees');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadTransfers();
  }, [loadTransfers]);

  const cities = useMemo(() => {
    const set = new Set();
    for (const t of transfers) {
      if (t.city && t.city.trim()) set.add(t.city.trim());
    }
    return Array.from(set).sort();
  }, [transfers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transfers.filter((t) => {
      if (statusFilter !== 'all' && t.delivery_status !== statusFilter) return false;
      if (cityFilter !== 'all' && (t.city || '').trim() !== cityFilter) return false;
      const hasCoords =
        Number.isFinite(Number(t.latitude)) &&
        Number.isFinite(Number(t.longitude)) &&
        !(Number(t.latitude) === 0 && Number(t.longitude) === 0);
      if (pinFilter === 'pinned' && !hasCoords) return false;
      if (pinFilter === 'needs_pin' && hasCoords) return false;

      if (!q) return true;
      return [
        t.devotee_name,
        t.phone,
        t.address,
        t.city,
        t.area,
        t.pin_code,
        t.parcel_code,
        t.devotee_code,
        t.parcel_category,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [transfers, search, statusFilter, cityFilter, pinFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, cityFilter, pinFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, safePage, pageSize]);

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((r) => selectedIds.has(r.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((r) => r.id)));
    }
  };

  const toggleOne = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedIdsArray = useMemo(() => Array.from(selectedIds), [selectedIds]);

  const handleOpenCreateTrip = () => {
    setCreateOpen(true);
  };

  const handleTripScheduled = async (payload) => {
    setCreateOpen(false);
    setSelectedIds(new Set());
    await loadTransfers();
    onTripCreated?.(payload);
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const ok = await confirm({
      title: `Delete ${ids.length} Transferred Devotee(s)?`,
      message: `Remove ${ids.length} selected devotee(s) from the Smart Delivery queue? Original records in Parcel Care and the Devotee Directory will remain untouched.`,
      confirmText: `Delete (${ids.length})`,
      variant: 'danger',
    });
    if (!ok) return;
    setDeletingBulk(true);
    try {
      const res = await apiRequest('/api/smart-delivery/transfers/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      });
      toast.info(`Deleted ${res.deletedCount || ids.length} record(s) from Smart Delivery.`);
      setSelectedIds(new Set());
      await loadTransfers();
    } catch (err) {
      toast.error(err.message || 'Failed to delete selected records');
    } finally {
      setDeletingBulk(false);
    }
  };

  const handleRemoveTransfer = async (record) => {
    const ok = await confirm({
      title: 'Remove from Smart Delivery?',
      message: `Remove ${record.devotee_name} from the Smart Delivery transferred list? Original records in Local Seva and the Devotee Directory will remain untouched.`,
      confirmText: 'Remove',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/smart-delivery/transfers/${record.id}`, {
        method: 'DELETE',
      });
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(record.id);
        return next;
      });
      toast.info(`Removed ${record.devotee_name} from Smart Delivery.`);
      await loadTransfers();
    } catch (err) {
      toast.error(err.message || 'Failed to remove record');
    }
  };

  const handleSaveLocation = async (coordsPayload) => {
    if (!fixingRecord) return;
    await apiRequest(`/api/smart-delivery/transfers/${fixingRecord.id}`, {
      method: 'PATCH',
      body: JSON.stringify(coordsPayload),
    });
    toast.success(`Updated location pin for ${fixingRecord.devotee_name}.`);
    await loadTransfers();
  };

  const pendingCount = transfers.filter((t) => t.delivery_status === 'Pending').length;
  const deliveredCount = transfers.filter((t) => t.delivery_status === 'Delivered').length;
  const notDeliveredCount = transfers.filter((t) => t.delivery_status === 'Not Delivered').length;

  return (
    <div className="space-y-4">
      {/* Top Action & Summary Header */}
      <div className="flex flex-col justify-between gap-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-extrabold text-slate-900">
            Transferred Devotees — Smart Delivery Queue ({transfers.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Devotees sent from Parcel Care appear here. Select devotees and click{' '}
            <strong>Create Auto Trip</strong> to load them into Live Delivery &amp; Map with all route settings, or delete unwanted entries.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] font-bold">
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-800 ring-1 ring-amber-200">
              <Clock className="h-3 w-3" /> Pending: {pendingCount}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700 ring-1 ring-emerald-200">
              <CheckCircle2 className="h-3 w-3" /> Delivered: {deliveredCount}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-rose-700 ring-1 ring-rose-200">
              <XCircle className="h-3 w-3" /> Not Delivered: {notDeliveredCount}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.size > 0 && (
            <button
              type="button"
              disabled={deletingBulk}
              onClick={handleBulkDelete}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
            >
              {deletingBulk ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              Delete Selected ({selectedIds.size})
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenCreateTrip}
            className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-extrabold shadow-md transition ${
              selectedIds.size > 0
                ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-blue-500/25 hover:opacity-95'
                : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            <Plus className="h-4 w-4" />
            Create Auto Trip{selectedIds.size > 0 ? ` (${selectedIds.size} selected)` : ''}
          </button>
        </div>
      </div>

      {/* Search, Filters & Selection Controls */}
      <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
              <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, phone, address, city, code..."
                className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-xs focus:border-blue-500 focus:outline-none"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Delivered">Delivered</option>
              <option value="Not Delivered">Not Delivered</option>
            </select>

            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">All Cities</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={pinFilter}
              onChange={(e) => setPinFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">All Locations</option>
              <option value="pinned">Has Coordinates</option>
              <option value="needs_pin">Needs Map Pin</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleSelectAllFiltered}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              {allFilteredSelected ? (
                <CheckSquare className="h-3.5 w-3.5 text-blue-600" />
              ) : (
                <Square className="h-3.5 w-3.5 text-slate-400" />
              )}
              {allFilteredSelected ? 'Deselect All' : `Select All (${filtered.length})`}
            </button>
          </div>
        </div>

        {/* Responsive Table */}
        <div className="mt-4 overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-500">
              <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-600" />
              Loading transferred devotees...
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 py-12 text-center text-xs text-slate-500">
              {transfers.length === 0 ? (
                <>
                  No devotees sent yet. Go to{' '}
                  <strong>Parcel Care → Local Seva / All Parcels</strong>, select devotees, and click{' '}
                  <strong>Send to Smart Delivery</strong>.
                </>
              ) : (
                'No matching devotees for the current search/filter.'
              )}
            </div>
          ) : (
            <table className="w-full min-w-[860px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase text-slate-500">
                  <th className="w-10 px-3 py-3">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      aria-label="Select all devotees"
                    />
                  </th>
                  <th className="w-12 px-2 py-3">S.No</th>
                  <th className="px-3 py-3">Devotee Name</th>
                  <th className="px-3 py-3">Phone</th>
                  <th className="px-3 py-3">Complete Address</th>
                  <th className="px-3 py-3">City</th>
                  <th className="px-3 py-3">Delivery Info</th>
                  <th className="px-3 py-3">Transfer Date &amp; Status</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageRows.map((row, idx) => {
                  const checked = selectedIds.has(row.id);
                  const serial = (safePage - 1) * pageSize + idx + 1;
                  const hasCoords =
                    Number.isFinite(Number(row.latitude)) &&
                    Number.isFinite(Number(row.longitude)) &&
                    !(Number(row.latitude) === 0 && Number(row.longitude) === 0);

                  return (
                    <tr
                      key={row.id}
                      className={`transition ${
                        checked ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleOne(row.id)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600"
                          aria-label={`Select ${row.devotee_name}`}
                        />
                      </td>
                      <td className="px-2 py-3 font-mono font-bold text-slate-500">
                        {serial}
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-extrabold text-slate-900">
                          {row.devotee_name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] font-mono text-slate-400">
                          {row.devotee_code && <span>{row.devotee_code}</span>}
                          {row.parcel_code && <span>· {row.parcel_code}</span>}
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {row.phone ? (
                          <a
                            href={`tel:${String(row.phone).replace(/\D/g, '')}`}
                            className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
                          >
                            <Phone className="h-3 w-3" />
                            {row.phone}
                          </a>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="max-w-[240px] px-3 py-3 text-slate-700">
                        <div>{row.address}</div>
                        {(row.area || row.pin_code) && (
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {[row.area, row.sub_area, row.pin_code]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 font-medium text-slate-700">
                        {row.city || '—'}
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-semibold text-slate-800">
                          {row.parcel_category || 'Home Delivery'}
                        </div>
                        {row.occasion && (
                          <div className="text-[11px] text-slate-500">{row.occasion}</div>
                        )}
                        {row.delivery_notes && (
                          <div className="mt-0.5 max-w-[180px] truncate text-[11px] text-slate-500">
                            {row.delivery_notes}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setFixingRecord(row)}
                          className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${
                            hasCoords
                              ? 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100'
                              : 'bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100'
                          }`}
                        >
                          <MapPin className="h-2.5 w-2.5" />
                          {hasCoords ? 'Pinned (Edit)' : 'Needs Map Pin'}
                        </button>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="text-[11px] text-slate-500">
                          {formatDate(row.transferred_at)}
                        </div>
                        <span
                          className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${statusBadge(
                            row.delivery_status
                          )}`}
                        >
                          {row.delivery_status}
                        </span>
                        {row.trip_code && (
                          <button
                            type="button"
                            onClick={() => onOpenTrip?.(row.trip_id)}
                            className="mt-1 block text-[10px] font-bold text-indigo-600 hover:underline"
                          >
                            {row.trip_code}
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveTransfer(row)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                          title="Remove from Smart Delivery queue"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination */}
        {filtered.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <div>
              Showing <strong>{(safePage - 1) * pageSize + 1}</strong>–
              <strong>{Math.min(safePage * pageSize, filtered.length)}</strong> of{' '}
              <strong>{filtered.length}</strong> devotee(s)
            </div>
            <div className="flex items-center gap-2">
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold"
              >
                {[15, 25, 50, 100].map((sz) => (
                  <option key={sz} value={sz}>
                    {sz} / page
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 font-bold hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <span className="font-bold">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 font-bold hover:bg-slate-50 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 2-Step Trip Scheduling & Route Preview Modal */}
      <TripSchedulerModal
        open={createOpen}
        initialTransfers={transfers}
        initialSelectedIds={selectedIdsArray}
        onClose={() => setCreateOpen(false)}
        onTripScheduled={handleTripScheduled}
        onTransfersUpdated={loadTransfers}
      />

      {/* Manual Coordinate Correction Modal */}
      <LocationFixModal
        open={Boolean(fixingRecord)}
        record={fixingRecord}
        onClose={() => setFixingRecord(null)}
        onSave={handleSaveLocation}
      />
    </div>
  );
}
