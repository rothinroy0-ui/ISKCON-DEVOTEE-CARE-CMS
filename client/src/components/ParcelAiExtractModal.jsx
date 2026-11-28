import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import {
  X,
  Sparkles,
  Upload,
  FileText,
  CheckCircle2,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest } from '../api';

export default function ParcelAiExtractModal({ isOpen, onClose, onApplied }) {
  const [file, setFile] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [scanning, setScanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [records, setRecords] = useState([]);
  const [engine, setEngine] = useState('');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const readFilePayload = (selectedFile) =>
    new Promise((resolve, reject) => {
      const name = selectedFile.name.toLowerCase();
      if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
        const reader = new FileReader();
        reader.onload = (ev) => {
          try {
            const wb = XLSX.read(ev.target.result, { type: 'array' });
            const firstSheet = wb.Sheets[wb.SheetNames[0]];
            const csv = XLSX.utils.sheet_to_csv(firstSheet);
            resolve({ textContent: csv, base64Data: '' });
          } catch (err) {
            reject(err);
          }
        };
        reader.onerror = () => reject(new Error('Failed to read spreadsheet'));
        reader.readAsArrayBuffer(selectedFile);
        return;
      }

      if (
        name.endsWith('.csv') ||
        name.endsWith('.txt') ||
        name.endsWith('.json') ||
        selectedFile.type.startsWith('text/')
      ) {
        const reader = new FileReader();
        reader.onload = () =>
          resolve({ textContent: String(reader.result || ''), base64Data: '' });
        reader.onerror = () => reject(new Error('Failed to read text file'));
        reader.readAsText(selectedFile);
        return;
      }

      // PDF or Image -> send base64 for AI extraction
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        resolve({ textContent: '', base64Data: base64 });
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(selectedFile);
    });

  const handleExtract = async () => {
    if (!file) {
      setError('Please select a file first.');
      return;
    }
    setScanning(true);
    setError('');
    setRecords([]);
    try {
      const payload = await readFilePayload(file);
      const res = await apiRequest('/api/parcels/ai-extract', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          prompt,
          ...payload,
        }),
      });
      setRecords(res.records || []);
      setEngine(res.usedAiEngine || 'smart-parser');
      if ((res.records || []).length === 0) {
        setError('No parcel data could be extracted from this file.');
      }
    } catch (err) {
      setError(err.message || 'AI extraction failed');
    } finally {
      setScanning(false);
    }
  };

  const handleApplyRecord = async (rec, { closeAfter = true } = {}) => {
    setApplying(true);
    setError('');
    try {
      if (rec.matched_parcel) {
        await apiRequest(`/api/parcels/${rec.matched_parcel.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            delivery_method: rec.delivery_method || rec.matched_parcel.delivery_method,
            workflow_status: rec.workflow_status || rec.matched_parcel.workflow_status,
            awb_number: rec.awb_number || undefined,
            courier_partner: rec.courier_partner || undefined,
            tracking_url: rec.tracking_url || undefined,
            dispatch_date: rec.dispatch_date || undefined,
            remarks: rec.remarks || undefined,
          }),
        });
      } else if (rec.matched_devotee) {
        await apiRequest('/api/parcels', {
          method: 'POST',
          body: JSON.stringify({
            devotee_id: rec.matched_devotee.id,
            delivery_method: rec.delivery_method || 'self_delivery',
            parcel_category: rec.parcel_category || 'Regular Devotee Parcel',
            awb_number: rec.awb_number || '',
            courier_partner: rec.courier_partner || 'Delhivery',
            tracking_url: rec.tracking_url || '',
            dispatch_date: rec.dispatch_date || null,
            remarks: rec.remarks || '',
          }),
        });
      } else {
        setError('No matching devotee found in database for this extracted row.');
        setApplying(false);
        return false;
      }
      if (closeAfter) {
        onApplied();
        onClose();
      }
      return true;
    } catch (err) {
      if (closeAfter) setError(err.message || 'Failed to apply extracted record');
      return false;
    } finally {
      if (closeAfter) setApplying(false);
    }
  };

  const handleApplyAll = async () => {
    const actionable = records.filter((r) => r.matched_parcel || r.matched_devotee);
    if (actionable.length === 0) return;
    setApplying(true);
    setError('');
    let count = 0;
    for (const rec of actionable) {
      const ok = await handleApplyRecord(rec, { closeAfter: false });
      if (ok) count += 1;
    }
    setApplying(false);
    if (count > 0) {
      onApplied();
      onClose();
    } else {
      setError('Could not apply extracted records (may already exist as active parcels).');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-violet-50 p-2 text-violet-600">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                AI File Upload &amp; Auto-Extract
              </h2>
              <p className="text-xs text-slate-500">
                Upload Excel, CSV, Text, PDF, or Receipt Image to extract parcel details
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          {error && (
            <div className="rounded-xl bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
              {error}
            </div>
          )}

          <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-violet-200 bg-violet-50/40 px-4 py-6 text-center transition hover:border-violet-400 hover:bg-violet-50/70">
            <Upload className="mb-2 h-7 w-7 text-violet-600" />
            <span className="text-xs font-bold text-slate-800">
              {file ? file.name : 'Click to choose Excel, CSV, TXT, PDF, or Image'}
            </span>
            <span className="mt-1 text-[11px] text-slate-500">
              Supports .xlsx, .xls, .csv, .txt, .json, .pdf, .png, .jpg
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv,.txt,.json,.pdf,.png,.jpg,.jpeg,.webp"
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setRecords([]);
                setError('');
              }}
              className="hidden"
            />
          </label>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              What do you want AI to extract? (Optional)
            </label>
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Extract AWB number, devotee name, phone, and Delivered status"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-violet-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            disabled={!file || scanning}
            onClick={handleExtract}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-violet-700 disabled:opacity-50"
          >
            {scanning ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                AI Reading &amp; Extracting...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Scan &amp; Extract with AI
              </>
            )}
          </button>

          {records.length > 0 && (
            <div className="space-y-2.5 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-800">
                  Extracted Records ({records.length})
                </span>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-violet-50 px-2.5 py-0.5 text-[10px] font-bold uppercase text-violet-700">
                    Engine: {engine}
                  </span>
                  {records.some((r) => r.matched_parcel || r.matched_devotee) && (
                    <button
                      type="button"
                      disabled={applying}
                      onClick={handleApplyAll}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Apply All Matched ({records.filter((r) => r.matched_parcel || r.matched_devotee).length})
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {records.map((rec) => (
                  <div
                    key={rec.index}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-slate-900">
                        <FileText className="mr-1 inline h-3.5 w-3.5 text-violet-600" />
                        {rec.full_name || rec.matched_devotee?.full_name || 'Unknown Name'}
                        {rec.phone ? ` · ${rec.phone}` : ''}
                      </div>
                      {(rec.matched_parcel || rec.matched_devotee) && (
                        <button
                          type="button"
                          disabled={applying}
                          onClick={() => handleApplyRecord(rec)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {rec.matched_parcel ? 'Update Parcel' : 'Register Parcel'}
                        </button>
                      )}
                    </div>

                    <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] text-slate-600">
                      {rec.awb_number && (
                        <span className="rounded bg-amber-50 px-2 py-0.5 font-mono font-semibold text-amber-800">
                          AWB: {rec.awb_number}
                        </span>
                      )}
                      {rec.workflow_status && (
                        <span className="rounded bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">
                          Status: {rec.workflow_status}
                        </span>
                      )}
                      {rec.delivery_method && (
                        <span className="rounded bg-slate-200/70 px-2 py-0.5 font-semibold">
                          {rec.delivery_method === 'delhivery' ? 'Delhivery' : 'Self Delivery'}
                        </span>
                      )}
                    </div>

                    {rec.matched_parcel ? (
                      <p className="mt-1 text-[11px] font-medium text-emerald-700">
                        Matched existing parcel: {rec.matched_parcel.parcel_code} ({rec.matched_parcel.workflow_status})
                      </p>
                    ) : rec.matched_devotee ? (
                      <p className="mt-1 text-[11px] font-medium text-indigo-700">
                        Matched devotee: {rec.matched_devotee.full_name} ({rec.matched_devotee.devotee_id})
                      </p>
                    ) : (
                      <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-700">
                        <AlertTriangle className="h-3 w-3" />
                        No matching devotee found by phone/ID/name.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
