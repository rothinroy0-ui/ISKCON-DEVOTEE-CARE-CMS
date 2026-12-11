async function loadLogoDataUrl() {
  try {
    const res = await fetch('/logo.png');
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function formatInr(amount) {
  return `Rs. ${Number(amount || 0).toLocaleString('en-IN')}`;
}

export async function downloadGitaDaanReceiptPdf(donation, config = {}) {
  const [{ jsPDF }, { default: autoTable }, logoData] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    loadLogoDataUrl(),
  ]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 40;

  // Top devotional banner bar
  doc.setFillColor(194, 65, 12); // saffron-700
  doc.rect(0, 0, pageWidth, 8, 'F');

  if (logoData) {
    try {
      doc.addImage(logoData, 'PNG', margin, 24, 52, 52);
    } catch {
      // skip if logo cannot render
    }
  }

  const textStartX = logoData ? margin + 66 : margin;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(154, 52, 18);
  doc.text(config.templeName || 'ISKCON Durgapur (Radhapur)', textStartX, 42);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text('Bhagavad-gita Daan Seva — Donation Acknowledgment Receipt', textStartX, 58);
  if (config.urn80g) {
    doc.setFontSize(8.5);
    doc.text(`80G Reg / URN: ${config.urn80g}`, textStartX, 72);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`Receipt No: ${donation.receipt_no || `GD-${donation.id}`}`, pageWidth - margin, 42, {
    align: 'right',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  const dtStr = donation.created_at
    ? new Date(donation.created_at).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      })
    : new Date().toLocaleDateString('en-IN');
  doc.text(`Date: ${dtStr}`, pageWidth - margin, 57, { align: 'right' });
  doc.text(`Status: ${donation.payment_status || 'Pending Verification'}`, pageWidth - margin, 71, {
    align: 'right',
  });

  doc.setDrawColor(234, 88, 12);
  doc.setLineWidth(1.2);
  doc.line(margin, 90, pageWidth - margin, 90);

  // Donor Info Card
  doc.setFillColor(255, 247, 237);
  doc.roundedRect(margin, 106, pageWidth - margin * 2, 104, 6, 6, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(154, 52, 18);
  doc.text('DONOR & SANKALPA DETAILS', margin + 14, 124);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text(`Donor Name: ${donation.donor_name || '-'}`, margin + 14, 144);
  doc.text(`Mobile: ${donation.donor_phone || '-'}`, margin + 14, 160);
  doc.text(`Email: ${donation.donor_email || '-'}`, margin + 14, 176);
  doc.text(`City: ${donation.donor_city || '-'}`, margin + 14, 192);

  const rightColX = pageWidth / 2 + 10;
  doc.text(`Payment Mode: ${donation.payment_mode || '-'}`, rightColX, 144);
  doc.text(`UTR / Ref No: ${donation.transaction_ref || '-'}`, rightColX, 160);
  doc.text(`Gotra: ${donation.gotra || '-'}`, rightColX, 176);
  doc.text(`PAN (80G): ${donation.donor_pan || '-'}`, rightColX, 192);

  let yPos = 224;
  if (donation.preferred_language) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Preferred Language: ${donation.preferred_language}`, margin, yPos);
    yPos += 16;
  }
  if (donation.sankalpa_purpose) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Sankalpa: ${donation.sankalpa_purpose}`, margin, yPos);
    yPos += 18;
  }

  // Itemized Table
  const items = Array.isArray(donation.items_json) ? donation.items_json : [];
  const rows = items.map((item, idx) => [
    String(idx + 1),
    item.title || item.code,
    item.language || '-',
    String(item.quantity || 1),
    String(item.total_copies || item.quantity || 1),
    formatInr(item.unit_amount),
    formatInr(item.line_total),
  ]);

  if (Number(donation.custom_amount) > 0) {
    rows.push([
      String(rows.length + 1),
      'General Gita Daan Seva (Custom Contribution)',
      '-',
      '1',
      '-',
      formatInr(donation.custom_amount),
      formatInr(donation.custom_amount),
    ]);
  }

  autoTable(doc, {
    startY: yPos,
    margin: { left: margin, right: margin },
    head: [['#', 'Gita Seva Item', 'Language', 'Qty', 'Copies', 'Rate', 'Amount']],
    body: rows,
    theme: 'grid',
    headStyles: { fillColor: [194, 65, 12], textColor: 255, fontSize: 9, fontStyle: 'bold' },
    bodyStyles: { fontSize: 9, textColor: [30, 41, 59] },
    columnStyles: {
      0: { cellWidth: 26, halign: 'center' },
      3: { cellWidth: 36, halign: 'center' },
      4: { cellWidth: 46, halign: 'center' },
      5: { cellWidth: 68, halign: 'right' },
      6: { cellWidth: 74, halign: 'right', fontStyle: 'bold' },
    },
  });

  const finalY = (doc.lastAutoTable?.finalY || yPos + 60) + 20;

  doc.setFillColor(240, 253, 244);
  doc.roundedRect(margin, finalY, pageWidth - margin * 2, 46, 6, 6, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(21, 128, 61);
  doc.text(`Total Bhagavad-gitas Sponsored: ${donation.total_gitas || 0} Copies`, margin + 14, finalY + 28);
  doc.setFontSize(12);
  doc.text(`Total Contribution: ${formatInr(donation.total_amount)}`, pageWidth - margin - 14, finalY + 28, {
    align: 'right',
  });

  // Footer quote
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(
    '"If one offers Me with love and devotion a leaf, a flower, fruit, or water, I will accept it." — Bhagavad-gita 9.26',
    pageWidth / 2,
    finalY + 76,
    { align: 'center' }
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    'Hare Krishna! Thank you for supporting Srila Prabhupada\'s Bhagavad-gita distribution mission.',
    pageWidth / 2,
    finalY + 92,
    { align: 'center' }
  );

  doc.save(`${donation.receipt_no || `Gita_Daan_${donation.id}`}.pdf`);
}

export function buildGitaDaanWhatsAppUrl(donation, config = {}) {
  const rawPhone = String(donation.donor_phone || '').replace(/\D/g, '');
  const waPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
  const items = Array.isArray(donation.items_json) ? donation.items_json : [];
  const itemLines = items
    .map((it) => `• ${it.title} x ${it.quantity} = ₹${Number(it.line_total || 0).toLocaleString('en-IN')}`)
    .join('\n');

  const lines = [
    `Hare Krishna ${donation.donor_name}! 🙏`,
    `Thank you for your sacred contribution towards *Gita Daan Seva* at *${config.templeName || 'ISKCON Durgapur (Radhapur)'}*.`,
    '',
    `*Receipt No:* ${donation.receipt_no || `GD-${donation.id}`}`,
    `*Total Gitas Sponsored:* ${donation.total_gitas || 0}`,
    `*Total Amount:* ₹${Number(donation.total_amount || 0).toLocaleString('en-IN')} (${donation.payment_mode})`,
    `*Status:* ${donation.payment_status}`,
    itemLines ? `\n*Offerings:*\n${itemLines}` : '',
    donation.preferred_language ? `*Preferred Language:* ${donation.preferred_language}` : '',
    '',
    'May Sri Sri Radha Madhav & Lord Sri Krishna bless you and your family abundantly! 🌸',
  ]
    .filter((l) => l !== null && l !== undefined)
    .join('\n');

  return `https://wa.me/${waPhone}?text=${encodeURIComponent(lines)}`;
}

export async function exportGitaDaanExcel(donations = []) {
  const XLSX = await import('xlsx');
  const rows = donations.map((d, index) => {
    const items = Array.isArray(d.items_json) ? d.items_json : [];
    const itemsSummary = items.map((i) => `${i.title} (${i.quantity})`).join(', ');
    return {
      'S.No': index + 1,
      'Receipt No': d.receipt_no || '',
      Date: d.created_at ? new Date(d.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '',
      'Donor Name': d.donor_name || '',
      Phone: d.donor_phone || '',
      Email: d.donor_email || '',
      City: d.donor_city || '',
      Gotra: d.gotra || '',
      PAN: d.donor_pan || '',
      'Preferred Language': d.preferred_language || '',
      'Gita Items': itemsSummary || (d.custom_amount ? 'Custom Contribution' : ''),
      'Total Gitas': Number(d.total_gitas || 0),
      'Custom Amount (INR)': Number(d.custom_amount || 0),
      'Total Amount (INR)': Number(d.total_amount || 0),
      'Payment Mode': d.payment_mode || '',
      'UTR / Reference': d.transaction_ref || '',
      Status: d.payment_status || '',
      Source: d.source === 'public' ? 'Public Link' : 'CMS Portal',
      'Collected By': d.collected_by_name || '',
      'Verified By': d.verified_by_name || '',
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Gita Daan');
  const dateStr = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `ISKCON_Durgapur_Gita_Daan_${dateStr}.xlsx`);
}

export async function exportGitaDaanLedgerPdf(donations = [], config = {}, { subtitle = '' } = {}) {
  const [{ jsPDF }, { default: autoTable }, logoData] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    loadLogoDataUrl(),
  ]);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 30;

  doc.setFillColor(194, 65, 12);
  doc.rect(0, 0, pageWidth, 6, 'F');

  if (logoData) {
    try {
      doc.addImage(logoData, 'PNG', margin, 16, 40, 40);
    } catch {
      // skip if logo cannot render
    }
  }

  const titleX = logoData ? margin + 50 : margin;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(154, 52, 18);
  doc.text(`${config.templeName || 'ISKCON Durgapur (Radhapur)'} — Gita Daan Ledger`, titleX, 32);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  const generatedStr = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
  doc.text(
    subtitle || `Bhagavad-gita Daan Donations Report · ${donations.length} record${donations.length === 1 ? '' : 's'}`,
    titleX,
    47
  );
  doc.text(`Generated: ${generatedStr}`, pageWidth - margin, 32, { align: 'right' });

  const totalAmount = donations
    .filter((d) => d.payment_status !== 'Cancelled')
    .reduce((acc, d) => acc + Number(d.total_amount || 0), 0);
  const verifiedAmount = donations
    .filter((d) => d.payment_status === 'Verified')
    .reduce((acc, d) => acc + Number(d.total_amount || 0), 0);
  const totalGitas = donations
    .filter((d) => d.payment_status !== 'Cancelled')
    .reduce((acc, d) => acc + Number(d.total_gitas || 0), 0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(21, 128, 61);
  doc.text(
    `Total Gitas: ${totalGitas.toLocaleString('en-IN')}   |   Total Amount: ${formatInr(totalAmount)}   |   Verified: ${formatInr(verifiedAmount)}`,
    pageWidth - margin,
    47,
    { align: 'right' }
  );

  doc.setDrawColor(234, 88, 12);
  doc.setLineWidth(1);
  doc.line(margin, 62, pageWidth - margin, 62);

  const body = donations.map((d, index) => {
    const itemsArr = Array.isArray(d.items_json) ? d.items_json : [];
    const itemsText = itemsArr
      .map((it) => `${it.title}${it.category === 'pack' && it.language ? ` (${it.language})` : ''} x${it.quantity}`)
      .join(', ');
    const fullItems =
      itemsText && Number(d.custom_amount) > 0
        ? `${itemsText}, Custom ${formatInr(d.custom_amount)}`
        : itemsText || (Number(d.custom_amount) > 0 ? `Custom ${formatInr(d.custom_amount)}` : '-');
    const dateLabel = d.created_at
      ? new Date(d.created_at).toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          timeZone: 'Asia/Kolkata',
        })
      : '';
    const paymentLabel = d.transaction_ref
      ? `${d.payment_mode}\n${d.transaction_ref}`
      : d.payment_mode || '-';

    return [
      String(index + 1),
      `${d.receipt_no || ''}\n${dateLabel}`,
      `${d.donor_name || ''}${d.donor_city ? `\n${d.donor_city}` : ''}`,
      d.donor_phone || '',
      d.preferred_language || '-',
      fullItems,
      String(d.total_gitas || 0),
      formatInr(d.total_amount),
      paymentLabel,
      d.payment_status || '',
    ];
  });

  autoTable(doc, {
    startY: 72,
    margin: { left: margin, right: margin, bottom: 32 },
    head: [['S.No', 'Receipt / Date', 'Donor', 'Phone', 'Language', 'Offerings', 'Gitas', 'Amount', 'Payment / Ref', 'Status']],
    body,
    theme: 'grid',
    headStyles: { fillColor: [194, 65, 12], textColor: 255, fontSize: 8.5, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59], valign: 'top' },
    alternateRowStyles: { fillColor: [255, 251, 245] },
    columnStyles: {
      0: { cellWidth: 30, halign: 'center', fontStyle: 'bold' },
      1: { cellWidth: 74 },
      2: { cellWidth: 100 },
      3: { cellWidth: 66 },
      4: { cellWidth: 62 },
      5: { cellWidth: 170 },
      6: { cellWidth: 36, halign: 'center', fontStyle: 'bold' },
      7: { cellWidth: 64, halign: 'right', fontStyle: 'bold' },
      8: { cellWidth: 88 },
      9: { cellWidth: 70 },
    },
    didDrawPage: () => {
      const pageCount = doc.internal.getNumberOfPages();
      const pageCurrent = doc.internal.getCurrentPageInfo().pageNumber;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `ISKCON Durgapur (Radhapur) — Gita Daan Ledger`,
        margin,
        pageHeight - 14
      );
      doc.text(`Page ${pageCurrent} of ${pageCount}`, pageWidth - margin, pageHeight - 14, {
        align: 'right',
      });
    },
  });

  const dateStr = new Date().toISOString().slice(0, 10);
  doc.save(`ISKCON_Durgapur_Gita_Daan_Ledger_${dateStr}.pdf`);
}
