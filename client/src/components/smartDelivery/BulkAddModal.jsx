import React, { useEffect, useMemo, useState } from 'react';
import { X, Upload, Users, Package, Loader2, Search, Check } from 'lucide-react';
import { apiRequest } from '../../api';

const SAMPLE_PASTE_TEXT = `Arjuna Das | 9832100101 | Sector 2B Bidhannagar Durgapur | Mahaprasadam & Gita | Call before arriving
Bhakti Devi Dasi | 9832100102 | City Centre Junction Mall Durgapur | Prasadam Gift Box | Gate 2
Chaitanya Nitai Das | 9832100103 | Sagarbhanga Colony Durgapur | Bhagavatam Set | Ground floor`;

function parseBulkLines(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items = [];
  for (const line of lines) {
    const sep = line.includes('|') ? '|' : line.includes('\t') ? '\t' : ',';
    const cols = line.split(sep).map((c) => c.trim());
    if (cols.length < 2) continue;
    // Skip header row if detected
    if (
      items.length === 0 &&
      /name/i.test(cols[0]) &&
      (/phone|mobile/i.test(cols[1]) || /address/i.test(cols[2] || ''))
    ) {
      continue;
    }
    const devotee_name = cols[0];
    const phone = cols[1] || 'N/A';
    const address = cols[2] || cols[1] || '';
    const parcel_details = cols[3] || 'Prasadam & Spiritual Books';
    const special_instructions = cols[4] || '';
    if (devotee_name && address) {
      items.push({
        devotee_name,
        phone,
        address,
        city: 'Durgapur',
        parcel_details,
        parcel_count: 1,
        special_instructions,
      });
    }
  }
  return items;
}

