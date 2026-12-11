import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  HeartHandshake,
  Loader2,
  Phone,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import GitaDaanStorefront from '../components/gitaDaan/GitaDaanStorefront';
import { ToastProvider, useToast } from '../components/Toast';
import { downloadGitaDaanReceiptPdf } from '../utils/gitaDaanReceipt';

const FAQS = [
  {
    q: 'What is Gita Jayanti?',
    a: 'Gita Jayanti commemorates the sacred day on Mokshada Ekadashi when Lord Sri Krishna spoke the 700 verses of the Bhagavad-gita to Arjuna on the battlefield of Kurukshetra.',
  },
  {
    q: 'What is Gita Daan Seva?',
    a: 'Gita Daan is the auspicious offering of sponsoring copies of Srila Prabhupada’s Bhagavad-gita As It Is so that timeless spiritual wisdom reaches seekers, students, hospitals, and public libraries.',
  },
  {
    q: 'How can I contribute online?',
    a: 'Select your preferred Bhagavad-gita / Krishna Book edition (Bengali, Hindi, English, Odia) or Gita Daan pack (11, 21, 51, or 108 Gitas), click Proceed to Donate, scan the temple UPI QR code or use Bank Transfer, and enter your Transaction Reference (UTR) to generate your receipt.',
  },
  {
    q: 'Can I offer Gita Daan in multiple languages?',
    a: 'Yes! You can add Bengali, Hindi, English, and Odia editions of Bhagavad-gita and Krishna Book together in a single donation cart.',
  },
];

