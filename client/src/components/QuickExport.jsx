import React, { useState } from 'react';
import { Download, FileSpreadsheet, FileText, Table2 } from 'lucide-react';
import { exportReport } from '../utils/reportExport';

export default function QuickExport({ rows = [], headers = [], title = 'Report', filename = 'report', filters = {}, label = 'Export', compact = true }) {
  const [open, setOpen] = useState(false);
  const data = rows.map((r) => headers.map((h) => r[h.key] ?? ''));

  const run = async (format) => {
    setOpen(false);
    await exportReport({
      format,
      title,
      headers: headers.map((h) => h.label),
      rows: data,
      filters,
      filename: `${filename}.${format === 'xlsx' ? 'xlsx' : format}`,
    });
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={rows.length === 0}
        className={compact
          ? 'inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40'
          : 'inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40'}
      >
        <Download className="h-3.5 w-3.5" /> {label}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-36 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          <button type="button" onClick={() => run('xlsx')} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50"><FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" /> Excel</button>
          <button type="button" onClick={() => run('pdf')} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50"><FileText className="h-3.5 w-3.5 text-rose-600" /> PDF</button>
          <button type="button" onClick={() => run('csv')} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50"><Table2 className="h-3.5 w-3.5 text-indigo-600" /> CSV</button>
        </div>
      )}
    </div>
  );
}
