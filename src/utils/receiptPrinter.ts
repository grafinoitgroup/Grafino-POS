import { jsPDF } from 'jspdf';
import type {
  AroniumDocument,
  Branch,
  ReceiptPaperSize,
  StoreSettings,
} from '../types/pos';
import { formatMoney, formatQuantity, roundMoney } from './posEngine';
import {
  DEFAULT_BRIDGE_URL,
  extractJsBarcodeVectors,
  sendPdfJobToPCBridge,
  sendRawWebUsbBytes,
} from './printerBridge';

const METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  card: 'Credit/Debit Card',
  mobile: 'Mobile Wallet',
  credit: 'Customer Credit (Khata)',
  loyalty: 'Loyalty Points',
};

const DOC_TYPE_LABELS: Record<string, string> = {
  '100': 'GOODS RECEIVED NOTE (PURCHASE)',
  '200': 'TAX INVOICE',
  '220': 'CREDIT NOTE / SALES REFUND',
  '230': 'PROFORMA INVOICE',
  '300': 'INVENTORY COUNT SHEET',
  '400': 'LOSS & DAMAGE REPORT',
};

/**
 * Normalizes characters outside WinAnsiEncoding so built-in PDF Helvetica/Courier
 * fonts always render crisp currency symbols and separators with zero garbled glyphs.
 */
function toPdfSafeText(input: string): string {
  return (input || '')
    .replace(/₹/g, 'Rs.')
    .replace(/₨/g, 'Rs.')
    .replace(/₱/g, 'PHP ')
    .replace(/₦/g, 'NGN ')
    .replace(/₩/g, 'KRW ')
    .replace(/₺/g, 'TRY ')
    .replace(/৳/g, 'BDT ')
    .replace(/×/g, 'x')
    .replace(/·/g, '|')
    .replace(/—/g, '-')
    .replace(/–/g, '-')
    .replace(/…/g, '...');
}

function pdfMoney(amount: number, sym: string): string {
  return toPdfSafeText(formatMoney(amount, sym));
}

function sanitizeFilenameSegment(raw: string): string {
  return (raw || 'receipt').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48);
}

function getLogoFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  const lower = dataUrl.slice(0, 40).toLowerCase();
  if (lower.includes('image/jpeg') || lower.includes('image/jpg')) return 'JPEG';
  if (lower.includes('image/webp')) return 'WEBP';
  return 'PNG';
}