function PublicGitaDaanInner({ isLoggedIn = false }) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [config, setConfig] = useState({});
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState({ verified_gitas: 0, total_gitas: 0, donor_count: 0 });
  const [openFaq, setOpenFaq] = useState(0);
  const [receiptOpen, setReceiptOpen] = useState(false);

  // Check Status lookup modal
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupReceipt, setLookupReceipt] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupResults, setLookupResults] = useState(null);
  const [selectedReceipt, setSelectedReceipt] = useState(null);

  const handleLookupStatus = async (e) => {
    e.preventDefault();
    const digits = String(lookupPhone || '').replace(/\D/g, '');
    if (digits.length < 10) {
      toast.error('Please enter your 10-digit WhatsApp number.');
      return;
    }
    setLookingUp(true);
    try {
      const qs = new URLSearchParams({ phone: digits });
      if (lookupReceipt.trim()) qs.set('receipt', lookupReceipt.trim());
      const res = await apiRequest(`/api/gita-daan/public/lookup?${qs.toString()}`, {
        cache: false,
      });
      setLookupResults(res.donations || []);
    } catch (err) {
      toast.error(err.message || 'Unable to check status');
      setLookupResults([]);
    } finally {
      setLookingUp(false);
    }
  };

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/gita-daan/public/catalog', { cache: false });
      setEnabled(res.enabled !== false);
      setConfig(res.config || {});
      setItems(res.items || []);
      setStats(res.stats || { verified_gitas: 0, total_gitas: 0, donor_count: 0 });
    } catch {
      setEnabled(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalog();
  }, []);

  return (
    <div
      className="min-h-screen bg-cream-100 text-slate-900"
      style={{
        background:
          'radial-gradient(circle at 10% 5%, rgba(251, 146, 60, 0.14), transparent 36%), radial-gradient(circle at 90% 15%, rgba(22, 163, 74, 0.08), transparent 40%), #fff8ec',
      }}
    >
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-amber-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="ISKCON Logo"
              className="h-10 w-10 rounded-xl border border-amber-200 bg-white object-contain p-0.5 shadow-xs"
            />
            <div>
              <p className="text-xs font-extrabold tracking-wide text-orange-700 uppercase">
                {config.templeName || 'ISKCON Durgapur (Radhapur)'}
              </p>
              <p className="text-sm font-extrabold text-slate-900">
                Bhagavad-gita
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setLookupResults(null);
                setStatusModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-bold text-orange-800 hover:bg-orange-100"
            >
              <Search className="h-3.5 w-3.5" />
              Check Status
            </button>
            {!isLoggedIn && (
              <a
                href="/"
                className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
              >
                Staff Login
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {!receiptOpen && (
          <>
            {/* Hero Banner */}
            <section className="relative overflow-hidden rounded-3xl border border-amber-200 bg-gradient-to-br from-orange-600 via-amber-600 to-orange-700 p-6 text-white shadow-xl sm:p-8">
              <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
                <div className="max-w-2xl space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider backdrop-blur-xs">
                      <Sparkles className="h-3.5 w-3.5 text-amber-200" />
                      Share the Joy of Giving
                    </span>
                    {config.eventDate && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-950/30 px-3 py-1 text-[11px] font-bold text-amber-100">
                        <Calendar className="h-3.5 w-3.5" />
                        {config.eventDate}
                      </span>
                    )}
                  </div>

                  <h1 className="text-2xl font-extrabold tracking-tight sm:text-4xl">
                    {config.campaignTitle || 'Bhagavad-gita Daan'}
                  </h1>
                  <p className="text-sm leading-relaxed text-amber-50 sm:text-base">
                    {config.campaignSubtitle ||
                      'Share the timeless wisdom of Bhagavad-gita As It Is with seekers, students, hospitals & public libraries.'}
                  </p>

                  <div className="flex flex-wrap gap-2 pt-1 text-xs font-semibold text-amber-100">
                    {config.heroHighlight1 && (
                      <span className="rounded-xl bg-white/10 px-3 py-1.5 ring-1 ring-white/20">
                        ✦ {config.heroHighlight1}
                      </span>
                    )}
                    {config.heroHighlight2 && (
                      <span className="rounded-xl bg-white/10 px-3 py-1.5 ring-1 ring-white/20">
                        ✦ {config.heroHighlight2}
                      </span>
                    )}
                  </div>
                </div>

                {/* Live Impact Box (Verified only) */}
                <div className="grid shrink-0 grid-cols-2 gap-3 rounded-2xl bg-white/15 p-4 backdrop-blur-sm ring-1 ring-white/25 lg:w-72">
                  <div>
                    <p className="text-[11px] font-bold uppercase text-amber-100">
                      Gitas Sponsored
                    </p>
                    <p className="mt-0.5 text-2xl font-extrabold">
                      {Number(stats.verified_gitas || 0).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-bold uppercase text-amber-100">
                      Contributors
                    </p>
                    <p className="mt-0.5 text-2xl font-extrabold">
                      {Number(stats.donor_count || 0).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className="col-span-2 border-t border-white/20 pt-2 text-[11px] text-amber-50">
                    Every verified contribution spreads Lord Sri Krishna’s message of peace &amp; devotion.
                  </div>
                </div>
              </div>
            </section>

            {/* Story Strip */}
            <section className="grid grid-cols-1 gap-4 rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs md:grid-cols-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700">
                  <BookOpen className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">700 Sacred Verses</h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                    Sponsor authentic editions of Srila Prabhupada’s <em>Bhagavad-gita As It Is</em> &amp; <em>Krishna Book</em> in Bengali, Hindi, English &amp; Odia.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                  <HeartHandshake className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">Gita Marathon Outreach</h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                    Sponsored Gitas are distributed to schools, colleges, rural libraries, hospitals, and genuine seekers.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">WhatsApp &amp; PDF Receipt</h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                    Receive instant verification confirmation and your Gita Daan receipt directly on your WhatsApp number.
                  </p>
                </div>
              </div>
            </section>
          </>
        )}

        {/* Storefront / Confirmation Page */}
        {loading ? (
          <div className="rounded-2xl border border-amber-200 bg-white p-12 text-center text-sm font-semibold text-slate-500">
            Loading Gita Daan offerings...
          </div>
        ) : !enabled ? (
          <div className="rounded-2xl border border-amber-200 bg-white p-10 text-center">
            <h2 className="text-lg font-extrabold text-slate-900">
              Online Gita Daan is Currently Paused
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Please reach out to {config.templeName || 'the temple office'} directly for Gita Daan seva.
            </p>
          </div>
        ) : (
          <GitaDaanStorefront
            mode="public"
            config={config}
            items={items}
            externalReceipt={selectedReceipt}
            onClearExternalReceipt={() => setSelectedReceipt(null)}
            onReceiptViewChange={setReceiptOpen}
            onSuccess={() => loadCatalog()}
          />
        )}

        {/* FAQs */}
        {!receiptOpen && (
          <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
            <h2 className="text-base font-extrabold text-slate-900">
              Know More About Gita Jayanti & Gita Daan
            </h2>
            <div className="mt-3 divide-y divide-slate-100">
              {FAQS.map((faq, idx) => (
                <div key={faq.q} className="py-2.5">
                  <button
                    type="button"
                    onClick={() => setOpenFaq((prev) => (prev === idx ? -1 : idx))}
                    className="flex w-full items-center justify-between gap-2 text-left text-xs font-bold text-slate-800 sm:text-sm"
                  >
                    <span>{faq.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-400 transition ${
                        openFaq === idx ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {openFaq === idx && (
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{faq.a}</p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Trust Footer */}
        <footer className="rounded-2xl border border-amber-200/70 bg-white/80 px-5 py-4 text-center text-xs text-slate-600">
          <p className="font-bold text-slate-800">
            {config.templeName || 'ISKCON Durgapur (Radhapur)'} — Gita Daan Seva
          </p>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-3">
            {config.urn80g && <span>80G URN: {config.urn80g}</span>}
            {config.contactPhone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="h-3 w-3" /> {config.contactPhone}
              </span>
            )}
          </div>
        </footer>
      </main>

      {/* Check Donation Status Modal */}
      {statusModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs sm:p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-amber-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-amber-100 bg-gradient-to-r from-amber-50 to-orange-50 px-5 py-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-orange-700">
                  Bhagavad-gita Daan
                </p>
                <h3 className="text-base font-extrabold text-slate-900">
                  Check Payment &amp; Approval Status
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setStatusModalOpen(false)}
                className="rounded-full bg-white p-1.5 text-slate-500 ring-1 ring-slate-200 hover:text-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <form onSubmit={handleLookupStatus} className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    WhatsApp Number <span className="text-rose-600">*</span>
                  </label>
                  <input
                    required
                    type="tel"
                    inputMode="numeric"
                    value={lookupPhone}
                    onChange={(e) => setLookupPhone(e.target.value)}
                    placeholder="Enter 10-digit WhatsApp number"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-900 focus:border-orange-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Receipt No (Optional)
                  </label>
                  <input
                    type="text"
                    value={lookupReceipt}
                    onChange={(e) => setLookupReceipt(e.target.value)}
                    placeholder="e.g. GD-2026-0010"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs font-medium uppercase text-slate-900 focus:border-orange-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={lookingUp}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:from-orange-700 hover:to-amber-700 disabled:opacity-50"
                >
                  {lookingUp ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  Check Status
                </button>
              </form>

              {lookupResults !== null && (
                <div className="space-y-2.5 border-t border-slate-100 pt-3">
                  {lookupResults.length === 0 ? (
                    <p className="rounded-xl bg-slate-50 p-4 text-center text-xs font-semibold text-slate-500">
                      No Gita Daan record found for this WhatsApp number.
                    </p>
                  ) : (
                    lookupResults.map((d) => {
                      const approved = d.payment_status === 'Verified';
                      return (
                        <div
                          key={d.id}
                          className={`rounded-2xl border p-3.5 text-xs ${
                            approved
                              ? 'border-emerald-200 bg-emerald-50/50'
                              : 'border-amber-200 bg-amber-50/50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-mono font-extrabold text-orange-800">
                                {d.receipt_no}
                              </p>
                              <p className="font-bold text-slate-900">{d.donor_name}</p>
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${
                                approved
                                  ? 'bg-emerald-100 text-emerald-800 ring-emerald-200'
                                  : 'bg-amber-100 text-amber-800 ring-amber-200'
                              }`}
                            >
                              {approved ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <Clock className="h-3 w-3" />
                              )}
                              {d.payment_status}
                            </span>
                          </div>

                          <p className="mt-1.5 text-slate-700">
                            <strong>{d.total_gitas || 0} Gitas</strong> ·{' '}
                            <strong>₹{Number(d.total_amount || 0).toLocaleString('en-IN')}</strong>{' '}
                            ({d.payment_mode})
                          </p>

                          {approved && (
                            <p className="mt-1.5 rounded-lg bg-white/90 px-2.5 py-1.5 font-semibold text-emerald-800">
                              Payment is approved. You will get the receipt in your WhatsApp number.
                            </p>
                          )}

                          <div className="mt-2.5 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedReceipt({ ...d });
                                setStatusModalOpen(false);
                              }}
                              className="rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-orange-700"
                            >
                              Open Live Status Page
                            </button>
                            {approved && (
                              <button
                                type="button"
                                onClick={() => downloadGitaDaanReceiptPdf(d, config)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                              >
                                <Download className="h-3 w-3" />
                                Download PDF
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PublicGitaDaan(props) {
  return (
    <ToastProvider>
      <PublicGitaDaanInner {...props} />
    </ToastProvider>
  );
}
