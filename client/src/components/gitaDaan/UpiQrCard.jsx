import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, QrCode, Building2 } from 'lucide-react';

export function buildUpiUri({ upiId, payeeName, amount, note }) {
  const pa = String(upiId || '').trim();
  if (!pa) return '';
  const params = new URLSearchParams();
  params.set('pa', pa);
  params.set('pn', String(payeeName || 'ISKCON Durgapur').trim());
  if (Number(amount) > 0) {
    params.set('am', Number(amount).toFixed(2));
  }
  params.set('cu', 'INR');
  if (note) {
    params.set('tn', String(note).trim().slice(0, 60));
  }
  return `upi://pay?${params.toString()}`;
}

export function QrCodeGraphic({ value, size = 188, className = '' }) {
  const [dataUrl, setDataUrl] = useState('');

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      return () => {
        active = false;
      };
    }
    import('qrcode')
      .then((QRCode) =>
        QRCode.toDataURL(value, {
          width: size * 2,
          margin: 1,
          color: { dark: '#1e293b', light: '#ffffff' },
          errorCorrectionLevel: 'M',
        })
      )
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`flex items-center justify-center rounded-2xl border border-dashed border-amber-300 bg-amber-50/50 text-amber-600 ${className}`}
      >
        <QrCode className="h-10 w-10 opacity-60" />
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt="QR Code"
      width={size}
      height={size}
      className={`rounded-2xl border border-amber-200 bg-white p-2 shadow-sm ${className}`}
    />
  );
}

export default function UpiQrCard({
  config = {},
  amount = 0,
  note = 'Gita Daan Seva',
  showBankDetails = true,
}) {
  const [copiedKey, setCopiedKey] = useState('');
  const upiId = String(config.upiId || '').trim();
  const payeeName = String(config.upiPayeeName || config.templeName || 'ISKCON Durgapur').trim();
  const upiUri = buildUpiUri({ upiId, payeeName, amount, note });

  const copyText = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const hasBank = Boolean(config.bankAccountNo || config.bankIfsc || config.bankName);

  return (
    <div className="space-y-3 rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50/70 via-white to-orange-50/50 p-4">
      {upiId ? (
        <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
          <div className="shrink-0">
            <QrCodeGraphic value={upiUri} size={164} />
          </div>
          <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                Scan & Pay via Any UPI App
              </span>
              <p className="mt-1.5 text-xs font-medium text-slate-600">
                GPay · PhonePe · Paytm · BHIM
              </p>
              {Number(amount) > 0 && (
                <p className="mt-1 text-lg font-extrabold text-amber-800">
                  ₹{Number(amount).toLocaleString('en-IN')}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
              <span className="max-w-full truncate rounded-lg border border-amber-200 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-800">
                {upiId}
              </span>
              <button
                type="button"
                onClick={() => copyText(upiId, 'upi')}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-200"
              >
                {copiedKey === 'upi' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKey === 'upi' ? 'Copied' : 'Copy UPI'}
              </button>
            </div>

            <a
              href={upiUri}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:from-orange-600 hover:to-amber-700 sm:hidden"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open UPI App to Pay
            </a>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50/70 px-3.5 py-3 text-xs text-amber-900">
          Temple UPI ID is not configured yet. Please configure it in{' '}
          <strong>Gita Daan → Settings</strong> or use Bank Transfer / Counter payment.
        </div>
      )}

      {showBankDetails && hasBank && (
        <div className="rounded-xl border border-slate-200 bg-white/90 p-3 text-xs">
          <div className="mb-1.5 flex items-center gap-1.5 font-bold text-slate-800">
            <Building2 className="h-3.5 w-3.5 text-indigo-600" />
            <span>Bank Transfer (NEFT / IMPS / RTGS)</span>
          </div>
          <div className="grid grid-cols-1 gap-1 text-slate-600 sm:grid-cols-2">
            {config.bankName && (
              <p>
                <span className="font-semibold text-slate-700">Bank:</span> {config.bankName}
              </p>
            )}
            {config.upiPayeeName && (
              <p>
                <span className="font-semibold text-slate-700">A/C Name:</span> {config.upiPayeeName}
              </p>
            )}
            {config.bankAccountNo && (
              <p className="flex items-center gap-1.5">
                <span>
                  <span className="font-semibold text-slate-700">A/C No:</span>{' '}
                  <span className="font-mono">{config.bankAccountNo}</span>
                </span>
                <button
                  type="button"
                  onClick={() => copyText(config.bankAccountNo, 'ac')}
                  className="text-indigo-600 hover:text-indigo-800"
                  title="Copy Account Number"
                >
                  {copiedKey === 'ac' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                </button>
              </p>
            )}
            {config.bankIfsc && (
              <p className="flex items-center gap-1.5">
                <span>
                  <span className="font-semibold text-slate-700">IFSC:</span>{' '}
                  <span className="font-mono">{config.bankIfsc}</span>
                </span>
                <button
                  type="button"
                  onClick={() => copyText(config.bankIfsc, 'ifsc')}
                  className="text-indigo-600 hover:text-indigo-800"
                  title="Copy IFSC"
                >
                  {copiedKey === 'ifsc' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                </button>
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
