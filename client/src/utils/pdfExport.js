import { parcelDisplayStatus } from './parcelStatus.js';

const INDIGO = [79, 70, 229];
const SLATE_900 = [15, 23, 42];
const SLATE_500 = [100, 116, 139];
const SLATE_200 = [226, 232, 240];
const SLATE_50 = [248, 250, 252];

// Each PDF category gets its own colour so a printed page is identifiable at a
// glance: Birthday = blue, Anniversary = red, Parcel = green, Report = brown.
const PDF_ACCENTS = {
  blue: { main: [37, 99, 235], soft: [239, 246, 255], dark: [30, 64, 175] },
  red: { main: [220, 38, 38], soft: [254, 242, 242], dark: [153, 27, 27] },
  green: { main: [22, 163, 74], soft: [240, 253, 244], dark: [21, 128, 61] },
  brown: { main: [146, 64, 14], soft: [255, 247, 237], dark: [120, 53, 15] },
  bw: { main: [15, 23, 42], soft: [241, 245, 249], dark: [15, 23, 42] },
};

function pdfAccent(name) {
  return PDF_ACCENTS[name] || PDF_ACCENTS.brown;
}

const PAGE_MARGIN = 40;

let watermarkLogoCache = null;

async function getWatermarkLogoDataUrl() {
  if (watermarkLogoCache) return watermarkLogoCache;
  const res = await fetch('/logo.png');
  if (!res.ok) throw new Error('Logo not found');
  const blob = await res.blob();
  const original = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read logo'));
    reader.readAsDataURL(blob);
  });

  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not load logo image'));
      image.src = original;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    // Replace the "DURGAPUR" line in the logo with "RADHAPUR".
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, canvas.height * 0.82, canvas.width, canvas.height * 0.18);
    ctx.fillStyle = '#000000';
    ctx.font = `bold ${Math.round(canvas.width * 0.12)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RADHAPUR', canvas.width / 2, canvas.height * 0.92);
    watermarkLogoCache = canvas.toDataURL('image/png');
  } catch {
    watermarkLogoCache = original;
  }
  return watermarkLogoCache;
}

function addPdfWatermark(doc, logoDataUrl) {
  if (!logoDataUrl) return;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const size = Math.min(pageWidth, pageHeight) * 0.42;
  const x = (pageWidth - size) / 2;
  const y = (pageHeight - size) / 2;
  try {
    doc.setGState(new doc.GState({ opacity: 0.1 }));
    doc.addImage(logoDataUrl, 'PNG', x, y, size, size);
    doc.setGState(new doc.GState({ opacity: 1 }));
  } catch {
    // Older jsPDF builds may not support GState; skip rather than break export.
  }
}

function formatStatus(status) {
  if (!status) return '';
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function buildSubtitle(subtitle, count) {
  if (subtitle) return subtitle;
  return `ISKCON Durgapur · ${count} devotee${count === 1 ? '' : 's'} · Generated ${new Date().toLocaleString()}`;
}

export async function exportDevoteesPdf(devotees, { subtitle = '' } = {}) {
  const date = new Date().toISOString().slice(0, 10);
  await exportCelebrationPdf({
    subtitle: subtitle || 'Devotee Directory — Name, Phone & Address',
    dateColumnLabel: 'DATE OF BIRTH',
    includeDate: true,
    reportTitle: 'Devotee List',
    accent: 'brown',
    filename: `ISKCON_Durgapur_Devotees_${date}.pdf`,
    rows: devotees.map((d) => {
      const initName = (d.initiated_name || d.spiritual_name || '').trim();
      const legalName = (d.full_name || '').trim();
      const displayName = initName ? `${initName} (${legalName})` : legalName;
      const addr = (d.full_address || d.address || '').trim();
      const city = (d.town_city || d.city || '').trim();
      const fullAddr =
        addr && city && !addr.toLowerCase().includes(city.toLowerCase())
          ? `${addr}, ${city}`
          : addr || city;
      return {
        name: displayName,
        date: d.dob_iso || d.dob || '',
        phone: d.contact_no || d.phone || '',
        address: fullAddr,
        verified: Boolean(d.is_verified),
      };
    }),
  });
}

function formatReadableDate(raw) {
  if (!raw) return '';
  const dt = new Date(raw);
  if (!Number.isNaN(dt.getTime())) {
    const day = dt.getDate();
    const month = dt.toLocaleString('en-US', { month: 'long' });
    const year = dt.getFullYear();
    return `${day} ${month}, ${year}`;
  }
  return String(raw);
}

function monthNameFromDate(raw) {
  if (!raw) return '';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('en-US', { month: 'long' }).toUpperCase();
}

// The delivery month must come from the actual recorded wish date. When a
// report covers several delivery months, say so instead of inventing one.
function getDeliveryMonthLabel(rows) {
  const months = [
    ...new Set(rows.map((r) => monthNameFromDate(r.deliveryDate)).filter(Boolean)),
  ];
  if (months.length === 0) return 'NOT RECORDED';
  if (months.length === 1) return months[0];
  return 'MULTIPLE MONTHS';
}

export async function exportCelebrationPdf({
  subtitle,
  dateColumnLabel,
  rows,
  filename,
  formatDate = true,
  includeDate = true,
  includePinCode = false,
  reportTitle = 'Report',
  monthLabel = 'MONTH',
  reportMonth = '',
  accent = 'brown',
}) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const watermarkLogo = await getWatermarkLogoDataUrl().catch(() => null);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 28;
  const accentTheme = pdfAccent(accent);
  const maroon = accentTheme.main;

  const generatedStr = new Date().toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // Title & Subtitle (Left)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...maroon);
  doc.text(`ISKCON Radhapur — ${reportTitle}`, margin, 36);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_500);
  doc.text(subtitle, margin, 51);

  // Metadata (Right)
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_900);
  doc.text(`Generated: ${generatedStr}`, pageWidth - margin, 34, {
    align: 'right',
  });
  doc.text(`Records: ${rows.length}`, pageWidth - margin, 48, {
    align: 'right',
  });

  // Month labels: the report month on the left, the real recorded delivery
  // month on the right (never the PDF generation month).
  const deliveryMonthLabel = getDeliveryMonthLabel(rows);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...maroon);
  doc.text(`${monthLabel}: ${reportMonth || 'ALL MONTHS'}`, margin, 65);
  doc.text(
    `DELIVERY MONTH: ${deliveryMonthLabel}`,
    pageWidth - margin,
    65,
    { align: 'right' }
  );

  // Maroon divider line
  doc.setDrawColor(...maroon);
  doc.setLineWidth(1.2);
  doc.line(margin, 74, pageWidth - margin, 74);

  const head = ['S.NO.', 'DEVOTEE NAME'];
  if (includeDate) head.push(dateColumnLabel);
  if (includePinCode) head.push('PIN CODE');
  head.push('PHONE', 'ADDRESS', 'CHECK');
  const checkIndex = head.length - 1;
  const verifiedFlags = rows.map((r) =>
    typeof r.verified === 'boolean' ? r.verified : null
  );
  const body = rows.map((r, idx) => {
    let nameRaw = String(r.name || '');
    const dupMatch = nameRaw.match(/^(.*?)\s*\(([^)]+)\)\s*\(([^)]+)\)\s*$/);
    if (dupMatch && dupMatch[2].trim() === dupMatch[3].trim()) {
      nameRaw = `${dupMatch[1]} (${dupMatch[2]})`;
    }
    const nameMatch = nameRaw.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    const nameText = nameMatch
      ? `${nameMatch[1]}\n(${nameMatch[2]})`
      : nameRaw;
    const cells = [String(idx + 1), nameText];
    if (includeDate) {
      cells.push(formatDate ? formatReadableDate(r.date) : (r.date || ''));
    }
    if (includePinCode) {
      cells.push(r.pinCode || '');
    }
    cells.push(r.phone || '', r.address || '', '');
    return cells;
  });

  const columnStyles = {
    0: { cellWidth: 32, halign: 'center' },
    1: { cellWidth: includeDate ? 155 : 180 },
  };
  let colIndex = 2;
  if (includeDate) {
    columnStyles[colIndex] = { cellWidth: 80, halign: 'center' };
    colIndex += 1;
  }
  if (includePinCode) {
    columnStyles[colIndex] = { cellWidth: 56, halign: 'center' };
    colIndex += 1;
  }
  columnStyles[colIndex] = { cellWidth: 68, halign: 'center' };
  colIndex += 1;
  columnStyles[colIndex] = { minCellWidth: includeDate ? 90 : 150 };
  colIndex += 1;
  columnStyles[colIndex] = { halign: 'center' };

  autoTable(doc, {
    startY: 84,
    head: [head],
    body,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: { top: 5, right: 6, bottom: 5, left: 6 },
      textColor: SLATE_900,
      lineColor: [203, 213, 225],
      lineWidth: 0.5,
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: accentTheme.soft,
      textColor: accentTheme.dark,
      fontStyle: 'normal',
      fontSize: 8,
      halign: 'center',
      lineColor: [203, 213, 225],
      lineWidth: 0.5,
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles,
    didDrawCell: (data) => {
      if (data.section !== 'body' || data.column.index !== checkIndex) return;
      const size = 11;
      const cx = data.cell.x + data.cell.width / 2;
      const cy = data.cell.y + data.cell.height / 2;
      doc.setDrawColor(...SLATE_500);
      doc.setLineWidth(0.6);
      doc.rect(cx - size / 2, cy - size / 2, size, size);

      const verified = verifiedFlags[data.row.index];
      if (verified === true) {
        doc.setDrawColor(22, 163, 74);
        doc.setLineWidth(1.4);
        doc.line(cx - 3.5, cy, cx - 1, cy + 3);
        doc.line(cx - 1, cy + 3, cx + 4, cy - 3.5);
      } else if (verified === false) {
        doc.setDrawColor(220, 38, 38);
        doc.setLineWidth(1.4);
        doc.line(cx - 3, cy - 3, cx + 3, cy + 3);
        doc.line(cx + 3, cy - 3, cx - 3, cy + 3);
      }
      doc.setLineWidth(0.5);
    },
    didDrawPage: () => {
      addPdfWatermark(doc, watermarkLogo);
    },
    margin: { left: margin, right: margin, bottom: 36 },
  });

  const pageCount = doc.internal.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_500);
    doc.text(`${page}/${pageCount}`, pageWidth - margin, pageHeight - 16, {
      align: 'right',
    });
  }

  doc.save(filename);
}

// The PDF shows one of five broad stages instead of every raw workflow status.
function parcelStatusGroup(status) {
  const raw = String(status || '').trim().toLowerCase();
  if (raw === 'delivered') return 'Delivered';
  if (['returned', 'failed', 'rescheduled'].includes(raw)) return 'Return';
  if (raw === 'in transit') return 'In Transit';
  if (['handed over', 'volunteer assigned', 'out for delivery', 'dispatched'].includes(raw)) {
    return 'Dispatched';
  }
  return 'Ready to Dispatched';
}

// Parcel report uses a portrait layout; AutoTable fits columns to the page.
export async function exportParcelsPdf(
  parcels,
  {
    subtitle = '',
    filename,
    monthLabel = '',
    reportTitle = 'Parcel List',
    accent = 'green',
  } = {}
) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const watermarkLogo = await getWatermarkLogoDataUrl().catch(() => null);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 24;
  const accentTheme = pdfAccent(accent);
  const maroon = accentTheme.main;
  const today = new Date().toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const rows = Array.isArray(parcels) ? parcels : [];

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...maroon);
  doc.text(`ISKCON Radhapur — ${reportTitle}`, margin, 36);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_500);
  doc.text(subtitle || `${rows.length} parcel(s)`, margin, 51);

  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_900);
  doc.text(`Generated: ${today}`, pageWidth - margin, 34, { align: 'right' });
  doc.text(`Records: ${rows.length}`, pageWidth - margin, 48, { align: 'right' });

  if (monthLabel) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...maroon);
    doc.text(monthLabel, pageWidth - margin, 60, { align: 'right' });
  }

  const headerLineY = monthLabel ? 66 : 60;
  const tableStartY = headerLineY + 10;
  doc.setDrawColor(...maroon);
  doc.setLineWidth(1.2);
  doc.line(margin, headerLineY, pageWidth - margin, headerLineY);

  const cell = (value) => String(value ?? '').replace(/\r?\n/g, ' ').trim();
  const formatAddressCell = (p) => {
    const addr = String(p.full_address || '').trim();
    const city = String(p.town_city || '').trim();
    if (addr && city && addr.toLowerCase().includes(city.toLowerCase())) return addr;
    return [addr, city].filter(Boolean).join(', ');
  };
  const formatOccasionCell = (p) => {
    const isAnniv = /anniv/i.test(`${p.occasion || ''} ${p.parcel_category || ''}`);
    const raw = isAnniv
      ? p.anniversary_iso || p.anniversary_raw || p.anniversary_date || p.dob_iso || p.dob_raw || p.dob
      : p.dob_iso || p.dob_raw || p.dob;
    return formatReadableDate(raw);
  };
  const formatPdfTime = (raw) => {
    if (!raw) return '—';
    const s = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return formatReadableDate(s) || s;
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return s;
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    });
  };

  autoTable(doc, {
    startY: tableStartY,
    head: [[
      'NO',
      'DEVOTEE NAME',
      'OCCASION DATE',
      'MOBILE NUMBER',
      'CITY',
      'ADDRESS',
      'STATUS',
      'DISPATCH DATE & TIME',
      'DELIVERY DATE & TIME',
    ]],
    body: rows.map((p, idx) => [
      String(idx + 1),
      cell(p.full_name),
      cell(formatOccasionCell(p)),
      cell(p.contact_no || p.whatsapp_no),
      cell(p.town_city),
      cell(formatAddressCell(p)),
      cell(parcelDisplayStatus(p)),
      cell(formatPdfTime(p.dispatched_at || p.dispatch_date || p.assigned_at)),
      cell(formatPdfTime(p.delivered_at)),
    ]),
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      cellPadding: { top: 4, right: 5, bottom: 4, left: 5 },
      textColor: SLATE_900,
      lineColor: [203, 213, 225],
      lineWidth: 0.5,
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: accentTheme.soft,
      textColor: accentTheme.dark,
      fontStyle: 'normal',
      fontSize: 7.5,
      halign: 'center',
      lineColor: [203, 213, 225],
      lineWidth: 0.5,
    },
    alternateRowStyles: { fillColor: SLATE_50 },
    // No fixed cell widths: AutoTable sizes columns from the content and fits
    // them to the page, so long names or addresses wrap instead of overflowing.
    tableWidth: 'auto',
    columnStyles: {
      0: { halign: 'center' },
      1: { minCellWidth: 84 },
      2: { halign: 'center', minCellWidth: 66 },
      3: { halign: 'center', minCellWidth: 70 },
      4: { minCellWidth: 58 },
      5: { minCellWidth: 118 },
      6: { halign: 'center', minCellWidth: 58 },
      7: { halign: 'center', minCellWidth: 76 },
      8: { halign: 'center', minCellWidth: 76 },
    },
    margin: { left: margin, right: margin, bottom: 36 },
    didDrawPage: () => {
      addPdfWatermark(doc, watermarkLogo);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...SLATE_500);
      doc.text(
        'ISKCON Radhapur Devotee Care · Parcel Report',
        margin,
        pageHeight - 16
      );
    },
  });

  const pageCount = doc.internal.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_500);
    doc.text(`${page}/${pageCount}`, pageWidth - margin, pageHeight - 16, {
      align: 'right',
    });
  }

  doc.save(
    filename ||
      `ISKCON_Parcels_${new Date().toISOString().slice(0, 10)}.pdf`
  );
}

export async function exportStandardReportPdf({
  reportTitle = 'Report',
  subtitle = '',
  leftMeta = '',
  rightMeta = '',
  head = [],
  body = [],
  filename,
  accent = 'brown',
  orientation = 'portrait',
  columnStyles = {},
  footerLabel = '',
} = {}) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const watermarkLogo = await getWatermarkLogoDataUrl().catch(() => null);

  const doc = new jsPDF({ orientation, unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 28;
  const accentTheme = pdfAccent(accent);
  const mainColor = accentTheme.main;

  const generatedStr = new Date().toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // Title & Subtitle (Left)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...mainColor);
  doc.text(`ISKCON Radhapur — ${reportTitle}`, margin, 36);

  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_500);
    doc.text(subtitle, margin, 51);
  }

  // Metadata (Right)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_900);
  doc.text(`Generated: ${generatedStr}`, pageWidth - margin, 34, { align: 'right' });
  doc.text(`Records: ${body.length}`, pageWidth - margin, 48, { align: 'right' });

  let dividerY = 62;
  if (leftMeta || rightMeta) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...mainColor);
    if (leftMeta) doc.text(leftMeta, margin, 65);
    if (rightMeta) doc.text(rightMeta, pageWidth - margin, 65, { align: 'right' });
    dividerY = 74;
  }

  doc.setDrawColor(...mainColor);
  doc.setLineWidth(1.2);
  doc.line(margin, dividerY, pageWidth - margin, dividerY);

  autoTable(doc, {
    startY: dividerY + 10,
    head: [head],
    body,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: { top: 5, right: 6, bottom: 5, left: 6 },
      textColor: SLATE_900,
      lineColor: accent === 'bw' ? [148, 163, 184] : [203, 213, 225],
      lineWidth: 0.5,
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: accentTheme.soft,
      textColor: accentTheme.dark,
      fontStyle: 'bold',
      fontSize: 8,
      halign: 'center',
      lineColor: accent === 'bw' ? [100, 116, 139] : [203, 213, 225],
      lineWidth: 0.5,
    },
    alternateRowStyles: {
      fillColor: accent === 'bw' ? [248, 250, 252] : [248, 250, 252],
    },
    columnStyles,
    didDrawPage: () => {
      addPdfWatermark(doc, watermarkLogo);
      if (footerLabel) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(...SLATE_500);
        doc.text(footerLabel, margin, pageHeight - 16);
      }
    },
    margin: { left: margin, right: margin, bottom: 36 },
  });

  const pageCount = doc.internal.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_500);
    doc.text(`${page}/${pageCount}`, pageWidth - margin, pageHeight - 16, {
      align: 'right',
    });
  }

  doc.save(filename || `ISKCON_Report_${new Date().toISOString().slice(0, 10)}.pdf`);
}
