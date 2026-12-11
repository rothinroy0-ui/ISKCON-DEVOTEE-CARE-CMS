import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  HeartHandshake,
  Loader2,
  MessageCircle,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../../api';
import { useToast } from '../Toast';
import UpiQrCard from './UpiQrCard';
import {
  buildGitaDaanWhatsAppUrl,
  downloadGitaDaanReceiptPdf,
} from '../../utils/gitaDaanReceipt';

const LANGUAGE_OPTIONS = [
  'Bengali',
  'Hindi',
  'English',
  'Odia',
  'Mixed (All 4 Languages)',
];

const CUSTOM_PRESETS = [501, 1001, 2501, 5001];

const PUBLIC_RECEIPT_STORAGE_KEY = 'gita_daan_last_receipt_v1';

export default function GitaDaanStorefront({
  mode = 'public', // 'public' | 'cms'
  config = {},
  items = [],
  canSearchDevotees = false,
  externalReceipt = null,
  onClearExternalReceipt,
  onReceiptViewChange,
  onSuccess,
}) {
  const toast = useToast();

  const [categoryFilter, setCategoryFilter] = useState('all'); // 'all' | 'single' | 'pack'
  const [searchTerm, setSearchTerm] = useState('');
  const [cart, setCart] = useState({}); // { [itemId]: qty }
  const [packLanguages, setPackLanguages] = useState({}); // { [itemId]: 'Bengali' | ... }
  const [customAmount, setCustomAmount] = useState('');

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receiptDonation, setReceiptDonation] = useState(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [copiedStatusLink, setCopiedStatusLink] = useState(false);

  // Donor form
  const [form, setForm] = useState({
    devotee_id: null,
    donor_name: '',
    donor_phone: '',
    donor_email: '',
    donor_city: '',
    donor_pan: '',
    gotra: '',
    preferred_language: 'Bengali',
    payment_mode: mode === 'cms' ? 'UPI' : 'UPI',
    payment_status: mode === 'cms' ? 'Verified' : 'Pending Verification',
    transaction_ref: '',
    notes: '',
  });

  // Devotee search (CMS mode only)
  const [devoteeQuery, setDevoteeQuery] = useState('');
  const [devoteeMatches, setDevoteeMatches] = useState([]);
  const [searchingDevotee, setSearchingDevotee] = useState(false);
  const searchReqRef = useRef(0);

  useEffect(() => {
    if (mode !== 'cms' || !canSearchDevotees) return undefined;
    const q = devoteeQuery.trim();
    if (q.length < 2) {
      setDevoteeMatches([]);
      setSearchingDevotee(false);
      return undefined;
    }
    setSearchingDevotee(true);
    const reqId = searchReqRef.current + 1;
    searchReqRef.current = reqId;
    const timer = setTimeout(() => {
      apiRequest(`/api/devotees?search=${encodeURIComponent(q)}&limit=6`, { cache: true })
        .then((res) => {
          if (searchReqRef.current === reqId) setDevoteeMatches(res.devotees || []);
        })
        .catch(() => {
          if (searchReqRef.current === reqId) setDevoteeMatches([]);
        })
        .finally(() => {
          if (searchReqRef.current === reqId) setSearchingDevotee(false);
        });
    }, 280);
    return () => clearTimeout(timer);
  }, [devoteeQuery, mode, canSearchDevotees]);

  useEffect(() => {
    if (externalReceipt) {
      setReceiptDonation(externalReceipt);
    }
  }, [externalReceipt]);

  useEffect(() => {
    onReceiptViewChange?.(Boolean(receiptDonation));
  }, [receiptDonation, onReceiptViewChange]);

  // Restore receipt from URL (?receipt=...&phone=...) or sessionStorage while awaiting approval
  useEffect(() => {
    if (mode !== 'public' || receiptDonation) return;
    try {
      const sp = new URLSearchParams(window.location.search);
      const urlReceipt = sp.get('receipt');
      const urlPhone = sp.get('phone');
      const raw = sessionStorage.getItem(PUBLIC_RECEIPT_STORAGE_KEY);
      const saved = raw ? JSON.parse(raw) : null;
      const receiptNo = urlReceipt || saved?.receipt_no;
      const phone = urlPhone || saved?.donor_phone;
      if (receiptNo && phone) {
        apiRequest(
          `/api/gita-daan/public/status/${encodeURIComponent(receiptNo)}?phone=${encodeURIComponent(phone)}`,
          { cache: false }
        )
          .then((res) => {
            if (res?.donation) setReceiptDonation(res.donation);
          })
          .catch(() => {
            if (!urlReceipt) sessionStorage.removeItem(PUBLIC_RECEIPT_STORAGE_KEY);
          });
      }
    } catch {
      // ignore storage errors
    }
  }, [mode, receiptDonation]);

  const checkReceiptStatusNow = async (silent = false) => {
    if (!receiptDonation?.receipt_no || !receiptDonation?.donor_phone) return;
    if (!silent) setCheckingStatus(true);
    try {
      const res = await apiRequest(
        `/api/gita-daan/public/status/${encodeURIComponent(receiptDonation.receipt_no)}?phone=${encodeURIComponent(receiptDonation.donor_phone)}`,
        { cache: false }
      );
      if (res?.donation) {
        const wasPending = receiptDonation.payment_status !== 'Verified';
        setReceiptDonation(res.donation);
        if (wasPending && res.donation.payment_status === 'Verified') {
          toast.success('Payment is approved! Receipt is ready.');
          onSuccess?.(res.donation);
        }
      }
    } catch {
      if (!silent) toast.error('Unable to refresh status right now.');
    } finally {
      if (!silent) setCheckingStatus(false);
    }
  };

  // Auto-poll every 4s while payment is Pending Verification so approval appears instantly
  useEffect(() => {
    if (!receiptDonation || receiptDonation.payment_status !== 'Pending Verification') {
      return undefined;
    }
    const timer = setInterval(() => {
      checkReceiptStatusNow(true);
    }, 4000);
    return () => clearInterval(timer);
  }, [receiptDonation?.receipt_no, receiptDonation?.donor_phone, receiptDonation?.payment_status]);

  const activeItems = useMemo(
    () => items.filter((it) => it.is_active !== false),
    [items]
  );

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeItems.filter((it) => {
      if (categoryFilter !== 'all' && it.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        String(it.title || '').toLowerCase().includes(q) ||
        String(it.language || '').toLowerCase().includes(q) ||
        String(it.subtitle || '').toLowerCase().includes(q)
      );
    });
  }, [activeItems, categoryFilter, searchTerm]);

  const cartSummary = useMemo(() => {
    const lines = [];
    let itemsSubtotal = 0;
    let totalGitas = 0;
    let totalUnits = 0;

    for (const item of activeItems) {
      const qty = Number(cart[item.id] || 0);
      if (qty <= 0) continue;
      const lineTotal = Number(item.amount) * qty;
      const copies = Number(item.gita_count || 1) * qty;
      itemsSubtotal += lineTotal;
      totalGitas += copies;
      totalUnits += qty;
      lines.push({ item, quantity: qty, copies, lineTotal });
    }

    const customVal = Math.max(0, Math.round(Number(customAmount) || 0));
    const totalAmount = itemsSubtotal + customVal;
    return { lines, itemsSubtotal, customVal, totalGitas, totalUnits, totalAmount };
  }, [activeItems, cart, customAmount]);

  const setItemQty = (itemId, delta) => {
    setCart((prev) => {
      const nextQty = Math.max(0, Math.min(500, (prev[itemId] || 0) + delta));
      if (nextQty === 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: nextQty };
    });
  };

  const handleSelectDevotee = (d) => {
    setForm((prev) => ({
      ...prev,
      devotee_id: d.id,
      donor_name: d.initiated_name ? `${d.initiated_name} (${d.full_name})` : d.full_name || '',
      donor_phone: String(d.contact_no || d.whatsapp_no || '').replace(/\D/g, '').slice(-10),
      donor_city: d.town_city || '',
    }));
    setDevoteeQuery('');
    setDevoteeMatches([]);
    toast.success(`Filled details for ${d.full_name}`);
  };

  const resetAll = () => {
    try {
      sessionStorage.removeItem(PUBLIC_RECEIPT_STORAGE_KEY);
      if (mode === 'public' && typeof window !== 'undefined' && window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {
      // ignore
    }
    onClearExternalReceipt?.();
    setCart({});
    setCustomAmount('');
    setReceiptDonation(null);
    setCheckoutOpen(false);
    setForm({
      devotee_id: null,
      donor_name: '',
      donor_phone: '',
      donor_email: '',
      donor_city: '',
      donor_pan: '',
      gotra: '',
      preferred_language: 'Bengali',
      payment_mode: 'UPI',
      payment_status: mode === 'cms' ? 'Verified' : 'Pending Verification',
      transaction_ref: '',
      notes: '',
    });
  };

  const handleSubmitDonation = async (e) => {
    e.preventDefault();
    if (submitting) return;

    if (cartSummary.totalAmount <= 0) {
      toast.error('Please select at least one Bhagavad Gita or enter a donation amount.');
      return;
    }
    if (!form.donor_name.trim() || form.donor_name.trim().length < 2) {
      toast.error('Please enter donor full name.');
      return;
    }
    const phoneDigits = String(form.donor_phone || '').replace(/\D/g, '');
    if (phoneDigits.length < 10) {
      toast.error('Please enter a valid 10-digit WhatsApp number.');
      return;
    }
    if (
      mode === 'public' &&
      form.payment_mode !== 'Cash' &&
      (!form.transaction_ref.trim() || form.transaction_ref.trim().length < 4)
    ) {
      toast.error('Please enter your UPI / Bank Transaction Reference (UTR) after paying.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        ...form,
        items: cartSummary.lines.map((l) => ({
          itemId: l.item.id,
          quantity: l.quantity,
          ...(l.item.category === 'pack'
            ? { preferred_language: packLanguages[l.item.id] || form.preferred_language || 'Bengali' }
            : {}),
        })),
        custom_amount: cartSummary.customVal,
      };
      const endpoint =
        mode === 'public' ? '/api/gita-daan/public/donate' : '/api/gita-daan/donations';
      const res = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setCheckoutOpen(false);
      setReceiptDonation(res.donation);
      if (mode === 'public' && res.donation?.receipt_no && res.donation?.donor_phone) {
        try {
          sessionStorage.setItem(
            PUBLIC_RECEIPT_STORAGE_KEY,
            JSON.stringify({
              receipt_no: res.donation.receipt_no,
              donor_phone: res.donation.donor_phone,
            })
          );
          const phone10 = String(res.donation.donor_phone).replace(/\D/g, '').slice(-10);
          window.history.replaceState(
            {},
            '',
            `${window.location.pathname}?receipt=${encodeURIComponent(res.donation.receipt_no)}&phone=${encodeURIComponent(phone10)}`
          );
        } catch {
          // ignore
        }
      }
      toast.success(
        res.whatsappNotification?.autoSent
          ? 'Payment approved & receipt sent to WhatsApp!'
          : 'Hare Krishna! Gita Daan submitted successfully.'
      );
      onSuccess?.(res.donation);
    } catch (err) {
      toast.error(err.message || 'Could not submit donation. Please check the details.');
    } finally {
      setSubmitting(false);
    }
  };

  if (receiptDonation) {
    const isApproved = receiptDonation.payment_status === 'Verified';
    const isCancelled = receiptDonation.payment_status === 'Cancelled';
    return (
      <div
        className={`mx-auto max-w-2xl rounded-3xl border bg-white p-6 shadow-xl sm:p-8 ${
          isApproved
            ? 'border-emerald-300'
            : isCancelled
            ? 'border-rose-200'
            : 'border-amber-300'
        }`}
      >
        <div className="flex flex-col items-center text-center">
          <div
            className={`flex h-16 w-16 items-center justify-center rounded-full ${
              isApproved
                ? 'bg-emerald-100 text-emerald-700'
                : isCancelled
                ? 'bg-rose-100 text-rose-700'
                : 'bg-amber-100 text-amber-700'
            }`}
          >
            {isApproved ? (
              <CheckCircle2 className="h-9 w-9" />
            ) : (
              <Clock className="h-9 w-9 animate-pulse" />
            )}
          </div>

          <span
            className={`mt-3 rounded-full px-3 py-1 text-xs font-bold ring-1 ${
              isApproved
                ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                : isCancelled
                ? 'bg-rose-50 text-rose-800 ring-rose-200'
                : 'bg-amber-50 text-amber-800 ring-amber-200'
            }`}
          >
            {isApproved
              ? 'Hare Krishna! Payment Approved'
              : isCancelled
              ? 'Submission Cancelled'
              : 'Submitted — Waiting for Verification'}
          </span>

          <h2 className="mt-2 text-2xl font-extrabold text-slate-900">
            Thank You, {receiptDonation.donor_name}
          </h2>

          {isApproved ? (
            <div className="mt-3 w-full rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm font-bold text-emerald-900 shadow-xs">
              Payment is approved. You will get the receipt in your WhatsApp number
              {receiptDonation.donor_phone ? ` (${receiptDonation.donor_phone})` : ''}.
            </div>
          ) : isCancelled ? (
            <p className="mt-2 text-sm text-rose-700">
              This donation entry was cancelled. Please contact the temple office if this was a mistake.
            </p>
          ) : (
            <div className="mt-3 w-full space-y-2 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3.5 text-xs leading-relaxed text-amber-950">
              <p className="font-bold">
                Your Gita Daan details have been submitted for verification.
              </p>
              <p>
                Please stay on this page — as soon as our temple team verifies your payment, this screen will update automatically and send the receipt to your WhatsApp number ({receiptDonation.donor_phone}).
              </p>
            </div>
          )}
        </div>

        <div className="mt-6 rounded-2xl border border-amber-200/80 bg-gradient-to-br from-amber-50/60 to-orange-50/40 p-4 text-sm">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <p className="text-[11px] font-bold uppercase text-slate-500">Receipt No</p>
              <p className="font-mono font-extrabold text-amber-900">{receiptDonation.receipt_no}</p>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase text-slate-500">Gitas Sponsored</p>
              <p className="font-extrabold text-slate-900">{receiptDonation.total_gitas || 0} Copies</p>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase text-slate-500">Total Amount</p>
              <p className="font-extrabold text-emerald-700">
                ₹{Number(receiptDonation.total_amount || 0).toLocaleString('en-IN')}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase text-slate-500">Status</p>
              <p className="font-bold text-slate-800">{receiptDonation.payment_status}</p>
            </div>
          </div>

          {Array.isArray(receiptDonation.items_json) && receiptDonation.items_json.length > 0 && (
            <div className="mt-4 border-t border-amber-200/70 pt-3">
              <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                Selected Offerings
              </p>
              <ul className="space-y-1 text-xs text-slate-700">
                {receiptDonation.items_json.map((it, idx) => (
                  <li key={idx} className="flex items-center justify-between">
                    <span>
                      {it.title}
                      {it.category === 'pack' && it.language ? ` (${it.language})` : ''} × {it.quantity}
                    </span>
                    <span className="font-semibold">
                      ₹{Number(it.line_total || 0).toLocaleString('en-IN')}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {!isApproved && !isCancelled && (
            <button
              type="button"
              disabled={checkingStatus}
              onClick={() => checkReceiptStatusNow(false)}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${checkingStatus ? 'animate-spin' : ''}`} />
              Check Approval Status
            </button>
          )}

          {mode === 'public' && receiptDonation.receipt_no && receiptDonation.donor_phone && (
            <button
              type="button"
              onClick={async () => {
                try {
                  const phone10 = String(receiptDonation.donor_phone).replace(/\D/g, '').slice(-10);
                  const url = `${window.location.origin}/donate/gita-daan?receipt=${encodeURIComponent(receiptDonation.receipt_no)}&phone=${encodeURIComponent(phone10)}`;
                  await navigator.clipboard.writeText(url);
                  setCopiedStatusLink(true);
                  toast.success('Status tracking link copied!');
                  setTimeout(() => setCopiedStatusLink(false), 2000);
                } catch {
                  toast.error('Could not copy link');
                }
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
            >
              {copiedStatusLink ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              {copiedStatusLink ? 'Link Copied!' : 'Copy Status Link'}
            </button>
          )}

          {isApproved && (
            <button
              type="button"
              onClick={() => downloadGitaDaanReceiptPdf(receiptDonation, config)}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:from-orange-700 hover:to-amber-700"
            >
              <Download className="h-4 w-4" />
              Download PDF Receipt
            </button>
          )}

          {mode === 'cms' && isApproved && (
            <a
              href={buildGitaDaanWhatsAppUrl(receiptDonation, config)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
            >
              <MessageCircle className="h-4 w-4" />
              Send WhatsApp Receipt
            </a>
          )}

          <button
            type="button"
            onClick={resetAll}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Make Another Donation
          </button>
        </div>
      </div>
    );
  }

  const singleCount = activeItems.filter((i) => i.category === 'single').length;
  const packCount = activeItems.filter((i) => i.category === 'pack').length;

  return (
    <div className="space-y-5 pb-24">
      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-amber-200/80 bg-white p-3.5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              categoryFilter === 'all'
                ? 'bg-orange-600 text-white shadow-xs'
                : 'bg-amber-50 text-amber-900 hover:bg-amber-100'
            }`}
          >
            All ({activeItems.length})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('single')}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              categoryFilter === 'single'
                ? 'bg-orange-600 text-white shadow-xs'
                : 'bg-amber-50 text-amber-900 hover:bg-amber-100'
            }`}
          >
            Language Editions ({singleCount})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('pack')}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              categoryFilter === 'pack'
                ? 'bg-orange-600 text-white shadow-xs'
                : 'bg-amber-50 text-amber-900 hover:bg-amber-100'
            }`}
          >
            Gita Daan Packs ({packCount})
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search language or pack..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-2 pr-8 pl-9 text-xs font-medium text-slate-800 focus:border-orange-500 focus:bg-white focus:outline-none"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Items Grid */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {filteredItems.map((item) => {
          const qty = Number(cart[item.id] || 0);
          const isPack = item.category === 'pack';
          return (
            <div
              key={item.id}
              className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                qty > 0
                  ? 'border-orange-500 bg-gradient-to-br from-orange-50/80 to-amber-50/40 ring-2 ring-orange-500/20 shadow-md'
                  : isPack
                  ? 'border-amber-200 bg-gradient-to-br from-amber-50/40 via-white to-white hover:border-orange-300 shadow-xs'
                  : 'border-slate-200 bg-white hover:border-orange-300 shadow-xs'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                      isPack
                        ? 'bg-purple-50 text-purple-800 ring-1 ring-purple-200'
                        : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                    }`}
                  >
                    <BookOpen className="h-3 w-3" />
                    {item.gita_count > 1 ? `${item.gita_count} Gitas` : item.language || 'Gita'}
                  </span>
                  {item.badge && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                      <Sparkles className="h-2.5 w-2.5" />
                      {item.badge}
                    </span>
                  )}
                </div>

                <h3 className="mt-2.5 text-sm font-extrabold text-slate-900 leading-snug">
                  {item.title}
                </h3>
                {item.subtitle && (
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 line-clamp-2">
                    {item.subtitle}
                  </p>
                )}

                {isPack && (
                  <div className="mt-3">
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Preferred Language
                    </label>
                    <select
                      value={packLanguages[item.id] || 'Bengali'}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPackLanguages((prev) => ({ ...prev, [item.id]: val }));
                        setForm((prev) => ({ ...prev, preferred_language: val }));
                      }}
                      className="w-full rounded-xl border border-amber-200 bg-amber-50/50 px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:border-orange-500 focus:bg-white focus:outline-none"
                    >
                      {LANGUAGE_OPTIONS.map((lang) => (
                        <option key={lang} value={lang}>
                          {lang}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Donation
                  </p>
                  <p className="text-lg font-extrabold text-orange-700">
                    ₹{Number(item.amount).toLocaleString('en-IN')}
                  </p>
                </div>

                {qty === 0 ? (
                  <button
                    type="button"
                    onClick={() => setItemQty(item.id, 1)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:from-orange-600 hover:to-amber-700 active:scale-95"
                  >
                    <HeartHandshake className="h-3.5 w-3.5" />
                    Donate Now
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1 rounded-xl border border-orange-300 bg-white p-1 shadow-xs">
                    <button
                      type="button"
                      onClick={() => setItemQty(item.id, -1)}
                      aria-label={`Decrease ${item.title}`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-orange-50 text-orange-700 hover:bg-orange-100"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-[26px] text-center text-xs font-extrabold text-slate-900">
                      {qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => setItemQty(item.id, 1)}
                      aria-label={`Increase ${item.title}`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-orange-600 text-white hover:bg-orange-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Custom Gita Daan Amount Section */}
      {(config.allowCustomAmount !== false || mode === 'cms') && (
        <div className="rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50/70 via-white to-orange-50/50 p-4 shadow-xs">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Any Custom Gita Daan Contribution
              </h3>
              <p className="text-xs text-slate-600">
                Offer any auspicious amount towards Bhagavad-gita printing & distribution seva.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {CUSTOM_PRESETS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() =>
                    setCustomAmount((prev) => (Number(prev) === amt ? '' : String(amt)))
                  }
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold ring-1 transition ${
                    Number(customAmount) === amt
                      ? 'bg-orange-600 text-white ring-orange-600'
                      : 'bg-white text-amber-900 ring-amber-200 hover:bg-amber-50'
                  }`}
                >
                  ₹{amt.toLocaleString('en-IN')}
                </button>
              ))}
              <div className="relative w-32">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs font-bold text-slate-500">
                  ₹
                </span>
                <input
                  type="number"
                  min="0"
                  max="1000000"
                  placeholder="Custom ₹"
                  value={customAmount}
                  onChange={(e) => setCustomAmount(e.target.value)}
                  className="w-full rounded-xl border border-amber-300 bg-white py-1.5 pr-2.5 pl-6 text-xs font-bold text-slate-900 focus:border-orange-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sticky Bottom Cart Bar */}
      {cartSummary.totalAmount > 0 && (
        <div className="fixed inset-x-0 bottom-20 z-40 mx-auto max-w-4xl px-3 lg:bottom-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-300 bg-slate-900/95 px-4 py-3 text-white shadow-2xl backdrop-blur-md">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-500 text-white">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-amber-200">
                  {cartSummary.totalGitas > 0
                    ? `${cartSummary.totalGitas} Bhagavad-gita${cartSummary.totalGitas === 1 ? '' : 's'} Sponsored`
                    : 'Custom Gita Daan Offering'}
                  {cartSummary.customVal > 0 && cartSummary.totalGitas > 0
                    ? ` + ₹${cartSummary.customVal.toLocaleString('en-IN')} Seva`
                    : ''}
                </p>
                <p className="text-base font-extrabold">
                  Total: ₹{cartSummary.totalAmount.toLocaleString('en-IN')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setCart({});
                  setCustomAmount('');
                }}
                className="rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => {
                  const firstPack = cartSummary.lines.find((l) => l.item.category === 'pack');
                  if (firstPack) {
                    setForm((p) => ({
                      ...p,
                      preferred_language: packLanguages[firstPack.item.id] || p.preferred_language || 'Bengali',
                    }));
                  } else if (cartSummary.lines.length === 1 && cartSummary.lines[0].item.language) {
                    setForm((p) => ({ ...p, preferred_language: cartSummary.lines[0].item.language }));
                  } else if (cartSummary.lines.length > 1) {
                    setForm((p) => ({ ...p, preferred_language: 'Mixed (All 4 Languages)' }));
                  }
                  setCheckoutOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-5 py-2.5 text-xs font-extrabold text-white shadow-md hover:from-orange-600 hover:to-amber-600 active:scale-95"
              >
                Proceed to Donate →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Checkout Modal ("Donate with Love") */}
      {checkoutOpen && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs sm:p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-amber-200 bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-amber-100 bg-gradient-to-r from-amber-50 via-orange-50 to-white px-5 py-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-orange-700">
                  Hare Krishna · Gita Daan Seva
                </span>
                <h2 className="text-lg font-extrabold text-slate-900">
                  Donate with Love
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                className="rounded-full bg-white p-2 text-slate-500 ring-1 ring-slate-200 hover:text-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitDonation} className="space-y-4 p-5">
              {/* Order Summary */}
              <div className="rounded-2xl border border-amber-200/80 bg-amber-50/50 p-3.5 text-xs">
                <div className="flex items-center justify-between font-bold text-amber-950">
                  <span>Donating For ({cartSummary.totalGitas} Gitas)</span>
                  <span className="text-base text-orange-700">
                    ₹{cartSummary.totalAmount.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {cartSummary.lines.map((l) => (
                    <span
                      key={l.item.id}
                      className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-amber-200"
                    >
                      {l.item.title}
                      {l.item.category === 'pack'
                        ? ` (${packLanguages[l.item.id] || form.preferred_language || 'Bengali'})`
                        : ''}{' '}
                      × {l.quantity}
                    </span>
                  ))}
                  {cartSummary.customVal > 0 && (
                    <span className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-amber-200">
                      Custom Seva: ₹{cartSummary.customVal.toLocaleString('en-IN')}
                    </span>
                  )}
                </div>
              </div>

              {/* CMS Devotee Auto-fill */}
              {mode === 'cms' && canSearchDevotees && (
                <div className="relative rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3">
                  <label className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-indigo-800">
                    <UserCheck className="h-3.5 w-3.5" />
                    Quick-Fill from Devotee Directory (Optional)
                  </label>
                  <input
                    type="text"
                    value={devoteeQuery}
                    onChange={(e) => setDevoteeQuery(e.target.value)}
                    placeholder="Type devotee name or mobile to link..."
                    className="w-full rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                  {(searchingDevotee || devoteeMatches.length > 0) && devoteeQuery.trim().length >= 2 && (
                    <div className="mt-1.5 max-h-40 overflow-y-auto rounded-xl border border-indigo-200 bg-white p-1 shadow-md">
                      {searchingDevotee ? (
                        <p className="px-3 py-2 text-xs text-slate-500">Searching devotees...</p>
                      ) : (
                        devoteeMatches.map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => handleSelectDevotee(d)}
                            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-indigo-50"
                          >
                            <span className="font-semibold text-slate-800">
                              {d.full_name}
                              {d.initiated_name ? ` (${d.initiated_name})` : ''}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {d.contact_no}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Donor Details */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Your Legal Name <span className="text-rose-600">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    value={form.donor_name}
                    onChange={(e) => setForm((p) => ({ ...p, donor_name: e.target.value }))}
                    placeholder="Enter full name"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-900 focus:border-orange-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    WhatsApp Number <span className="text-rose-600">*</span>
                  </label>
                  <input
                    required
                    type="tel"
                    inputMode="numeric"
                    value={form.donor_phone}
                    onChange={(e) => setForm((p) => ({ ...p, donor_phone: e.target.value }))}
                    placeholder="10-digit WhatsApp number"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-900 focus:border-orange-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    City / Town (Optional)
                  </label>
                  <input
                    type="text"
                    value={form.donor_city}
                    onChange={(e) => setForm((p) => ({ ...p, donor_city: e.target.value }))}
                    placeholder="e.g. Durgapur"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-900 focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Payment Mode & UPI QR */}
              <div className="space-y-3 border-t border-slate-100 pt-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700">
                      Payment Mode
                    </label>
                    <select
                      value={form.payment_mode}
                      onChange={(e) => setForm((p) => ({ ...p, payment_mode: e.target.value }))}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 focus:border-orange-500 focus:outline-none"
                    >
                      <option value="UPI">UPI (QR / GPay / PhonePe / Paytm)</option>
                      <option value="Bank Transfer">Bank Transfer (NEFT / IMPS)</option>
                      <option value="Cash">Cash (Temple Counter)</option>
                    </select>
                  </div>

                  {mode === 'cms' && (
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        Verification Status
                      </label>
                      <select
                        value={form.payment_status}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, payment_status: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 focus:border-orange-500 focus:outline-none"
                      >
                        <option value="Verified">Verified (Payment Received)</option>
                      </select>
                    </div>
                  )}
                </div>

                {(form.payment_mode === 'UPI' || form.payment_mode === 'Bank Transfer') && (
                  <UpiQrCard
                    config={config}
                    amount={cartSummary.totalAmount}
                    note={`Gita Daan ${form.donor_name || ''}`.trim()}
                  />
                )}

                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    {form.payment_mode === 'Cash'
                      ? 'Counter Slip / Note (Optional)'
                      : 'UPI Transaction / UTR Reference Number'}
                    {mode === 'public' && form.payment_mode !== 'Cash' && (
                      <span className="text-rose-600"> *</span>
                    )}
                  </label>
                  <input
                    required={mode === 'public' && form.payment_mode !== 'Cash'}
                    type="text"
                    value={form.transaction_ref}
                    onChange={(e) => setForm((p) => ({ ...p, transaction_ref: e.target.value }))}
                    placeholder={
                      form.payment_mode === 'Cash'
                        ? 'Optional receipt book / slip reference'
                        : 'Enter 12-digit UPI UTR / Bank Ref after paying'
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs font-semibold text-slate-900 focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-amber-50/70 px-3.5 py-2 text-center text-[11px] italic text-amber-900">
                “If one offers Me with love and devotion a leaf, a flower, fruit, or water, I will accept it.” — Bhagavad-gita 9.26
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCheckoutOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-md hover:from-orange-700 hover:to-amber-700 disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {mode === 'public'
                    ? `Submit Gita Daan (₹${cartSummary.totalAmount.toLocaleString('en-IN')})`
                    : `Save & Generate Receipt (₹${cartSummary.totalAmount.toLocaleString('en-IN')})`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