function fitSingleLine(doc: jsPDF, text: string, maxWidthMm: number): string {
  const safe = toPdfSafeText(text);
  if (!safe) return '';
  if (doc.getTextWidth(safe) <= maxWidthMm) return safe;
  let trimmed = safe;
  while (trimmed.length > 2 && doc.getTextWidth(`${trimmed}...`) > maxWidthMm) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}...`;
}

function drawVectorBarcode(
  doc: jsPDF,
  svgEl: SVGSVGElement | null | undefined,
  fallbackValue: string,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): void {
  const vectorBarcode = extractJsBarcodeVectors(svgEl ?? null);
  if (vectorBarcode) {
    const scale = Math.min(boxW / vectorBarcode.viewWidth, boxH / vectorBarcode.viewHeight);
    const drawW = vectorBarcode.viewWidth * scale;
    const drawH = vectorBarcode.viewHeight * scale;
    const offX = boxX + (boxW - drawW) / 2;
    const offY = boxY + (boxH - drawH) / 2;

    doc.setFillColor(0, 0, 0);
    for (const r of vectorBarcode.rects) {
      doc.rect(offX + r.x * scale, offY + r.y * scale, r.w * scale, r.h * scale, 'F');
    }

    doc.setFont('courier', 'bold');
    doc.setTextColor(0, 0, 0);
    for (const t of vectorBarcode.texts) {
      const fontPt = Math.max(5, Math.min(10, t.fontSize * scale * 2.83465));
      doc.setFontSize(fontPt);
      doc.text(toPdfSafeText(t.text), offX + t.x * scale, offY + t.y * scale, {
        align: t.align,
      });
    }
    return;
  }

  // Fallback code text if SVG wasn't mounted
  doc.setFont('courier', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  doc.text(toPdfSafeText(fallbackValue), boxX + boxW / 2, boxY + boxH / 2 + 1, {
    align: 'center',
  });
}

function computeTaxBuckets(document: AroniumDocument): Array<{
  rate: number;
  taxable: number;
  tax: number;
}> {
  const map = new Map<number, { taxable: number; tax: number }>();
  for (const line of document.items) {
    const rate = document.taxExempt ? 0 : line.taxRate;
    const prev = map.get(rate) ?? { taxable: 0, tax: 0 };
    map.set(rate, {
      taxable: roundMoney(prev.taxable + line.netBeforeTax),
      tax: roundMoney(prev.tax + line.taxAmount),
    });
  }
  return Array.from(map.entries()).map(([rate, bucket]) => ({
    rate,
    taxable: bucket.taxable,
    tax: bucket.tax,
  }));
}

export interface ReceiptPdfInput {
  document: AroniumDocument;
  branch: Branch;
  settings: StoreSettings;
  paperSize: ReceiptPaperSize;
  barcodeSvgEl?: SVGSVGElement | null;
}

export interface BuiltReceiptPdf {
  doc: jsPDF;
  filename: string;
  base64Pdf: string;
  paperWidthMm: number;
  isA4: boolean;
}

/**
 * Renders a 58mm or 80mm thermal receipt on a jsPDF instance and returns the final Y cursor.
 */
function renderThermalContent(
  doc: jsPDF,
  input: ReceiptPdfInput,
  paperWidthMm: number
): number {
  const { document, branch, settings, barcodeSvgEl } = input;
  const is58 = paperWidthMm <= 60;
  const sym = settings.currencySymbol || '$';
  const marginX = is58 ? 2.5 : 3.5;
  const usableW = paperWidthMm - marginX * 2;
  const centerX = paperWidthMm / 2;

  const titlePt = is58 ? 9.5 : 11.5;
  const bodyPt = is58 ? 6.8 : 7.8;
  const smallPt = is58 ? 6 : 6.9;
  const lineH = is58 ? 3.1 : 3.6;

  let y = is58 ? 4 : 5;

  const drawDashedRule = () => {
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    const step = 1.6;
    for (let x = marginX; x < paperWidthMm - marginX; x += step * 2) {
      doc.line(x, y, Math.min(x + step, paperWidthMm - marginX), y);
    }
    y += is58 ? 2.2 : 2.6;
  };

  const drawKeyValue = (
    left: string,
    right: string,
    bold = false,
    fontPt = bodyPt
  ) => {
    doc.setFont('courier', bold ? 'bold' : 'normal');
    doc.setFontSize(fontPt);
    doc.setTextColor(15, 23, 42);
    const safeRight = toPdfSafeText(right);
    const rightW = doc.getTextWidth(safeRight);
    const maxLeftW = Math.max(10, usableW - rightW - 2);
    const safeLeft = fitSingleLine(doc, left, maxLeftW);
    doc.text(safeLeft, marginX, y, { align: 'left' });
    doc.text(safeRight, paperWidthMm - marginX, y, { align: 'right' });
    y += lineH;
  };

  // Optional store logo
  if (settings.showLogoOnReceipt !== false && settings.logoDataUrl) {
    try {
      const logoH = is58 ? 9 : 12;
      const logoW = is58 ? 22 : 30;
      doc.addImage(
        settings.logoDataUrl,
        getLogoFormat(settings.logoDataUrl),
        centerX - logoW / 2,
        y,
        logoW,
        logoH,
        undefined,
        'FAST'
      );
      y += logoH + 2;
    } catch {
      // Ignore malformed data URLs cleanly
    }
  }

  // Store name & branch info
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(titlePt);
  doc.setTextColor(0, 0, 0);
  const companyLines = doc.splitTextToSize(
    toPdfSafeText(settings.companyName || 'GRAFINO POS'),
    usableW
  ) as string[];
  for (const ln of companyLines) {
    doc.text(ln, centerX, y, { align: 'center' });
    y += is58 ? 3.8 : 4.4;
  }

  doc.setFont('courier', 'normal');
  doc.setFontSize(smallPt);
  doc.setTextColor(51, 65, 85);
  const headerMeta = [
    branch.name,
    settings.address || branch.address,
    `Tel: ${settings.phone || branch.phone}`,
    settings.taxNumber || branch.taxNumber
      ? `Tax ID: ${settings.taxNumber || branch.taxNumber}`
      : '',
  ].filter(Boolean);

  for (const info of headerMeta) {
    const wrapped = doc.splitTextToSize(toPdfSafeText(info), usableW) as string[];
    for (const ln of wrapped) {
      doc.text(ln, centerX, y, { align: 'center' });
      y += is58 ? 2.7 : 3.1;
    }
  }

  if (settings.receiptHeader) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(smallPt);
    const wrapped = doc.splitTextToSize(
      toPdfSafeText(settings.receiptHeader),
      usableW
    ) as string[];
    for (const ln of wrapped) {
      doc.text(ln, centerX, y, { align: 'center' });
      y += is58 ? 2.7 : 3.1;
    }
  }

  y += 0.8;
  drawDashedRule();

  // Document meta
  drawKeyValue(
    'Document:',
    `${document.documentNumber}${document.type === '220' ? ' (REFUND)' : ''}`,
    true,
    smallPt
  );
  drawKeyValue('Date:', new Date(document.createdAt).toLocaleString(), false, smallPt);
  drawKeyValue('Register:', document.registerName, false, smallPt);
  drawKeyValue('Cashier:', document.cashierName, false, smallPt);
  if (document.customerName) {
    drawKeyValue('Customer:', document.customerName, true, smallPt);
  }
  if (document.relatedDocumentNumber) {
    drawKeyValue('Orig Ref:', document.relatedDocumentNumber, false, smallPt);
  }

  y += 0.5;
  drawDashedRule();

  // Item table header
  doc.setFont('courier', 'bold');
  doc.setFontSize(smallPt);
  doc.setTextColor(51, 65, 85);
  doc.text('ITEM', marginX, y);
  if (!is58) {
    doc.text('MRP', paperWidthMm - marginX - 18, y, { align: 'right' });
  }
  doc.text('NET', paperWidthMm - marginX, y, { align: 'right' });
  y += is58 ? 2.8 : 3.2;

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.15);
  doc.line(marginX, y - 1.4, paperWidthMm - marginX, y - 1.4);

  // Item lines
  for (const line of document.items) {
    doc.setFont('courier', 'bold');
    doc.setFontSize(bodyPt);
    doc.setTextColor(0, 0, 0);

    const netStr = pdfMoney(line.lineTotal, sym);
    const mrpStr = pdfMoney(line.mrp || line.retailPrice, sym);

    if (is58) {
      const maxItemW = Math.max(14, usableW - doc.getTextWidth(netStr) - 1.5);
      doc.text(fitSingleLine(doc, line.name, maxItemW), marginX, y);
      doc.text(netStr, paperWidthMm - marginX, y, { align: 'right' });
      y += lineH;
    } else {
      const maxItemW = Math.max(18, usableW - 34);
      doc.text(fitSingleLine(doc, line.name, maxItemW), marginX, y);
      doc.setFont('courier', 'normal');
      doc.setFontSize(smallPt);
      doc.setTextColor(100, 116, 139);
      doc.text(mrpStr, paperWidthMm - marginX - 18, y, { align: 'right' });
      doc.setFont('courier', 'bold');
      doc.setFontSize(bodyPt);
      doc.setTextColor(0, 0, 0);
      doc.text(netStr, paperWidthMm - marginX, y, { align: 'right' });
      y += lineH;
    }

    doc.setFont('courier', 'normal');
    doc.setFontSize(smallPt);
    doc.setTextColor(71, 85, 105);
    const qtyDetail = `${formatQuantity(line.quantity, line.isWeighed, line.unit)} x ${pdfMoney(
      line.unitPrice,
      sym
    )}${line.packLabel ? ` [${line.packLabel}]` : ''}`;
    doc.text(fitSingleLine(doc, qtyDetail, usableW), marginX, y);
    y += is58 ? 2.9 : 3.3;

    if (line.promoLabel) {
      doc.setTextColor(4, 120, 87);
      doc.text(fitSingleLine(doc, line.promoLabel, usableW), marginX, y);
      y += is58 ? 2.6 : 3.0;
    }
  }

  y += 0.6;
  drawDashedRule();

  // Totals
  const totalDiscount = roundMoney(
    document.itemDiscountsTotal +
      (document.promoDiscountsTotal || 0) +
      document.cartDiscountAmount
  );

  drawKeyValue('Gross Subtotal', pdfMoney(document.subtotal, sym), false, bodyPt);
  if (totalDiscount > 0) {
    drawKeyValue('Discounts & Promos', `-${pdfMoney(totalDiscount, sym)}`, false, bodyPt);
  }
  drawKeyValue(
    document.taxExempt ? 'Tax (EXEMPT)' : 'Tax / VAT',
    pdfMoney(document.taxTotal, sym),
    false,
    bodyPt
  );

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.25);
  doc.line(marginX, y - 1.2, paperWidthMm - marginX, y - 1.2);
  y += 1.2;

  drawKeyValue(
    document.type === '220' ? 'REFUND TOTAL' : 'GRAND TOTAL',
    pdfMoney(document.grandTotal, sym),
    true,
    is58 ? 8.5 : 10
  );

  if (settings.showMrpSavings && document.totalSavings > 0) {
    y += 0.6;
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, y - 2.6, usableW, is58 ? 4.8 : 5.4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(smallPt);
    doc.setTextColor(15, 23, 42);
    doc.text(
      fitSingleLine(
        doc,
        `YOU SAVED ${pdfMoney(document.totalSavings, sym)} ON MRP!`,
        usableW - 2
      ),
      centerX,
      y + (is58 ? 0.5 : 0.8),
      { align: 'center' }
    );
    y += is58 ? 4.2 : 4.8;
  }

  y += 0.6;
  drawDashedRule();

  // Tax breakdown
  const taxBuckets = computeTaxBuckets(document);
  doc.setFont('courier', 'bold');
  doc.setFontSize(smallPt);
  doc.setTextColor(30, 41, 59);
  doc.text('Tax Breakdown', marginX, y);
  y += is58 ? 2.8 : 3.2;
  for (const bucket of taxBuckets) {
    drawKeyValue(
      `VAT ${bucket.rate}% (Base ${pdfMoney(bucket.taxable, sym)})`,
      pdfMoney(bucket.tax, sym),
      false,
      smallPt
    );
  }

  y += 0.4;
  drawDashedRule();

  // Payment split
  doc.setFont('courier', 'bold');
  doc.setFontSize(smallPt);
  doc.setTextColor(15, 23, 42);
  doc.text('Payment Split', marginX, y);
  y += is58 ? 2.8 : 3.2;
  for (const p of document.payments) {
    drawKeyValue(
      p.label || METHOD_LABELS[p.method] || p.method,
      pdfMoney(p.amount, sym),
      false,
      smallPt
    );
  }
  drawKeyValue('Total Tendered', pdfMoney(document.totalPaid, sym), true, smallPt);
  drawKeyValue('CHANGE DUE', pdfMoney(document.changeDue, sym), true, bodyPt);

  y += 0.8;
  drawDashedRule();

  // Scannable receipt barcode
  if (settings.showReceiptBarcode) {
    const barW = usableW * 0.88;
    const barH = is58 ? 11 : 13;
    drawVectorBarcode(
      doc,
      barcodeSvgEl,
      document.documentNumber,
      centerX - barW / 2,
      y,
      barW,
      barH
    );
    y += barH + 2.5;
  }

  // Footer
  if (settings.receiptFooter) {
    doc.setFont('courier', 'normal');
    doc.setFontSize(smallPt);
    doc.setTextColor(71, 85, 105);
    const footerLines = doc.splitTextToSize(
      toPdfSafeText(settings.receiptFooter),
      usableW
    ) as string[];
    for (const ln of footerLines) {
      doc.text(ln, centerX, y, { align: 'center' });
      y += is58 ? 2.8 : 3.2;
    }
  }

  return y + (is58 ? 3 : 4);
}

/**
 * Generates an exact-millimeter A4 (210 x 297 mm) Tax Invoice PDF document.
 */
function buildA4InvoicePdf(input: ReceiptPdfInput): BuiltReceiptPdf {
  const { document, branch, settings, barcodeSvgEl } = input;
  const sym = settings.currencySymbol || '$';
  const pageW = 210;
  const pageH = 297;
  const margin = 14;
  const usableW = pageW - margin * 2;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  let y = margin;

  // Header Left: Logo + Company Details
  let leftY = y;
  if (settings.showLogoOnReceipt !== false && settings.logoDataUrl) {
    try {
      doc.addImage(
        settings.logoDataUrl,
        getLogoFormat(settings.logoDataUrl),
        margin,
        leftY,
        28,
        12,
        undefined,
        'FAST'
      );
      leftY += 14;
    } catch {
      // ignore invalid image
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(toPdfSafeText(settings.companyName || 'Grafino POS'), margin, leftY + 4);
  leftY += 8;

  if (settings.tagline) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(toPdfSafeText(settings.tagline), margin, leftY);
    leftY += 4.5;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const storeMetaLines = [
    branch.name,
    settings.address || branch.address,
    `Phone: ${settings.phone || branch.phone}${settings.email ? ` | Email: ${settings.email}` : ''}`,
    `Tax / VAT ID: ${settings.taxNumber || branch.taxNumber}`,
  ].filter(Boolean);

  for (const ln of storeMetaLines) {
    const wrapped = doc.splitTextToSize(toPdfSafeText(ln), 105) as string[];
    for (const part of wrapped) {
      doc.text(part, margin, leftY);
      leftY += 4;
    }
  }

  // Header Right: Invoice Title, Document Number, Meta, Barcode
  let rightY = y + 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(DOC_TYPE_LABELS[document.type] || 'TAX INVOICE', pageW - margin, rightY, {
    align: 'right',
  });
  rightY += 6;

  doc.setFont('courier', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(4, 120, 87);
  doc.text(`#${toPdfSafeText(document.documentNumber)}`, pageW - margin, rightY, {
    align: 'right',
  });
  rightY += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Issued: ${toPdfSafeText(new Date(document.createdAt).toLocaleString())}`,
    pageW - margin,
    rightY,
    { align: 'right' }
  );
  rightY += 4.2;
  doc.text(
    toPdfSafeText(`Register: ${document.registerName} | Cashier: ${document.cashierName}`),
    pageW - margin,
    rightY,
    { align: 'right' }
  );
  rightY += 3;

  if (settings.showReceiptBarcode) {
    drawVectorBarcode(
      doc,
      barcodeSvgEl,
      document.documentNumber,
      pageW - margin - 48,
      rightY,
      48,
      11
    );
    rightY += 13;
  }

  y = Math.max(leftY, rightY) + 3;

  // Heavy divider
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(margin, y, pageW - margin, y);
  y += 6;

  // Bill To & Settlement Summary Card
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.roundedRect(margin, y, usableW, 20, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(document.type === '100' ? 'SUPPLIER' : 'BILL TO', margin + 4, y + 5.5);
  doc.text('SETTLEMENT SUMMARY', pageW - margin - 4, y + 5.5, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    fitSingleLine(
      doc,
      document.entityName || document.customerName || 'Walk-In Retail Customer',
      100
    ),
    margin + 4,
    y + 11.5
  );

  doc.setFont('courier', 'bold');
  doc.setFontSize(12);
  doc.text(pdfMoney(document.grandTotal, sym), pageW - margin - 4, y + 11.5, {
    align: 'right',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    toPdfSafeText(
      `Price Tier: ${document.priceTier}${
        document.taxExempt ? ' | Tax Exempt Applied' : ''
      }`
    ),
    margin + 4,
    y + 16.5
  );
  doc.text(
    toPdfSafeText(`Status: ${document.status}`),
    pageW - margin - 4,
    y + 16.5,
    { align: 'right' }
  );

  y += 26;

  // Itemized Table Columns
  const colSku = margin + 2;
  const colDesc = margin + 28;
  const colQty = margin + 106;
  const colMrp = margin + 126;
  const colPrice = margin + 146;
  const colTax = margin + 163;
  const colTotal = pageW - margin - 2;

  const drawTableHeader = () => {
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, usableW, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text('SKU', colSku, y + 5);
    doc.text('Description', colDesc, y + 5);
    doc.text('Qty', colQty, y + 5, { align: 'right' });
    doc.text('MRP', colMrp, y + 5, { align: 'right' });
    doc.text('Unit Price', colPrice, y + 5, { align: 'right' });
    doc.text('Tax', colTax, y + 5, { align: 'right' });
    doc.text('Line Total', colTotal, y + 5, { align: 'right' });
    y += 9.5;
  };

  drawTableHeader();

  for (const line of document.items) {
    const hasSubNote = Boolean(line.packLabel || line.promoLabel);
    const rowH = hasSubNote ? 9.5 : 6.8;

    if (y + rowH > pageH - 42) {
      doc.addPage('a4', 'portrait');
      y = margin;
      drawTableHeader();
    }

    doc.setFont('courier', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(fitSingleLine(doc, line.sku, 24), colSku, y + 2.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(fitSingleLine(doc, line.name, 66), colDesc, y + 2.5);

    if (hasSubNote) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(
        fitSingleLine(
          doc,
          [line.packLabel, line.promoLabel].filter(Boolean).join(' | '),
          66
        ),
        colDesc,
        y + 6.2
      );
    }

    doc.setFont('courier', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    doc.text(
      toPdfSafeText(formatQuantity(line.quantity, line.isWeighed, line.unit)),
      colQty,
      y + 2.5,
      { align: 'right' }
    );
    doc.setTextColor(100, 116, 139);
    doc.text(pdfMoney(line.mrp || line.retailPrice, sym), colMrp, y + 2.5, {
      align: 'right',
    });
    doc.setTextColor(15, 23, 42);
    doc.text(pdfMoney(line.unitPrice, sym), colPrice, y + 2.5, { align: 'right' });
    doc.setTextColor(71, 85, 105);
    doc.text(pdfMoney(line.taxAmount, sym), colTax, y + 2.5, { align: 'right' });
    doc.setFont('courier', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(pdfMoney(line.lineTotal, sym), colTotal, y + 2.5, { align: 'right' });

    y += rowH;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.18);
    doc.line(margin, y - 1.5, pageW - margin, y - 1.5);
  }

  y += 5;
  if (y > pageH - 60) {
    doc.addPage('a4', 'portrait');
    y = margin;
  }

  // Bottom 2-column summary: Payment Breakdown (Left) + Totals (Right)
  const colGap = 10;
  const halfW = (usableW - colGap) / 2;
  const rightColX = margin + halfW + colGap;

  // Left box: Payment Breakdown
  let payY = y;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('Payment Breakdown', margin, payY);
  payY += 3;

  const payBoxHeight = Math.max(18, document.payments.length * 5.2 + 12);
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, payY, halfW, payBoxHeight, 1.5, 1.5, 'FD');

  let py = payY + 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  if (document.payments.length === 0) {
    doc.setTextColor(100, 116, 139);
    doc.text('No direct tenders recorded.', margin + 3, py);
    py += 5;
  } else {
    for (const p of document.payments) {
      doc.setTextColor(51, 65, 85);
      const label = `${p.label || METHOD_LABELS[p.method] || p.method}${
        p.reference ? ` (${p.reference})` : ''
      }`;
      doc.text(fitSingleLine(doc, label, halfW - 28), margin + 3, py);
      doc.setFont('courier', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(pdfMoney(p.amount, sym), margin + halfW - 3, py, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      py += 5.2;
    }
  }

  doc.setDrawColor(226, 232, 240);
  doc.line(margin + 3, py - 1.5, margin + halfW - 3, py - 1.5);
  py += 2.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(15, 23, 42);
  doc.text('Total Paid / Change Due', margin + 3, py);
  doc.setFont('courier', 'bold');
  doc.text(
    `${pdfMoney(document.totalPaid, sym)} / ${pdfMoney(document.changeDue, sym)}`,
    margin + halfW - 3,
    py,
    { align: 'right' }
  );

  // Right column: Financial Totals
  const totalDiscount = roundMoney(
    document.itemDiscountsTotal +
      (document.promoDiscountsTotal || 0) +
      document.cartDiscountAmount
  );
  let totY = y + 5;

  const drawTotalRow = (
    label: string,
    val: string,
    opts?: { bold?: boolean; size?: number; color?: [number, number, number] }
  ) => {
    const [r, g, b] = opts?.color ?? [71, 85, 105];
    doc.setFont('helvetica', opts?.bold ? 'bold' : 'normal');
    doc.setFontSize(opts?.size ?? 8.5);
    doc.setTextColor(r, g, b);
    doc.text(toPdfSafeText(label), rightColX, totY);
    doc.setFont('courier', opts?.bold ? 'bold' : 'normal');
    doc.text(val, pageW - margin, totY, { align: 'right' });
    totY += opts?.size && opts.size > 10 ? 7 : 5.2;
  };

  drawTotalRow('Gross Subtotal', pdfMoney(document.subtotal, sym));
  if (totalDiscount > 0) {
    drawTotalRow('Total Discounts & Promotions', `-${pdfMoney(totalDiscount, sym)}`, {
      color: [180, 83, 9],
    });
  }
  drawTotalRow(
    document.taxExempt ? 'Tax / VAT (EXEMPT)' : 'Tax / VAT',
    pdfMoney(document.taxTotal, sym)
  );
  if (document.totalSavings > 0) {
    drawTotalRow('Total Savings vs. MRP', pdfMoney(document.totalSavings, sym), {
      bold: true,
      color: [4, 120, 87],
    });
  }

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(rightColX, totY - 1.5, pageW - margin, totY - 1.5);
  totY += 3.5;

  drawTotalRow(
    document.type === '220' ? 'Refund Total' : 'Grand Total',
    pdfMoney(document.grandTotal, sym),
    { bold: true, size: 12, color: [15, 23, 42] }
  );

  // Footer
  const footerY = Math.min(pageH - 12, Math.max(payY + payBoxHeight, totY) + 12);
  if (settings.receiptFooter) {
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(margin, footerY - 5, pageW - margin, footerY - 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    const footerLines = doc.splitTextToSize(
      toPdfSafeText(settings.receiptFooter),
      usableW
    ) as string[];
    let fy = footerY;
    for (const ln of footerLines) {
      doc.text(ln, pageW / 2, fy, { align: 'center' });
      fy += 3.8;
    }
  }

  const dataUri = doc.output('datauristring');
  const base64Pdf = dataUri.includes(',') ? dataUri.split(',')[1] : dataUri;
  const safeDoc = sanitizeFilenameSegment(document.documentNumber);

  return {
    doc,
    filename: `Invoice_${safeDoc}_A4.pdf`,
    base64Pdf,
    paperWidthMm: 210,
    isA4: true,
  };
}

/**
 * Generates an exact-millimeter PDF for 58mm thermal, 80mm thermal, or A4 sheet.
 */
export function buildReceiptPdf(input: ReceiptPdfInput): BuiltReceiptPdf {
  if (input.paperSize === 'a4') {
    return buildA4InvoicePdf(input);
  }

  const paperWidthMm = input.paperSize === '58mm' ? 58 : 80;

  // Measure exact thermal roll height on a scratch jsPDF instance first
  const scratch = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [paperWidthMm, 1200],
  });
  const measuredHeight = Math.max(
    65,
    Math.ceil(renderThermalContent(scratch, input, paperWidthMm))
  );

  const orientation = paperWidthMm > measuredHeight ? 'landscape' : 'portrait';
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: [paperWidthMm, measuredHeight],
    compress: true,
  });

  renderThermalContent(doc, input, paperWidthMm);

  const dataUri = doc.output('datauristring');
  const base64Pdf = dataUri.includes(',') ? dataUri.split(',')[1] : dataUri;
  const safeDoc = sanitizeFilenameSegment(input.document.documentNumber);

  return {
    doc,
    filename: `Receipt_${safeDoc}_${input.paperSize}.pdf`,
    base64Pdf,
    paperWidthMm,
    isA4: false,
  };
}

/**
 * Sends raw ESC/POS receipt commands directly to a paired WebUSB thermal printer.
 */
export async function sendDirectWebUsbReceiptJob(params: {
  printerId: string;
  document: AroniumDocument;
  branch: Branch;
  settings: StoreSettings;
  paperSize: ReceiptPaperSize;
}): Promise<{ ok: boolean; error?: string }> {
  const { document, branch, settings, paperSize } = params;
  const cols = paperSize === '58mm' ? 32 : 42;
  const sym = settings.currencySymbol || '$';
  const enc = new TextEncoder();
  const chunks: number[] = [];

  const pushBytes = (...bytes: number[]) => chunks.push(...bytes);
  const pushLine = (txt = '') => {
    const safe = toPdfSafeText(txt).slice(0, cols);
    const encoded = enc.encode(`${safe}\n`);
    for (const b of encoded) chunks.push(b);
  };
  const pushDivider = () => pushLine('-'.repeat(cols));
  const pushLeftRight = (left: string, right: string) => {
    const sRight = toPdfSafeText(right);
    const maxLeft = Math.max(4, cols - sRight.length - 1);
    const sLeft = toPdfSafeText(left).slice(0, maxLeft);
    const spaces = Math.max(1, cols - sLeft.length - sRight.length);
    pushLine(`${sLeft}${' '.repeat(spaces)}${sRight}`);
  };

  // ESC @ Initialize
  pushBytes(0x1b, 0x40);
  // Center align
  pushBytes(0x1b, 0x61, 0x01);
  // Bold on
  pushBytes(0x1b, 0x45, 0x01);
  pushLine((settings.companyName || 'GRAFINO POS').toUpperCase());
  // Bold off
  pushBytes(0x1b, 0x45, 0x00);
  pushLine(branch.name);
  if (settings.address || branch.address) {
    pushLine(settings.address || branch.address);
  }
  pushLine(`Tel: ${settings.phone || branch.phone}`);
  if (settings.receiptHeader) {
    pushLine(settings.receiptHeader);
  }

  // Left align
  pushBytes(0x1b, 0x61, 0x00);
  pushDivider();
  pushLeftRight('Doc:', document.documentNumber);
  pushLeftRight('Date:', new Date(document.createdAt).toLocaleString());
  pushLeftRight('Register:', document.registerName);
  pushLeftRight('Cashier:', document.cashierName);
  if (document.customerName) {
    pushLeftRight('Customer:', document.customerName);
  }
  pushDivider();

  for (const line of document.items) {
    pushLeftRight(line.name, pdfMoney(line.lineTotal, sym));
    const qtyStr = `${formatQuantity(line.quantity, line.isWeighed, line.unit)} x ${pdfMoney(
      line.unitPrice,
      sym
    )}`;
    pushLine(`  ${qtyStr}`);
  }

  pushDivider();
  const totalDiscount = roundMoney(
    document.itemDiscountsTotal +
      (document.promoDiscountsTotal || 0) +
      document.cartDiscountAmount
  );
  pushLeftRight('Subtotal', pdfMoney(document.subtotal, sym));
  if (totalDiscount > 0) {
    pushLeftRight('Discount', `-${pdfMoney(totalDiscount, sym)}`);
  }
  pushLeftRight('Tax/VAT', pdfMoney(document.taxTotal, sym));

  pushBytes(0x1b, 0x45, 0x01);
  pushLeftRight(
    document.type === '220' ? 'REFUND TOTAL' : 'GRAND TOTAL',
    pdfMoney(document.grandTotal, sym)
  );
  pushBytes(0x1b, 0x45, 0x00);

  if (settings.showMrpSavings && document.totalSavings > 0) {
    pushBytes(0x1b, 0x61, 0x01);
    pushLine(`SAVED ${pdfMoney(document.totalSavings, sym)} ON MRP!`);
    pushBytes(0x1b, 0x61, 0x00);
  }

  pushDivider();
  for (const p of document.payments) {
    pushLeftRight(
      p.label || METHOD_LABELS[p.method] || p.method,
      pdfMoney(p.amount, sym)
    );
  }
  pushLeftRight('Paid', pdfMoney(document.totalPaid, sym));
  pushLeftRight('Change Due', pdfMoney(document.changeDue, sym));
  pushDivider();

  // Center align barcode & footer
  pushBytes(0x1b, 0x61, 0x01);
  if (settings.showReceiptBarcode) {
    pushBytes(0x1d, 0x48, 0x02, 0x1d, 0x68, 48, 0x1d, 0x77, 0x02);
    const payload = enc.encode(`{B${document.documentNumber.slice(0, 24)}`);
    pushBytes(0x1d, 0x6b, 73, payload.length);
    for (const b of payload) chunks.push(b);
    pushBytes(0x0a);
  }

  if (settings.receiptFooter) {
    for (const ln of settings.receiptFooter.split(/\r?\n/)) {
      pushLine(ln);
    }
  }

  // Feed 3 lines & partial paper cut (GS V 66 3)
  pushBytes(0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x03);

  return sendRawWebUsbBytes(params.printerId, new Uint8Array(chunks));
}

export interface DirectReceiptPrintResult {
  ok: boolean;
  mode: 'pc-bridge' | 'webusb' | 'pdf' | 'pdf-fallback';
  printerName: string;
  paperSize: ReceiptPaperSize;
  filename: string;
  error?: string;
}

/**
 * Directly prints a sale receipt using the configured Receipt Printer & Paper Size
 * from StoreSettings (ZERO browser print popup). If no printer is connected or the
 * selected printer is offline, automatically saves the exact-size PDF directly.
 */
export async function executeReceiptDirectPrint(params: {
  document: AroniumDocument;
  branch: Branch;
  settings: StoreSettings;
  paperSize?: ReceiptPaperSize;
  barcodeSvgEl?: SVGSVGElement | null;
}): Promise<DirectReceiptPrintResult> {
  const paperSize: ReceiptPaperSize =
    params.paperSize || params.settings.receiptPaperSize || '80mm';
  const printerId = params.settings.receiptPrinterId || 'pdf';
  const printerName =
    params.settings.receiptPrinterName ||
    (printerId === 'pdf' ? 'Save as PDF' : printerId.replace(/^(pc:|usb:)/, ''));

  const built = buildReceiptPdf({
    document: params.document,
    branch: params.branch,
    settings: params.settings,
    paperSize,
    barcodeSvgEl: params.barcodeSvgEl,
  });

  // 1. Real PC Driver Printer via Local PC Printer Bridge
  if (printerId.startsWith('pc:')) {
    const osPrinterName = printerId.slice(3);
    const res = await sendPdfJobToPCBridge({
      bridgeUrl: params.settings.printerBridgeUrl || DEFAULT_BRIDGE_URL,
      printerName: osPrinterName,
      pdfBase64: built.base64Pdf,
      paperWidthMm: built.paperWidthMm,
      isA4: built.isA4,
      jobName: `Receipt_${params.document.documentNumber}`,
    });
    if (res.ok) {
      return {
        ok: true,
        mode: 'pc-bridge',
        printerName: osPrinterName,
        paperSize,
        filename: built.filename,
      };
    }
    // Printer offline or bridge not running -> automatic PDF fallback so print never fails
    built.doc.save(built.filename);
    return {
      ok: true,
      mode: 'pdf-fallback',
      printerName: osPrinterName,
      paperSize,
      filename: built.filename,
      error: res.error,
    };
  }

  // 2. Direct WebUSB Thermal Printer
  if (printerId.startsWith('usb:')) {
    const res = await sendDirectWebUsbReceiptJob({
      printerId,
      document: params.document,
      branch: params.branch,
      settings: params.settings,
      paperSize,
    });
    if (res.ok) {
      return {
        ok: true,
        mode: 'webusb',
        printerName,
        paperSize,
        filename: built.filename,
      };
    }
    built.doc.save(built.filename);
    return {
      ok: true,
      mode: 'pdf-fallback',
      printerName,
      paperSize,
      filename: built.filename,
      error: res.error,
    };
  }

  // 3. Default Save as PDF (no physical printer connected)
  built.doc.save(built.filename);
  return {
    ok: true,
    mode: 'pdf',
    printerName: 'Save as PDF',
    paperSize,
    filename: built.filename,
  };
}

/**
 * Directly generates and downloads an A4 (210 x 297 mm) PDF Invoice without opening a print dialog.
 */
export function saveReceiptAsA4Pdf(params: {
  document: AroniumDocument;
  branch: Branch;
  settings: StoreSettings;
  barcodeSvgEl?: SVGSVGElement | null;
}): { filename: string } {
  const built = buildReceiptPdf({
    document: params.document,
    branch: params.branch,
    settings: params.settings,
    paperSize: 'a4',
    barcodeSvgEl: params.barcodeSvgEl,
  });
  built.doc.save(built.filename);
  return { filename: built.filename };
}

/**
 * Formats a complete, customer-friendly WhatsApp billing message with itemized
 * details, totals, payment summary, savings, and a thank-you note.
 */
export function buildReceiptWhatsAppMessage(params: {
  document: AroniumDocument;
  branch: Branch;
  settings: StoreSettings;
}): string {
  const { document, branch, settings } = params;
  const sym = settings.currencySymbol || '$';
  const storeName = settings.companyName || 'Grafino POS';
  const totalDiscount = roundMoney(
    document.itemDiscountsTotal +
      (document.promoDiscountsTotal || 0) +
      document.cartDiscountAmount
  );
  const udharAmt = roundMoney(
    document.payments
      .filter((p) => p.method === 'credit')
      .reduce((sum, p) => sum + p.amount, 0)
  );

  const lines: string[] = [];
  lines.push(`*${storeName}*`);
  if (branch.name) {
    lines.push(branch.name);
  }
  const phone = settings.phone || branch.phone;
  if (phone) {
    lines.push(`Tel: ${phone}`);
  }
  lines.push('------------------------');
  lines.push(
    `*${document.type === '220' ? 'Refund Receipt' : 'Sale Receipt'} #${document.documentNumber}*`
  );
  lines.push(`Date: ${new Date(document.createdAt).toLocaleString()}`);
  if (document.customerName) {
    lines.push(`Customer: ${document.customerName}`);
  }
  lines.push('------------------------');
  lines.push('*Items Purchased:*');

  for (const line of document.items) {
    const qty = formatQuantity(line.quantity, line.isWeighed, line.unit);
    const unitStr = formatMoney(line.unitPrice, sym);
    const totalStr = formatMoney(line.lineTotal, sym);
    const extra = [line.packLabel, line.promoLabel].filter(Boolean).join(' | ');
    lines.push(`• ${line.name}${extra ? ` (${extra})` : ''}`);
    lines.push(`  ${qty} × ${unitStr} = *${totalStr}*`);
  }

  lines.push('------------------------');
  lines.push(`Subtotal: ${formatMoney(document.subtotal, sym)}`);
  if (totalDiscount > 0) {
    lines.push(`Discount: -${formatMoney(totalDiscount, sym)}`);
  }
  lines.push(
    `${document.taxExempt ? 'Tax (Exempt)' : 'Tax / VAT'}: ${formatMoney(document.taxTotal, sym)}`
  );
  lines.push(
    `*${document.type === '220' ? 'Refund Total' : 'Grand Total'}: ${formatMoney(
      document.grandTotal,
      sym
    )}*`
  );

  if (document.payments.length > 0) {
    lines.push('');
    lines.push('*Payment Details:*');
    for (const p of document.payments) {
      const label = p.label || METHOD_LABELS[p.method] || p.method;
      lines.push(`• ${label}: ${formatMoney(p.amount, sym)}`);
    }
    if (udharAmt > 0 && document.dueDate) {
      lines.push(`Credit / Udhar Due Date: ${document.dueDate}`);
    } else if (document.changeDue > 0) {
      lines.push(`Change Returned: ${formatMoney(document.changeDue, sym)}`);
    }
  }

  if (settings.showMrpSavings && document.totalSavings > 0) {
    lines.push('');
    lines.push(`You saved *${formatMoney(document.totalSavings, sym)}* on MRP today!`);
  }

  lines.push('------------------------');
  if (settings.receiptFooter?.trim()) {
    lines.push(settings.receiptFooter.trim());
  }
  const hasThanks = /thank/i.test(settings.receiptFooter || '');
  if (!hasThanks) {
    lines.push(
      `Thank you for shopping with *${storeName}*! We appreciate your visit and look forward to serving you again.`
    );
  }

  return lines.join('\n');
}

/**
 * Builds an official wa.me share URL. If phone is provided, sanitizes it to digits;
 * otherwise opens WhatsApp contact picker with the message pre-filled.
 */
export function buildWhatsAppShareUrl(message: string, phone?: string): string {
  const digits = (phone || '').replace(/\D/g, '').replace(/^00/, '');
  const encodedText = encodeURIComponent(message);
  if (digits.length >= 7) {
    return `https://wa.me/${digits}?text=${encodedText}`;
  }
  return `https://wa.me/?text=${encodedText}`;
}
