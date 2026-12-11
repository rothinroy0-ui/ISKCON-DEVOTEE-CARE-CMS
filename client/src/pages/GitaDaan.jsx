import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  HeartHandshake,
  IndianRupee,
  Loader2,
  MessageCircle,
  Pencil,
  Plus,
  QrCode,
  Search,
  Settings,
  Share2,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';
import { hasPermission } from '../utils/permissions';
import GitaDaanStorefront from '../components/gitaDaan/GitaDaanStorefront';
import { QrCodeGraphic } from '../components/gitaDaan/UpiQrCard';
import {
  buildGitaDaanWhatsAppUrl,
  downloadGitaDaanReceiptPdf,
  exportGitaDaanExcel,
  exportGitaDaanLedgerPdf,
} from '../utils/gitaDaanReceipt';

const STATUS_BADGES = {
  Verified: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  'Pending Verification': 'bg-amber-50 text-amber-800 ring-amber-200',
  Cancelled: 'bg-rose-50 text-rose-800 ring-rose-200',
};

export default function GitaDaan({ user }) {
  const toast = useToast();
  const confirm = useConfirm();
  const canManage = hasPermission(user, 'gita_daan_manage');
  const canSearchDevotees = hasPermission(user, 'devotees');

  const [activeTab, setActiveTab] = useState('collect'); // 'collect' | 'ledger' | 'settings'
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState({});
  const [items, setItems] = useState([]);
  const [donations, setDonations] = useState([]);
  const [summary, setSummary] = useState({});
  const [languageBreakdown, setLanguageBreakdown] = useState([]);

  // Ledger filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modeFilter, setModeFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [updatingId, setUpdatingId] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Share Modal
  const [shareOpen, setShareOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Settings form
  const [configForm, setConfigForm] = useState({});
  const [savingConfig, setSavingConfig] = useState(false);

  // Item Add/Edit modal
  const [itemModal, setItemModal] = useState(null);
  const [savingItem, setSavingItem] = useState(false);

  const publicUrl = useMemo(() => {
    if (typeof window === 'undefined') return '/donate/gita-daan';
    return `${window.location.origin}/donate/gita-daan`;
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (modeFilter !== 'all') qs.set('mode', modeFilter);
      if (sourceFilter !== 'all') qs.set('source', sourceFilter);
      const res = await apiRequest(`/api/gita-daan/overview?${qs.toString()}`, { cache: false });
      setConfig(res.config || {});
      setConfigForm(res.config || {});
      setItems(res.items || []);
      setDonations(res.donations || []);
      const visibleIds = new Set((res.donations || []).map((d) => d.id));
      setSelectedIds((prev) => prev.filter((id) => visibleIds.has(id)));
      setSummary(res.summary || {});
      setLanguageBreakdown(res.languageBreakdown || []);
    } catch (err) {
      toast.error(err.message || 'Failed to load Gita Daan data');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, modeFilter, sourceFilter, toast]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadOverview();
    }, 180);
    return () => clearTimeout(t);
  }, [loadOverview]);

  const handleCopyPublicLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopiedLink(true);
      toast.success('Public Gita Daan link copied!');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error('Could not copy link');
    }
  };

  const handleStatusChange = async (donation, nextStatus) => {
    setUpdatingId(donation.id);
    try {
      const res = await apiRequest(`/api/gita-daan/donations/${donation.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ payment_status: nextStatus }),
      });
      if (nextStatus === 'Verified') {
        const wa = res?.whatsappNotification;
        if (wa?.autoSent) {
          toast.success(`${donation.receipt_no} approved & receipt sent via WhatsApp!`);
        } else {
          toast.success(`${donation.receipt_no} approved! Click WhatsApp button to send receipt.`);
          if (wa?.waUrl) {
            window.open(wa.waUrl, '_blank', 'noopener,noreferrer');
          }
        }
      } else {
        toast.success(`${donation.receipt_no} marked as ${nextStatus}`);
      }
      loadOverview();
    } catch (err) {
      toast.error(err.message || 'Failed to update status');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleSendWhatsAppReceipt = async (donation) => {
    setUpdatingId(donation.id);
    try {
      const res = await apiRequest(`/api/gita-daan/donations/${donation.id}/send-whatsapp`, {
        method: 'POST',
      });
      const wa = res?.whatsappNotification;
      if (wa?.autoSent) {
        toast.success(`Receipt sent to ${donation.donor_name} via WhatsApp!`);
      } else if (wa?.waUrl) {
        toast.success(`Opening WhatsApp receipt for ${donation.donor_name}...`);
        window.open(wa.waUrl, '_blank', 'noopener,noreferrer');
      }
      loadOverview();
    } catch (err) {
      toast.error(err.message || 'Failed to send WhatsApp receipt');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteDonation = async (donation) => {
    const ok = await confirm({
      title: 'Delete Gita Daan Record?',
      message: `Are you sure you want to permanently delete ${donation.receipt_no} (${donation.donor_name}, ₹${donation.total_amount})?`,
      confirmText: 'Delete Record',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/gita-daan/donations/${donation.id}`, { method: 'DELETE' });
      toast.success('Donation record deleted');
      setSelectedIds((prev) => prev.filter((id) => id !== donation.id));
      loadOverview();
    } catch (err) {
      toast.error(err.message || 'Failed to delete record');
    }
  };

  const selectedDonations = useMemo(() => {
    const set = new Set(selectedIds);
    return donations.filter((d) => set.has(d.id));
  }, [donations, selectedIds]);

  const allVisibleSelected =
    donations.length > 0 && selectedDonations.length === donations.length;

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(donations.map((d) => d.id));
    }
  };

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkDelete = async () => {
    if (selectedDonations.length === 0 || bulkDeleting) return;
    const ok = await confirm({
      title: `Delete ${selectedDonations.length} Gita Daan Records?`,
      message: `This will permanently delete ${selectedDonations.length} selected donation record${selectedDonations.length === 1 ? '' : 's'} from the ledger.`,
      confirmText: `Delete ${selectedDonations.length} Selected`,
      variant: 'danger',
    });
    if (!ok) return;
    setBulkDeleting(true);
    try {
      const res = await apiRequest('/api/gita-daan/donations/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedDonations.map((d) => d.id) }),
      });
      toast.success(`Deleted ${res.deletedCount || selectedDonations.length} donation records`);
      setSelectedIds([]);
      loadOverview();
    } catch (err) {
      toast.error(err.message || 'Failed to delete selected records');
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleExportPdf = () => {
    const list = selectedDonations.length > 0 ? selectedDonations : donations;
    if (list.length === 0) return;
    const sub =
      selectedDonations.length > 0
        ? `Selected Gita Daan Records (${list.length})`
        : `Filtered Gita Daan Ledger (${list.length})`;
    exportGitaDaanLedgerPdf(list, config, { subtitle: sub });
  };

  const handleExportExcel = () => {
    const list = selectedDonations.length > 0 ? selectedDonations : donations;
    if (list.length === 0) return;
    exportGitaDaanExcel(list);
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await apiRequest('/api/gita-daan/config', {
        method: 'PUT',
        body: JSON.stringify(configForm),
      });
      setConfig(res.config);
      toast.success('Gita Daan settings & UPI configuration saved!');
    } catch (err) {
      toast.error(err.message || 'Failed to save settings');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveItem = async (e) => {
    e.preventDefault();
    if (!itemModal) return;
    setSavingItem(true);
    try {
      const payload = {
        ...itemModal,
        amount: Number(itemModal.amount),
        gita_count: Number(itemModal.gita_count || 1),
        sort_order: Number(itemModal.sort_order || 100),
      };
      if (itemModal.id) {
        await apiRequest(`/api/gita-daan/items/${itemModal.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        toast.success('Gita item updated!');
      } else {
        await apiRequest('/api/gita-daan/items', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast.success('New Gita item added!');
      }
      setItemModal(null);
      loadOverview();
    } catch (err) {
      toast.error(err.message || 'Failed to save Gita item');
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteItem = async (item) => {
    const ok = await confirm({
      title: 'Delete Catalog Item?',
      message: `Remove "${item.title}" from the Gita Daan catalog? Existing donation records remain unaffected.`,
      confirmText: 'Delete Item',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/gita-daan/items/${item.id}`, { method: 'DELETE' });
      toast.success('Item removed');
      loadOverview();
    } catch (err) {
      toast.error(err.message || 'Failed to remove item');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-3xl border border-amber-200 bg-gradient-to-br from-orange-50 via-amber-50/70 to-white p-5 shadow-xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-orange-600 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                <BookOpen className="h-3 w-3" />
                Gita Daan Seva
              </span>
              {config.eventDate && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                  {config.eventDate}
                </span>
              )}
              {!config.upiId && canManage && (
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800 hover:bg-rose-200"
                >
                  ⚠ Set Temple UPI ID
                </button>
              )}
            </div>
            <h1 className="mt-1.5 text-xl font-extrabold text-slate-900 sm:text-2xl">
              {config.campaignTitle || 'Bhagavad-gita Daan'}
            </h1>
            <p className="mt-0.5 text-xs text-slate-600">
              Collect Bhagavad-gita sponsorships, share the public donation link, verify UPI receipts & export reports.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyPublicLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-xs font-bold text-amber-900 shadow-xs hover:bg-amber-50"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedLink ? 'Link Copied' : 'Copy Public Link'}
            </button>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100"
            >
              <QrCode className="h-3.5 w-3.5" />
              Share QR
            </button>
            <a
              href="/donate/gita-daan"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:from-orange-700 hover:to-amber-700"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open Public Page
            </a>
          </div>
        </div>

        {/* Summary KPI Strip (Verified only in accounting) */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-amber-200/80 bg-white p-3.5">
            <p className="text-[11px] font-bold uppercase text-slate-500">Total Collected</p>
            <p className="mt-1 text-xl font-extrabold text-orange-700">
              ₹{Number(summary.verified_amount || 0).toLocaleString('en-IN')}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Verified donations only
            </p>
          </div>
          <div className="rounded-2xl border border-amber-200/80 bg-white p-3.5">
            <p className="text-[11px] font-bold uppercase text-slate-500">Gitas Sponsored</p>
            <p className="mt-1 text-xl font-extrabold text-emerald-700">
              {Number(summary.verified_gitas || 0).toLocaleString('en-IN')}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Verified copies only
            </p>
          </div>
          <div className="rounded-2xl border border-amber-200/80 bg-white p-3.5">
            <p className="text-[11px] font-bold uppercase text-slate-500">Verified Donors</p>
            <p className="mt-1 text-xl font-extrabold text-indigo-700">
              {Number(summary.verified_count || 0)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Approved receipts issued
            </p>
          </div>
          <div className="rounded-2xl border border-amber-200/80 bg-white p-3.5">
            <p className="text-[11px] font-bold uppercase text-slate-500">Pending Verification</p>
            <p className="mt-1 text-xl font-extrabold text-amber-700">
              {Number(summary.pending_count || 0)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              ₹{Number(summary.pending_amount || 0).toLocaleString('en-IN')} not in accounting
            </p>
          </div>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('collect')}
          className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold ring-1 transition ${
            activeTab === 'collect'
              ? 'bg-orange-600 text-white ring-orange-600 shadow-sm'
              : 'bg-white text-slate-700 ring-slate-200 hover:bg-amber-50'
          }`}
        >
          <HeartHandshake className="h-4 w-4" />
          Collect Gita Daan
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('ledger')}
          className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold ring-1 transition ${
            activeTab === 'ledger'
              ? 'bg-orange-600 text-white ring-orange-600 shadow-sm'
              : 'bg-white text-slate-700 ring-slate-200 hover:bg-amber-50'
          }`}
        >
          <IndianRupee className="h-4 w-4" />
          Donations Ledger
          {Number(summary.pending_count || 0) > 0 && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
              {summary.pending_count} pending
            </span>
          )}
        </button>

        {canManage && (
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold ring-1 transition ${
              activeTab === 'settings'
                ? 'bg-orange-600 text-white ring-orange-600 shadow-sm'
                : 'bg-white text-slate-700 ring-slate-200 hover:bg-amber-50'
            }`}
          >
            <Settings className="h-4 w-4" />
            Catalog & UPI Settings
          </button>
        )}
      </div>

      {/* TAB 1: Collect Donation */}
      {activeTab === 'collect' && (
        <GitaDaanStorefront
          mode="cms"
          config={config}
          items={items}
          canSearchDevotees={canSearchDevotees}
          onSuccess={() => loadOverview()}
        />
      )}

      {/* TAB 2: Donations Ledger */}
      {activeTab === 'ledger' && (
        <div className="space-y-4">
          {/* Language Breakdown */}
          {languageBreakdown.length > 0 && (
            <div className="rounded-2xl border border-amber-200/80 bg-white p-4 shadow-xs">
              <p className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Sponsored Gitas Breakdown
              </p>
              <div className="flex flex-wrap gap-2">
                {languageBreakdown.map((b) => (
                  <div
                    key={b.language}
                    className="rounded-xl border border-amber-200 bg-amber-50/50 px-3 py-1.5 text-xs"
                  >
                    <span className="font-bold text-slate-800">{b.language}:</span>{' '}
                    <span className="font-extrabold text-orange-700">{b.copies} copies</span>{' '}
                    <span className="text-slate-500">
                      (₹{Number(b.amount || 0).toLocaleString('en-IN')})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Filters */}
          <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-1 flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search receipt, name, phone, UTR..."
                  className="w-full rounded-xl border border-slate-200 py-2 pr-3 pl-8 text-xs focus:border-orange-500 focus:outline-none"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <option value="all">All Statuses</option>
                <option value="Verified">Verified</option>
                <option value="Pending Verification">Pending Verification</option>
                <option value="Cancelled">Cancelled</option>
              </select>

              <select
                value={modeFilter}
                onChange={(e) => setModeFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <option value="all">All Payment Modes</option>
                <option value="UPI">UPI</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Cash">Cash</option>
              </select>

              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <option value="all">All Sources</option>
                <option value="public">Public Link</option>
                <option value="cms">CMS Counter</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={donations.length === 0}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-rose-700 disabled:opacity-50"
              >
                <FileText className="h-3.5 w-3.5" />
                {selectedDonations.length > 0
                  ? `Export PDF (${selectedDonations.length} selected)`
                  : `Export PDF (${donations.length})`}
              </button>

              <button
                type="button"
                onClick={handleExportExcel}
                disabled={donations.length === 0}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {selectedDonations.length > 0
                  ? `Export Excel (${selectedDonations.length} selected)`
                  : `Export Excel (${donations.length})`}
              </button>
            </div>
          </div>

          {/* Selection Action Bar */}
          {selectedDonations.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-300 bg-gradient-to-r from-orange-50 via-amber-50 to-white px-4 py-2.5 shadow-xs">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="rounded-full bg-orange-600 px-2.5 py-0.5 font-extrabold text-white">
                  {selectedDonations.length} selected
                </span>
                <span className="font-bold text-slate-700">
                  ₹
                  {selectedDonations
                    .reduce((sum, d) => sum + Number(d.total_amount || 0), 0)
                    .toLocaleString('en-IN')}{' '}
                  ·{' '}
                  {selectedDonations.reduce((sum, d) => sum + Number(d.total_gitas || 0), 0)}{' '}
                  Gitas
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="font-bold text-slate-500 underline hover:text-slate-800"
                >
                  Clear selection
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50"
                >
                  <FileText className="h-3.5 w-3.5" />
                  PDF ({selectedDonations.length})
                </button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Excel ({selectedDonations.length})
                </button>
                {canManage && (
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={handleBulkDelete}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-rose-700 disabled:opacity-50"
                  >
                    {bulkDeleting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    Delete Selected ({selectedDonations.length})
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="w-10 px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAll}
                        aria-label="Select all donations"
                        className="h-4 w-4 cursor-pointer rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                      />
                    </th>
                    <th className="w-14 px-2 py-3 text-center">S.No</th>
                    <th className="px-4 py-3">Receipt & Date</th>
                    <th className="px-4 py-3">Donor Details</th>
                    <th className="px-4 py-3">Gita Offerings</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Payment / UTR</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                        Loading Gita Daan ledger...
                      </td>
                    </tr>
                  ) : donations.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                        No Gita Daan donations recorded matching these filters yet.
                      </td>
                    </tr>
                  ) : (
                    donations.map((d, index) => {
                      const itemsArr = Array.isArray(d.items_json) ? d.items_json : [];
                      const isSelected = selectedIds.includes(d.id);
                      return (
                        <tr
                          key={d.id}
                          className={
                            isSelected ? 'bg-orange-50/70' : 'hover:bg-amber-50/30'
                          }
                        >
                          <td className="px-3 py-3 text-center align-top">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectOne(d.id)}
                              aria-label={`Select ${d.receipt_no || d.donor_name}`}
                              className="mt-0.5 h-4 w-4 cursor-pointer rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                            />
                          </td>
                          <td className="px-2 py-3 text-center align-top font-mono font-bold text-slate-500">
                            {index + 1}
                          </td>
                          <td className="px-4 py-3 align-top">
                            <p className="font-mono font-extrabold text-orange-800">
                              {d.receipt_no}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {d.created_at
                                ? new Date(d.created_at).toLocaleDateString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric',
                                    timeZone: 'Asia/Kolkata',
                                  })
                                : ''}
                            </p>
                            <span
                              className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                d.source === 'public'
                                  ? 'bg-indigo-50 text-indigo-700'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {d.source === 'public' ? 'Public Link' : 'CMS'}
                            </span>
                          </td>

                          <td className="px-4 py-3 align-top">
                            <p className="font-bold text-slate-900">{d.donor_name}</p>
                            <p className="font-mono text-[11px] text-slate-600">{d.donor_phone}</p>
                            {d.donor_city && (
                              <p className="text-[11px] text-slate-500">{d.donor_city}</p>
                            )}
                            {d.preferred_language && (
                              <p className="mt-0.5 text-[11px] font-semibold text-orange-700">
                                Lang: {d.preferred_language}
                              </p>
                            )}
                            {d.sankalpa_purpose && (
                              <p className="mt-0.5 text-[11px] italic text-slate-500">
                                “{d.sankalpa_purpose}”
                              </p>
                            )}
                          </td>

                          <td className="px-4 py-3 align-top">
                            <p className="font-bold text-emerald-800">
                              {d.total_gitas || 0} Bhagavad-gitas
                            </p>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {itemsArr.map((it, idx) => (
                                <span
                                  key={idx}
                                  className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 ring-1 ring-amber-200"
                                >
                                  {it.title}
                                  {it.category === 'pack' && it.language ? ` (${it.language})` : ''} × {it.quantity}
                                </span>
                              ))}
                              {Number(d.custom_amount) > 0 && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                                  Custom: ₹{Number(d.custom_amount).toLocaleString('en-IN')}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-4 py-3 text-right align-top">
                            <p className="text-sm font-extrabold text-slate-900">
                              ₹{Number(d.total_amount || 0).toLocaleString('en-IN')}
                            </p>
                          </td>

                          <td className="px-4 py-3 align-top">
                            <p className="font-bold text-slate-800">{d.payment_mode}</p>
                            {d.transaction_ref && (
                              <p className="mt-0.5 font-mono text-[11px] text-slate-600">
                                Ref: {d.transaction_ref}
                              </p>
                            )}
                            {d.collected_by_name && (
                              <p className="mt-0.5 text-[10px] text-slate-400">
                                By {d.collected_by_name}
                              </p>
                            )}
                          </td>

                          <td className="px-4 py-3 align-top">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${
                                STATUS_BADGES[d.payment_status] || 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {d.payment_status}
                            </span>
                            {d.verified_by_name && d.payment_status === 'Verified' && (
                              <p className="mt-1 text-[10px] text-slate-400">
                                Verified by {d.verified_by_name}
                              </p>
                            )}
                          </td>

                          <td className="px-4 py-3 text-right align-top">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {d.payment_status === 'Pending Verification' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={updatingId === d.id}
                                    onClick={() => handleStatusChange(d, 'Verified')}
                                    title="Verify Payment"
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                                  >
                                    <CheckCircle2 className="h-3 w-3" />
                                    Verify
                                  </button>
                                  <button
                                    type="button"
                                    disabled={updatingId === d.id}
                                    onClick={() => handleStatusChange(d, 'Cancelled')}
                                    title="Cancel"
                                    className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
                                  >
                                    <XCircle className="h-3 w-3" />
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() => downloadGitaDaanReceiptPdf(d, config)}
                                title="Download PDF Receipt"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                              >
                                <Download className="h-3 w-3" />
                                PDF
                              </button>

                              <button
                                type="button"
                                disabled={updatingId === d.id}
                                onClick={() => handleSendWhatsAppReceipt(d)}
                                title={d.receipt_sent ? 'Resend WhatsApp Receipt' : 'Send WhatsApp Receipt'}
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold ring-1 ${
                                  d.receipt_sent
                                    ? 'bg-emerald-600 text-white ring-emerald-600 hover:bg-emerald-700'
                                    : 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100'
                                }`}
                              >
                                <MessageCircle className="h-3 w-3" />
                                {d.receipt_sent ? 'Sent' : 'WA'}
                              </button>

                              {canManage && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDonation(d)}
                                  title="Delete record"
                                  className="inline-flex items-center rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Catalog & UPI Settings */}
      {activeTab === 'settings' && canManage && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Campaign & UPI Settings */}
          <form
            onSubmit={handleSaveConfig}
            className="space-y-4 rounded-2xl border border-amber-200 bg-white p-5 shadow-xs lg:col-span-5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Campaign & UPI Payment Setup
                </h2>
                <p className="text-xs text-slate-500">
                  Used on both the CMS counter and the public donation link.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  Temple / Organization Name
                </label>
                <input
                  type="text"
                  value={configForm.templeName || ''}
                  onChange={(e) => setConfigForm((p) => ({ ...p, templeName: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  Campaign Heading
                </label>
                <input
                  type="text"
                  value={configForm.campaignTitle || ''}
                  onChange={(e) => setConfigForm((p) => ({ ...p, campaignTitle: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  Campaign Subtitle / Description
                </label>
                <textarea
                  rows={2}
                  value={configForm.campaignSubtitle || ''}
                  onChange={(e) =>
                    setConfigForm((p) => ({ ...p, campaignSubtitle: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Event Date Label
                  </label>
                  <input
                    type="text"
                    value={configForm.eventDate || ''}
                    onChange={(e) => setConfigForm((p) => ({ ...p, eventDate: e.target.value }))}
                    placeholder="e.g. 20 December, 2026"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    80G URN / Registration (Optional)
                  </label>
                  <input
                    type="text"
                    value={configForm.urn80g || ''}
                    onChange={(e) => setConfigForm((p) => ({ ...p, urn80g: e.target.value }))}
                    placeholder="e.g. AAATI..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-2.5">
                <p className="text-xs font-extrabold text-emerald-900">
                  UPI QR Receiving Details
                </p>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Temple UPI ID (VPA)
                  </label>
                  <input
                    type="text"
                    value={configForm.upiId || ''}
                    onChange={(e) => setConfigForm((p) => ({ ...p, upiId: e.target.value }))}
                    placeholder="e.g. iskcondurgapur@sbi"
                    className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 font-mono text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Payee / Account Holder Name
                  </label>
                  <input
                    type="text"
                    value={configForm.upiPayeeName || ''}
                    onChange={(e) => setConfigForm((p) => ({ ...p, upiPayeeName: e.target.value }))}
                    placeholder="e.g. ISKCON Durgapur"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Bank Name</label>
                  <input
                    type="text"
                    value={configForm.bankName || ''}
                    onChange={(e) => setConfigForm((p) => ({ ...p, bankName: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Account No</label>
                  <input
                    type="text"
                    value={configForm.bankAccountNo || ''}
                    onChange={(e) =>
                      setConfigForm((p) => ({ ...p, bankAccountNo: e.target.value }))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">IFSC Code</label>
                  <input
                    type="text"
                    value={configForm.bankIfsc || ''}
                    onChange={(e) => setConfigForm((p) => ({ ...p, bankIfsc: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs uppercase"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={configForm.publicEnabled !== false}
                    onChange={(e) =>
                      setConfigForm((p) => ({ ...p, publicEnabled: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-slate-300 text-orange-600"
                  />
                  Enable Public Donation Page
                </label>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={configForm.allowCustomAmount !== false}
                    onChange={(e) =>
                      setConfigForm((p) => ({ ...p, allowCustomAmount: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-slate-300 text-orange-600"
                  />
                  Allow Custom Amount
                </label>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingConfig}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:from-orange-700 hover:to-amber-700 disabled:opacity-50"
            >
              {savingConfig && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Campaign & UPI Settings
            </button>
          </form>

          {/* Gita Items & Price Catalog Manager */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Gita Editions & Seva Packs ({items.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Edit prices, add new editions or packs, or toggle availability.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setItemModal({
                    title: '',
                    subtitle: '',
                    category: 'single',
                    language: 'Bengali',
                    gita_count: 1,
                    amount: 260,
                    badge: '',
                    sort_order: 150,
                    is_active: true,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Gita Item
              </button>
            </div>

            <div className="max-h-[580px] space-y-2 overflow-y-auto pr-1">
              {items.map((item) => (
                <div
                  key={item.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${
                    item.is_active ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-65'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-xs text-slate-900">{item.title}</span>
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                        {item.gita_count} {item.gita_count === 1 ? 'Copy' : 'Copies'}
                      </span>
                      {item.badge && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                          <Sparkles className="h-2.5 w-2.5" />
                          {item.badge}
                        </span>
                      )}
                      {!item.is_active && (
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                          Hidden
                        </span>
                      )}
                    </div>
                    {item.subtitle && (
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">{item.subtitle}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-extrabold text-orange-700">
                      ₹{Number(item.amount).toLocaleString('en-IN')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setItemModal({ ...item })}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"
                      title="Edit Item"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteItem(item)}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete Item"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Share Public Link QR Modal */}
      {shareOpen && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-amber-200 bg-white p-6 text-center shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Share2 className="h-4 w-4 text-orange-600" />
                <h3 className="text-base font-extrabold text-slate-900">
                  Share Public Gita Daan Link
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShareOpen(false)}
                className="rounded-full p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex flex-col items-center gap-3">
              <QrCodeGraphic value={publicUrl} size={200} />
              <p className="text-xs text-slate-600">
                Devotees can scan this QR code or open the link below to donate for Bhagavad-gita Daan without logging in.
              </p>
              <div className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2">
                <span className="flex-1 truncate font-mono text-[11px] text-slate-700">
                  {publicUrl}
                </span>
                <button
                  type="button"
                  onClick={handleCopyPublicLink}
                  className="shrink-0 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-700"
                >
                  {copiedLink ? 'Copied!' : 'Copy'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Item Modal */}
      {itemModal && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                {itemModal.id ? 'Edit Gita Daan Item' : 'Add Gita Daan Item'}
              </h3>
              <button
                type="button"
                onClick={() => setItemModal(null)}
                className="rounded-full p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Title *</label>
                <input
                  required
                  type="text"
                  value={itemModal.title}
                  onChange={(e) => setItemModal((p) => ({ ...p, title: e.target.value }))}
                  placeholder="e.g. Bhagavad Gita (Bengali)"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Subtitle</label>
                <input
                  type="text"
                  value={itemModal.subtitle || ''}
                  onChange={(e) => setItemModal((p) => ({ ...p, subtitle: e.target.value }))}
                  placeholder="Short description"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Category</label>
                  <select
                    value={itemModal.category}
                    onChange={(e) => setItemModal((p) => ({ ...p, category: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="single">Language Edition</option>
                    <option value="pack">Bundle Pack</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Language</label>
                  <input
                    type="text"
                    value={itemModal.language || ''}
                    onChange={(e) => setItemModal((p) => ({ ...p, language: e.target.value }))}
                    placeholder="e.g. Bengali / Multi-Language"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Price (INR ₹) *
                  </label>
                  <input
                    required
                    type="number"
                    min="1"
                    value={itemModal.amount}
                    onChange={(e) => setItemModal((p) => ({ ...p, amount: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Gita Copies Count *
                  </label>
                  <input
                    required
                    type="number"
                    min="1"
                    value={itemModal.gita_count}
                    onChange={(e) => setItemModal((p) => ({ ...p, gita_count: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Badge (Optional)
                  </label>
                  <input
                    type="text"
                    value={itemModal.badge || ''}
                    onChange={(e) => setItemModal((p) => ({ ...p, badge: e.target.value }))}
                    placeholder="e.g. Most Popular"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Sort Order</label>
                  <input
                    type="number"
                    value={itemModal.sort_order}
                    onChange={(e) => setItemModal((p) => ({ ...p, sort_order: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 pt-1 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={itemModal.is_active !== false}
                  onChange={(e) => setItemModal((p) => ({ ...p, is_active: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-orange-600"
                />
                Visible in donation storefront
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setItemModal(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingItem}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white hover:bg-orange-700 disabled:opacity-50"
                >
                  {savingItem && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save Item
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
