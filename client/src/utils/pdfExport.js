const INDIGO = [79, 70, 229];
const SLATE_900 = [15, 23, 42];
const SLATE_500 = [100, 116, 139];
const SLATE_200 = [226, 232, 240];
const SLATE_50 = [248, 250, 252];

const PAGE_MARGIN = 40;

let logoDataUrlCache = null;

async function getLogoDataUrl() {
  if (logoDataUrlCache) return logoDataUrlCache;
  const res = await fetch('/logo.png');
  if (!res.ok) throw new Error('Logo not found');
  const blob = await res.blob();
  logoDataUrlCache = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read logo'));
    reader.readAsDataURL(blob);
  });
  return logoDataUrlCache;
}

function addPdfWatermark(doc, logoDataUrl) {
  if (!logoDataUrl) return;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const size = Math.min(pageWidth, pageHeight) * 0.68;
  const x = (pageWidth - size) / 2;
  const y = (pageHeight - size) / 2;
  try {
    doc.setGState(new doc.GState({ opacity: 0.3 }));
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
    subtitle: subtitle || 'Devotee Directory — Name, Birthday, Phone & Address',
    dateColumnLabel: 'BIRTHDAY',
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

export async function exportCelebrationPdf({
  subtitle,
  dateColumnLabel,
  rows,
  filename,
  formatDate = true,
}) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const watermarkLogo = await getLogoDataUrl().catch(() => null);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 28;
  const maroon = [153, 27, 27];

  const generatedStr = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  // Title & Subtitle (Left)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...maroon);
  doc.text('ISKCON Durgapur — Seva Portal', margin, 36);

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

  // Maroon divider line
  doc.setDrawColor(...maroon);
  doc.setLineWidth(1.2);
  doc.line(margin, 60, pageWidth - margin, 60);

  autoTable(doc, {
    startY: 70,
    head: [['S.NO.', 'DEVOTEE NAME', dateColumnLabel, 'PHONE', 'ADDRESS', 'CHECK']],
    body: rows.map((r, idx) => [
      String(idx + 1),
      r.name,
      formatDate ? formatReadableDate(r.date) : (r.date || ''),
      r.phone || '',
      r.address || '',
      '',
    ]),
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
      fillColor: [241, 245, 249],
      textColor: SLATE_900,
      fontStyle: 'bold',
      fontSize: 8,
      halign: 'center',
      lineColor: [203, 213, 225],
      lineWidth: 0.5,
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 32, halign: 'center' },
      1: { cellWidth: 130 },
      2: { cellWidth: 80, halign: 'center' },
      3: { cellWidth: 68, halign: 'center' },
      5: { cellWidth: 38, halign: 'center' },
    },
    didDrawCell: (data) => {
      if (data.section === 'body' && data.column.index === 5) {
        const size = 9;
        doc.setDrawColor(...SLATE_500);
        doc.setLineWidth(0.6);
        doc.rect(
          data.cell.x + data.cell.width / 2 - size / 2,
          data.cell.y + data.cell.height / 2 - size / 2,
          size,
          size
        );
      }
    },
    margin: { left: margin, right: margin, bottom: 36 },
  });

  const pageCount = doc.internal.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    addPdfWatermark(doc, watermarkLogo);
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
  { subtitle = '', filename, monthLabel = '' } = {}
) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const watermarkLogo = await getLogoDataUrl().catch(() => null);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 24;
  const maroon = [153, 27, 27];
  const today = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const rows = Array.isArray(parcels) ? parcels : [];

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...maroon);
  doc.text('ISKCON Durgapur — Parcel Management Report', margin, 36);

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

  autoTable(doc, {
    startY: tableStartY,
    head: [[
      'NO',
      'DEVOTEE NAME',
      'MOBILE NUMBER',
      'CITY',
      'ADDRESS',
      'CATEGORY',
    ]],
    body: rows.map((p, idx) => [
      String(idx + 1),
      cell(p.full_name),
      cell(p.contact_no || p.whatsapp_no),
      cell(p.town_city),
      cell([p.full_address, p.town_city].filter(Boolean).join(', ')),
      cell(p.parcel_category),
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
      fillColor: [241, 245, 249],
      textColor: SLATE_900,
      fontStyle: 'bold',
      fontSize: 7.5,
      halign: 'center',
      lineColor: [203, 213, 225],
      lineWidth: 0.5,
    },
    alternateRowStyles: { fillColor: SLATE_50 },
    // No fixed cell widths: AutoTable sizes columns from the content and fits
    // them to the page, so long names or categories wrap instead of overflowing.
    tableWidth: 'auto',
    columnStyles: {
      0: { halign: 'center' },
      1: { minCellWidth: 95 },
      2: { halign: 'center', minCellWidth: 85 },
      4: { minCellWidth: 120 },
      5: { minCellWidth: 85 },
    },
    margin: { left: margin, right: margin, bottom: 36 },
    didDrawPage: () => {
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
    addPdfWatermark(doc, watermarkLogo);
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
