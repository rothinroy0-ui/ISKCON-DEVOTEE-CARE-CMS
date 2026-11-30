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
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 28;
  const maroon = [153, 27, 27];
  const slate = [100, 116, 139];
  const dark = [15, 23, 42];
  const lines = footer(title, filters, generatedAt);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...maroon);
  doc.text('ISKCON Durgapur — Report', margin, 36);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...dark);
  doc.text(lines[0], margin, 52);
  doc.setTextColor(...slate);
  doc.text(lines[1], margin, 64);
  doc.text(lines[2], margin, 76);
  doc.text(`Records: ${rows.length}`, pageWidth - margin, 52, { align: 'right' });

  doc.setDrawColor(...maroon);
  doc.setLineWidth(1.2);
  doc.line(margin, 84, pageWidth - margin, 84);

  autoTable(doc, {
    startY: 94,
    head: [headers],
    body: rows,
    theme: 'grid',
    styles: { fontSize: 7, cellPadding: 4, overflow: 'linebreak', valign: 'middle' },
    headStyles: { fillColor: [241, 245, 249], textColor: dark, fontStyle: 'bold', fontSize: 7.5 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    tableWidth: 'auto',
    margin: { left: margin, right: margin, bottom: 36 },
  });

  const pageCount = doc.internal.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...slate);
    doc.text('ISKCON Radhapur Devotee Care · Report', margin, pageHeight - 14);
    doc.text(`${page}/${pageCount}`, pageWidth - margin, pageHeight - 14, { align: 'right' });
  }
  doc.save(filename);
}

export async function exportReport({ format = 'xlsx', ...args }) {
  if (format === 'pdf') return exportPdfFile(args);
  if (format === 'csv') return exportCsvFile(args);
  return exportExcelFile(args);
}
