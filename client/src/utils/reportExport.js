export function filterSummary(filters = {}) {
  return Object.entries(filters)
    .filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== 'all')
    .map(([k, v]) => `${k}: ${v}`)
    .join(' · ');
}

function footer(title, filters, generatedAt) {
  return [
    title || 'ISKCON Durgapur Report',
    `Filters: ${filterSummary(filters) || 'All records'}`,
    `Generated: ${generatedAt || new Date().toLocaleString()}`,
  ];
}

export async function exportExcelFile({ filename, sheet = 'Report', title, headers, rows, filters = {}, generatedAt }) {
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet([
    ...footer(title, filters, generatedAt).map((line) => [line]),
    [],
    headers,
    ...rows,
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheet);
  XLSX.writeFile(wb, filename);
}

export async function exportCsvFile({ filename, title, headers, rows, filters = {}, generatedAt }) {
  const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    ...footer(title, filters, generatedAt).map((line) => [line].map(escape).join(',')),
    '',
    headers.map(escape).join(','),
    ...rows.map((r) => r.map(escape).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportPdfFile({ filename, title, headers, rows, filters = {}, generatedAt }) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const lines = footer(title, filters, generatedAt);
  doc.setFontSize(14);
  doc.text(lines[0], 40, 36);
  doc.setFontSize(8);
  doc.text(lines[1], 40, 52);
  doc.text(lines[2], 40, 64);
  autoTable(doc, {
    startY: 76,
    head: [headers],
    body: rows,
    theme: 'grid',
    styles: { fontSize: 7, cellPadding: 3 },
    headStyles: { fillColor: [79, 70, 229] },
  });
  doc.save(filename);
}

export async function exportReport({ format = 'xlsx', ...args }) {
  if (format === 'pdf') return exportPdfFile(args);
  if (format === 'csv') return exportCsvFile(args);
  return exportExcelFile(args);
}