export default function BulkAddModal({ open, onClose, onBulkAdd }) {
  const [tab, setTab] = useState('paste'); // 'paste' | 'cms'
  const [rawText, setRawText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // CMS candidates
  const [cmsQuery, setCmsQuery] = useState('');
  const [cmsLoading, setCmsLoading] = useState(false);
  const [candidates, setCandidates] = useState({ parcels: [], devotees: [] });
  const [selectedKeys, setSelectedKeys] = useState(new Set());

  useEffect(() => {
    if (!open) return;
    setError('');
    setSelectedKeys(new Set());
  }, [open]);

  useEffect(() => {
    if (!open || tab !== 'cms') return;
    let cancelled = false;
    setCmsLoading(true);
    apiRequest(`/api/smart-delivery/cms-candidates?q=${encodeURIComponent(cmsQuery)}`)
      .then((res) => {
        if (!cancelled) {
          setCandidates({
            parcels: res.parcels || [],
            devotees: res.devotees || [],
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCmsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tab, cmsQuery]);

  const parsedStops = useMemo(() => parseBulkLines(rawText), [rawText]);

  if (!open) return null;

  const toggleKey = (key) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSubmitPaste = async () => {
    if (parsedStops.length === 0) {
      setError('Enter at least one valid line: Name | Phone | Address | Parcel | Notes');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onBulkAdd(parsedStops);
      setRawText('');
      onClose();
    } catch (err) {
      setError(err.message || 'Bulk add failed');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitCms = async () => {
    const stops = [];
    for (const p of candidates.parcels) {
      if (selectedKeys.has(`p-${p.parcel_id}`)) {
        stops.push({
          devotee_id: p.devotee_id,
          parcel_id: p.parcel_id,
          devotee_name: p.full_name,
          phone: p.contact_no || 'N/A',
          address: p.full_address || p.town_city || 'Durgapur',
          city: p.town_city || 'Durgapur',
          latitude: p.latitude || null,
          longitude: p.longitude || null,
          parcel_details: p.parcel_category || 'Prasadam Parcel',
          parcel_count: 1,
          special_instructions: p.remarks || '',
        });
      }
    }
    for (const d of candidates.devotees) {
      if (selectedKeys.has(`d-${d.devotee_id}`)) {
        stops.push({
          devotee_id: d.devotee_id,
          devotee_name: d.full_name,
          phone: d.contact_no || 'N/A',
          address: d.full_address || d.town_city || 'Durgapur',
          city: d.town_city || 'Durgapur',
          latitude: d.latitude || null,
          longitude: d.longitude || null,
          parcel_details: 'Prasadam & Spiritual Books',
          parcel_count: 1,
        });
      }
    }
    if (stops.length === 0) {
      setError('Select at least one parcel or devotee to import.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onBulkAdd(stops);
      onClose();
    } catch (err) {
      setError(err.message || 'Import failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200 sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Bulk Add Devotees to Route
            </h3>
            <p className="text-xs text-slate-500">
              Paste multiple addresses at once or import pending parcels/devotees from CMS.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mb-4 flex gap-2">
          <button
            type="button"
            onClick={() => setTab('paste')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              tab === 'paste'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            Paste / CSV List
          </button>
          <button
            type="button"
            onClick={() => setTab('cms')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              tab === 'cms'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Import from CMS Database
          </button>
        </div>

        {error && (
          <div className="mb-3 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
            {error}
          </div>
        )}

        {tab === 'paste' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-600">
                Format: <code>Name | Phone | Address | Parcel | Instructions</code>
              </span>
              <button
                type="button"
                onClick={() => setRawText(SAMPLE_PASTE_TEXT)}
                className="font-bold text-blue-600 hover:underline"
              >
                Fill Example
              </button>
            </div>
            <textarea
              rows={6}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={SAMPLE_PASTE_TEXT}
              className="w-full rounded-2xl border border-slate-300 p-3 font-mono text-xs focus:border-blue-500 focus:outline-none"
            />
            {parsedStops.length > 0 && (
              <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700 ring-1 ring-slate-200">
                <strong>{parsedStops.length}</strong> devotee stop(s) ready to geocode &amp; add.
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || parsedStops.length === 0}
                onClick={handleSubmitPaste}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? 'Geocoding & Adding...' : `Add ${parsedStops.length} Stop(s)`}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={cmsQuery}
                onChange={(e) => setCmsQuery(e.target.value)}
                placeholder="Search pending parcels or devotees by name, phone, city..."
                className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-xs focus:border-blue-500 focus:outline-none"
              />
            </div>

            {cmsLoading ? (
              <div className="flex items-center justify-center py-8 text-xs text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading CMS records...
              </div>
            ) : (
              <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
                {candidates.parcels.length > 0 && (
                  <div>
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                      <Package className="h-3.5 w-3.5" />
                      Pending Parcels ({candidates.parcels.length})
                    </div>
                    <div className="space-y-1.5">
                      {candidates.parcels.map((p) => {
                        const key = `p-${p.parcel_id}`;
                        const checked = selectedKeys.has(key);
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => toggleKey(key)}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-left text-xs transition ${
                              checked
                                ? 'border-blue-500 bg-blue-50/70'
                                : 'border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900">
                                {p.full_name}{' '}
                                <span className="font-mono text-[10px] text-slate-400">
                                  {p.parcel_code}
                                </span>
                              </div>
                              <div className="truncate text-[11px] text-slate-500">
                                {p.full_address || p.town_city || 'No address'}
                              </div>
                            </div>
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                                checked
                                  ? 'border-blue-600 bg-blue-600 text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {checked && <Check className="h-3.5 w-3.5" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {candidates.devotees.length > 0 && (
                  <div>
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                      <Users className="h-3.5 w-3.5" />
                      Devotees with Address ({candidates.devotees.length})
                    </div>
                    <div className="space-y-1.5">
                      {candidates.devotees.map((d) => {
                        const key = `d-${d.devotee_id}`;
                        const checked = selectedKeys.has(key);
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => toggleKey(key)}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-left text-xs transition ${
                              checked
                                ? 'border-blue-500 bg-blue-50/70'
                                : 'border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900">{d.full_name}</div>
                              <div className="truncate text-[11px] text-slate-500">
                                {d.full_address || d.town_city}
                              </div>
                            </div>
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                                checked
                                  ? 'border-blue-600 bg-blue-600 text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {checked && <Check className="h-3.5 w-3.5" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {candidates.parcels.length === 0 && candidates.devotees.length === 0 && (
                  <p className="py-6 text-center text-xs text-slate-400">
                    No matching CMS parcels or devotees found.
                  </p>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || selectedKeys.size === 0}
                onClick={handleSubmitCms}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? 'Importing...' : `Import ${selectedKeys.size} Selected`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
