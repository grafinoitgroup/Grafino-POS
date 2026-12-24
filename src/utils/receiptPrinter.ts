import { jsPDF } from 'jspdf';
import type {
  AroniumDocument,
  Branch,
  ReceiptMargins,
  ReceiptPaperSize,
  StoreSettings,
} from '../types/pos';
import { formatMoney, formatQuantity, roundMoney } from './posEngine';
import {
  escapeHtml,
  extractJsBarcodeVectors,
  getSavedBluetoothPrinter,
  isCapacitorNative,
  isElectronDesktop,
  normalizePrinterDeviceName,
  printBluetoothReceipt,
  printHtmlViaHiddenIframe,
  printStandaloneHtml,
  serializeSvgMarkup,
  type BluetoothReceiptData,
} from './printerBridge';

export const GRAFINO_POWERED_BY_LINE = 'Powered by Grafino POS - 03336305066';

function stripTrailingPoweredBy(raw?: string | null): string {
  let text = (raw ?? '').trim();
  while (text.endsWith(GRAFINO_POWERED_BY_LINE)) {
    text = text.slice(0, -GRAFINO_POWERED_BY_LINE.length).trim();
  }
  return text;
}

export function getCustomReceiptFooter(raw?: string | null): string {
  return stripTrailingPoweredBy(raw);
}

export function composeReceiptFooterText(raw?: string | null): string {
  const custom = stripTrailingPoweredBy(raw);
  return custom ? `${custom}\n${GRAFINO_POWERED_BY_LINE}` : GRAFINO_POWERED_BY_LINE;
}

const METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  card: 'Credit/Debit Card',
  mobile: 'Mobile Wallet',
  easypaisa_jazzcash: 'EasyPaisa / JazzCash',
  jazzcash_easypaisa: 'EasyPaisa / JazzCash',
  bank: 'Bank Transfer',
  bank_transfer: 'Bank Transfer',
  udhar: 'Udhar / Credit',
  credit: 'Customer Credit (Khata)',
  loyalty: 'Loyalty Points',
};

function resolveReceiptPaymentLines(
  document: AroniumDocument
): Array<{ label: string; amount: number; reference?: string }> {
  if (document.paymentSplits && document.paymentSplits.length > 0) {
    return document.paymentSplits
      .filter((s) => s.amount > 0.005)
      .map((s) => ({
        label: METHOD_LABELS[s.method] || s.method,
        amount: s.amount,
      }));
  }
  return document.payments.map((p) => ({
    label: p.label || METHOD_LABELS[p.method] || p.method,
    amount: p.amount,
    reference: p.reference,
  }));
}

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

export const DEFAULT_RECEIPT_MARGINS: Record<ReceiptPaperSize, ReceiptMargins> = {
  '58mm': { top: 4, right: 2.5, bottom: 3, left: 2.5 },
  '80mm': { top: 5, right: 3.5, bottom: 4, left: 3.5 },
  a4: { top: 12, right: 12, bottom: 12, left: 12 },
};

export function getDefaultReceiptMargins(paperSize: ReceiptPaperSize): ReceiptMargins {
  return { ...DEFAULT_RECEIPT_MARGINS[paperSize] };
}

function clampMarginValue(val: unknown, fallback: number, max = 50): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(max, Math.max(0, num));
  return Math.round(clamped * 10) / 10;
}

export function resolveReceiptMargins(
  settings: Pick<StoreSettings, 'receiptMargins'>,
  paperSize: ReceiptPaperSize
): ReceiptMargins {
  const defaults = DEFAULT_RECEIPT_MARGINS[paperSize];
  const raw = settings.receiptMargins;
  const top = clampMarginValue(raw?.top, defaults.top);
  const bottom = clampMarginValue(raw?.bottom, defaults.bottom);
  let left = clampMarginValue(raw?.left, defaults.left);
  let right = clampMarginValue(raw?.right, defaults.right);

  const paperWidthMm = paperSize === 'a4' ? 210 : paperSize === '58mm' ? 58 : 80;
  const minUsableW = paperSize === 'a4' ? 90 : paperSize === '58mm' ? 24 : 32;
  const maxHorizontalTotal = Math.max(0, paperWidthMm - minUsableW);

  if (left + right > maxHorizontalTotal && left + right > 0) {
    const scale = maxHorizontalTotal / (left + right);
    left = Math.round(left * scale * 10) / 10;
    right = Math.round(right * scale * 10) / 10;
  }

  return { top, right, bottom, left };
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
  const sym = settings.currencySymbol || 'Rs.';
  const margins = resolveReceiptMargins(settings, is58 ? '58mm' : '80mm');
  const marginLeft = margins.left;
  const marginRight = margins.right;
  const rightEdge = paperWidthMm - marginRight;
  const usableW = Math.max(24, paperWidthMm - marginLeft - marginRight);
  const centerX = marginLeft + usableW / 2;

  const titlePt = is58 ? 9.5 : 11.5;
  const bodyPt = is58 ? 6.8 : 7.8;
  const smallPt = is58 ? 6 : 6.9;
  const lineH = is58 ? 3.1 : 3.6;

  let y = Math.max(2, margins.top);

  const drawDashedRule = () => {
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    const step = 1.6;
    for (let x = marginLeft; x < rightEdge; x += step * 2) {
      doc.line(x, y, Math.min(x + step, rightEdge), y);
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
    doc.text(safeLeft, marginLeft, y, { align: 'left' });
    doc.text(safeRight, rightEdge, y, { align: 'right' });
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
  doc.text('ITEM', marginLeft, y);
  if (!is58) {
    doc.text('MRP', rightEdge - 18, y, { align: 'right' });
  }
  doc.text('NET', rightEdge, y, { align: 'right' });
  y += is58 ? 2.8 : 3.2;

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.15);
  doc.line(marginLeft, y - 1.4, rightEdge, y - 1.4);

  // Item lines
  for (const line of document.items) {
    doc.setFont('courier', 'bold');
    doc.setFontSize(bodyPt);
    doc.setTextColor(0, 0, 0);

    const netStr = pdfMoney(line.lineTotal, sym);
    const mrpStr = pdfMoney(line.mrp || line.retailPrice, sym);

    if (is58) {
      const maxItemW = Math.max(14, usableW - doc.getTextWidth(netStr) - 1.5);
      doc.text(fitSingleLine(doc, line.name, maxItemW), marginLeft, y);
      doc.text(netStr, rightEdge, y, { align: 'right' });
      y += lineH;
    } else {
      const maxItemW = Math.max(18, usableW - 34);
      doc.text(fitSingleLine(doc, line.name, maxItemW), marginLeft, y);
      doc.setFont('courier', 'normal');
      doc.setFontSize(smallPt);
      doc.setTextColor(100, 116, 139);
      doc.text(mrpStr, rightEdge - 18, y, { align: 'right' });
      doc.setFont('courier', 'bold');
      doc.setFontSize(bodyPt);
      doc.setTextColor(0, 0, 0);
      doc.text(netStr, rightEdge, y, { align: 'right' });
      y += lineH;
    }

    doc.setFont('courier', 'normal');
    doc.setFontSize(smallPt);
    doc.setTextColor(71, 85, 105);
    const qtyDetail = `${formatQuantity(line.quantity, line.isWeighed, line.unit)} x ${pdfMoney(
      line.unitPrice,
      sym
    )}${line.packLabel ? ` [${line.packLabel}]` : ''}`;
    doc.text(fitSingleLine(doc, qtyDetail, usableW), marginLeft, y);
    y += is58 ? 2.9 : 3.3;

    if (line.promoLabel) {
      doc.setTextColor(4, 120, 87);
      doc.text(fitSingleLine(doc, line.promoLabel, usableW), marginLeft, y);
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
  doc.line(marginLeft, y - 1.2, rightEdge, y - 1.2);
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
    doc.rect(marginLeft, y - 2.6, usableW, is58 ? 4.8 : 5.4, 'FD');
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
  doc.text('Tax Breakdown', marginLeft, y);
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
  const resolvedPayments = resolveReceiptPaymentLines(document);
  doc.setFont('courier', 'bold');
  doc.setFontSize(smallPt);
  doc.setTextColor(15, 23, 42);
  doc.text('Payment Split', marginLeft, y);
  y += is58 ? 2.8 : 3.2;
  for (const p of resolvedPayments) {
    drawKeyValue(p.label, pdfMoney(p.amount, sym), false, smallPt);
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

  // Footer (optional custom owner note first, locked Grafino branding always last)
  const customThermalFooter = getCustomReceiptFooter(settings.receiptFooter);
  if (customThermalFooter) {
    doc.setFont('courier', 'normal');
    doc.setFontSize(smallPt);
    doc.setTextColor(71, 85, 105);
    const footerLines = doc.splitTextToSize(
      toPdfSafeText(customThermalFooter),
      usableW
    ) as string[];
    for (const ln of footerLines) {
      doc.text(ln, centerX, y, { align: 'center' });
      y += is58 ? 2.8 : 3.2;
    }
    y += 0.8;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(is58 ? 5.8 : 6.7);
  doc.setTextColor(15, 23, 42);
  const poweredByLines = doc.splitTextToSize(
    toPdfSafeText(GRAFINO_POWERED_BY_LINE),
    usableW
  ) as string[];
  for (const ln of poweredByLines) {
    doc.text(ln, centerX, y, { align: 'center' });
    y += is58 ? 2.7 : 3.1;
  }

  return y + Math.max(1, margins.bottom);
}

/**
 * Generates an exact-millimeter A4 (210 x 297 mm) Tax Invoice PDF document.
 */
function buildA4InvoicePdf(input: ReceiptPdfInput): BuiltReceiptPdf {
  const { document, branch, settings, barcodeSvgEl } = input;
  const sym = settings.currencySymbol || 'Rs.';
  const pageW = 210;
  const pageH = 297;
  const margins = resolveReceiptMargins(settings, 'a4');
  const marginLeft = margins.left;
  const marginRight = margins.right;
  const marginTop = margins.top;
  const marginBottom = margins.bottom;
  const rightEdge = pageW - marginRight;
  const usableW = Math.max(90, pageW - marginLeft - marginRight);
  const centerX = marginLeft + usableW / 2;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  let y = marginTop;

  // Header Left: Logo + Company Details
  let leftY = y;
  if (settings.showLogoOnReceipt !== false && settings.logoDataUrl) {
    try {
      doc.addImage(
        settings.logoDataUrl,
        getLogoFormat(settings.logoDataUrl),
        marginLeft,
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
  doc.text(toPdfSafeText(settings.companyName || 'Grafino POS'), marginLeft, leftY + 4);
  leftY += 8;

  if (settings.tagline) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(toPdfSafeText(settings.tagline), marginLeft, leftY);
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
    const wrapped = doc.splitTextToSize(toPdfSafeText(ln), Math.min(105, usableW * 0.56)) as string[];
    for (const part of wrapped) {
      doc.text(part, marginLeft, leftY);
      leftY += 4;
    }
  }

  // Header Right: Invoice Title, Document Number, Meta, Barcode
  let rightY = y + 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(DOC_TYPE_LABELS[document.type] || 'TAX INVOICE', rightEdge, rightY, {
    align: 'right',
  });
  rightY += 6;

  doc.setFont('courier', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(4, 120, 87);
  doc.text(`#${toPdfSafeText(document.documentNumber)}`, rightEdge, rightY, {
    align: 'right',
  });
  rightY += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Issued: ${toPdfSafeText(new Date(document.createdAt).toLocaleString())}`,
    rightEdge,
    rightY,
    { align: 'right' }
  );
  rightY += 4.2;
  doc.text(
    toPdfSafeText(`Register: ${document.registerName} | Cashier: ${document.cashierName}`),
    rightEdge,
    rightY,
    { align: 'right' }
  );
  rightY += 3;

  if (settings.showReceiptBarcode) {
    drawVectorBarcode(
      doc,
      barcodeSvgEl,
      document.documentNumber,
      rightEdge - 48,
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
  doc.line(marginLeft, y, rightEdge, y);
  y += 6;

  // Bill To & Settlement Summary Card
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginLeft, y, usableW, 20, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(document.type === '100' ? 'SUPPLIER' : 'BILL TO', marginLeft + 4, y + 5.5);
  doc.text('SETTLEMENT SUMMARY', rightEdge - 4, y + 5.5, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    fitSingleLine(
      doc,
      document.entityName || document.customerName || 'Walk-In Retail Customer',
      Math.min(100, usableW * 0.55)
    ),
    marginLeft + 4,
    y + 11.5
  );

  doc.setFont('courier', 'bold');
  doc.setFontSize(12);
  doc.text(pdfMoney(document.grandTotal, sym), rightEdge - 4, y + 11.5, {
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
    marginLeft + 4,
    y + 16.5
  );
  doc.text(
    toPdfSafeText(`Status: ${document.status}`),
    rightEdge - 4,
    y + 16.5,
    { align: 'right' }
  );

  y += 26;

  // Itemized Table Columns (proportionally mapped inside usableW)
  const colSku = marginLeft + 2;
  const colDesc = marginLeft + usableW * 0.145;
  const colQty = marginLeft + usableW * 0.58;
  const colMrp = marginLeft + usableW * 0.69;
  const colPrice = marginLeft + usableW * 0.8;
  const colTax = marginLeft + usableW * 0.89;
  const colTotal = rightEdge - 2;
  const descMaxW = Math.max(24, colQty - colDesc - 8);
  const skuMaxW = Math.max(12, colDesc - colSku - 2);

  const drawTableHeader = () => {
    doc.setFillColor(15, 23, 42);
    doc.rect(marginLeft, y, usableW, 7.5, 'F');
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

    if (y + rowH > pageH - marginBottom - 28) {
      doc.addPage('a4', 'portrait');
      y = marginTop;
      drawTableHeader();
    }

    doc.setFont('courier', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(fitSingleLine(doc, line.sku, skuMaxW), colSku, y + 2.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(fitSingleLine(doc, line.name, descMaxW), colDesc, y + 2.5);

    if (hasSubNote) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(
        fitSingleLine(
          doc,
          [line.packLabel, line.promoLabel].filter(Boolean).join(' | '),
          descMaxW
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
    doc.line(marginLeft, y - 1.5, rightEdge, y - 1.5);
  }

  y += 5;
  if (y > pageH - marginBottom - 48) {
    doc.addPage('a4', 'portrait');
    y = marginTop;
  }

  // Bottom 2-column summary: Payment Breakdown (Left) + Totals (Right)
  const colGap = 10;
  const halfW = (usableW - colGap) / 2;
  const rightColX = marginLeft + halfW + colGap;

  // Left box: Payment Breakdown
  let payY = y;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('Payment Breakdown', marginLeft, payY);
  payY += 3;

  const resolvedA4Payments = resolveReceiptPaymentLines(document);
  const payBoxHeight = Math.max(18, resolvedA4Payments.length * 5.2 + 12);
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginLeft, payY, halfW, payBoxHeight, 1.5, 1.5, 'FD');

  let py = payY + 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  if (resolvedA4Payments.length === 0) {
    doc.setTextColor(100, 116, 139);
    doc.text('No direct tenders recorded.', marginLeft + 3, py);
    py += 5;
  } else {
    for (const p of resolvedA4Payments) {
      doc.setTextColor(51, 65, 85);
      const label = `${p.label}${p.reference ? ` (${p.reference})` : ''}`;
      doc.text(fitSingleLine(doc, label, Math.max(16, halfW - 28)), marginLeft + 3, py);
      doc.setFont('courier', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(pdfMoney(p.amount, sym), marginLeft + halfW - 3, py, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      py += 5.2;
    }
  }

  doc.setDrawColor(226, 232, 240);
  doc.line(marginLeft + 3, py - 1.5, marginLeft + halfW - 3, py - 1.5);
  py += 2.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(15, 23, 42);
  doc.text('Total Paid / Change Due', marginLeft + 3, py);
  doc.setFont('courier', 'bold');
  doc.text(
    `${pdfMoney(document.totalPaid, sym)} / ${pdfMoney(document.changeDue, sym)}`,
    marginLeft + halfW - 3,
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
    doc.text(val, rightEdge, totY, { align: 'right' });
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
  doc.line(rightColX, totY - 1.5, rightEdge, totY - 1.5);
  totY += 3.5;

  drawTotalRow(
    document.type === '220' ? 'Refund Total' : 'Grand Total',
    pdfMoney(document.grandTotal, sym),
    { bold: true, size: 12, color: [15, 23, 42] }
  );

  // Footer (optional custom owner note first, locked Grafino branding always last)
  const customA4Footer = getCustomReceiptFooter(settings.receiptFooter);
  const customA4FooterLines = customA4Footer
    ? (doc.splitTextToSize(toPdfSafeText(customA4Footer), usableW) as string[])
    : [];
  const totalFooterH = customA4FooterLines.length * 3.8 + 5;
  const maxFooterStartY = Math.max(marginTop, pageH - marginBottom - totalFooterH);
  const footerY = Math.min(maxFooterStartY, Math.max(payY + payBoxHeight, totY) + 12);

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  doc.line(marginLeft, footerY - 4, rightEdge, footerY - 4);
  let fy = footerY;
  if (customA4FooterLines.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    for (const ln of customA4FooterLines) {
      doc.text(ln, centerX, fy, { align: 'center' });
      fy += 3.8;
    }
    fy += 1;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(toPdfSafeText(GRAFINO_POWERED_BY_LINE), centerX, fy, { align: 'center' });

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
 * Builds a complete standalone HTML receipt/invoice document with exact millimeter `@page` CSS
 * and inline styles for zero-popup Electron silent printing or hidden-iframe browser printing.
 */
export function buildReceiptStandaloneHtml(input: ReceiptPdfInput): {
  html: string;
  paperWidthMm: number;
  pageHeightMm?: number;
} {
  const { document, branch, settings, paperSize, barcodeSvgEl } = input;
  const sym = settings.currencySymbol || 'Rs.';
  const totalDiscount = roundMoney(
    document.itemDiscountsTotal +
      (document.promoDiscountsTotal || 0) +
      document.cartDiscountAmount
  );
  const taxBuckets = computeTaxBuckets(document);
  const barcodeMarkup = settings.showReceiptBarcode ? serializeSvgMarkup(barcodeSvgEl) : '';
  const logoHtml =
    settings.showLogoOnReceipt !== false && settings.logoDataUrl
      ? `<img src="${escapeHtml(settings.logoDataUrl)}" alt="Store Logo" style="max-height:${
          paperSize === 'a4' ? '14mm' : paperSize === '58mm' ? '10mm' : '13mm'
        };max-width:${
          paperSize === 'a4' ? '45mm' : paperSize === '58mm' ? '32mm' : '44mm'
        };object-fit:contain;display:block;margin:${paperSize === 'a4' ? '0 0 2mm 0' : '0 auto 2mm auto'};" />`
      : '';

  if (paperSize === 'a4') {
    const margins = resolveReceiptMargins(settings, 'a4');
    const a4ContentMaxW = Math.max(90, 210 - margins.left - margins.right);
    const rowsHtml = document.items
      .map((line) => {
        const subNote = [line.packLabel, line.promoLabel].filter(Boolean).join(' | ');
        return `
          <tr style="border-bottom:0.2mm solid #e2e8f0;">
            <td style="padding:2mm 1.5mm;font-family:'Courier New',Courier,monospace;color:#64748b;font-size:8pt;vertical-align:top;">${escapeHtml(
              line.sku
            )}</td>
            <td style="padding:2mm 1.5mm;vertical-align:top;">
              <div style="font-weight:700;color:#0f172a;font-size:8.5pt;">${escapeHtml(line.name)}</div>
              ${
                subNote
                  ? `<div style="font-size:7.2pt;color:#64748b;margin-top:0.5mm;">${escapeHtml(subNote)}</div>`
                  : ''
              }
            </td>
            <td style="padding:2mm 1.5mm;text-align:right;font-family:'Courier New',Courier,monospace;font-size:8.2pt;vertical-align:top;">${escapeHtml(
              formatQuantity(line.quantity, line.isWeighed, line.unit)
            )}</td>
            <td style="padding:2mm 1.5mm;text-align:right;font-family:'Courier New',Courier,monospace;color:#64748b;font-size:8.2pt;vertical-align:top;">${escapeHtml(
              formatMoney(line.mrp || line.retailPrice, sym)
            )}</td>
            <td style="padding:2mm 1.5mm;text-align:right;font-family:'Courier New',Courier,monospace;font-size:8.2pt;vertical-align:top;">${escapeHtml(
              formatMoney(line.unitPrice, sym)
            )}</td>
            <td style="padding:2mm 1.5mm;text-align:right;font-family:'Courier New',Courier,monospace;color:#475569;font-size:8.2pt;vertical-align:top;">${escapeHtml(
              formatMoney(line.taxAmount, sym)
            )}</td>
            <td style="padding:2mm 1.5mm;text-align:right;font-family:'Courier New',Courier,monospace;font-weight:700;color:#0f172a;font-size:8.4pt;vertical-align:top;">${escapeHtml(
              formatMoney(line.lineTotal, sym)
            )}</td>
          </tr>`;
      })
      .join('');

    const resolvedA4HtmlPayments = resolveReceiptPaymentLines(document);
    const paymentsHtml =
      resolvedA4HtmlPayments.length === 0
        ? `<div style="color:#64748b;font-size:8.2pt;">No direct tenders recorded.</div>`
        : resolvedA4HtmlPayments
            .map(
              (p) => `
              <div style="display:flex;justify-content:space-between;gap:2mm;margin-bottom:1.2mm;font-size:8.3pt;">
                <span style="color:#334155;">${escapeHtml(
                  `${p.label}${p.reference ? ` (${p.reference})` : ''}`
                )}</span>
                <span style="font-family:'Courier New',Courier,monospace;font-weight:700;color:#0f172a;">${escapeHtml(
                  formatMoney(p.amount, sym)
                )}</span>
              </div>`
            )
            .join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Invoice #${escapeHtml(document.documentNumber)}</title>
  <style>
    @page { size: 210mm 297mm; margin: ${margins.top}mm ${margins.right}mm ${margins.bottom}mm ${margins.left}mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body { margin: 0; padding: 0; background: #ffffff; color: #0f172a; font-family: Arial, Helvetica, sans-serif; }
  </style>
</head>
<body>
  <div style="width:100%;max-width:${a4ContentMaxW}mm;margin:0 auto;">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8mm;padding-bottom:4mm;border-bottom:0.6mm solid #0f172a;">
      <div>
        ${logoHtml}
        <div style="font-size:15pt;font-weight:700;color:#0f172a;">${escapeHtml(
          settings.companyName || 'Grafino POS'
        )}</div>
        ${
          settings.tagline
            ? `<div style="font-size:8.5pt;color:#64748b;margin-top:0.6mm;">${escapeHtml(
                settings.tagline
              )}</div>`
            : ''
        }
        <div style="font-size:8.5pt;color:#475569;margin-top:1.5mm;line-height:1.45;">
          <div>${escapeHtml(branch.name)}</div>
          <div>${escapeHtml(settings.address || branch.address)}</div>
          <div>Phone: ${escapeHtml(settings.phone || branch.phone)}${
            settings.email ? ` | Email: ${escapeHtml(settings.email)}` : ''
          }</div>
          ${
            settings.taxNumber || branch.taxNumber
              ? `<div>Tax / VAT ID: ${escapeHtml(settings.taxNumber || branch.taxNumber)}</div>`
              : ''
          }
        </div>
      </div>
      <div style="text-align:right;min-width:60mm;">
        <div style="font-size:13pt;font-weight:700;color:#0f172a;">${escapeHtml(
          DOC_TYPE_LABELS[document.type] || 'TAX INVOICE'
        )}</div>
        <div style="font-family:'Courier New',Courier,monospace;font-size:11pt;font-weight:700;color:#047857;margin-top:1mm;">#${escapeHtml(
          document.documentNumber
        )}</div>
        <div style="font-size:8.2pt;color:#475569;margin-top:1.5mm;line-height:1.45;">
          <div>Issued: ${escapeHtml(new Date(document.createdAt).toLocaleString())}</div>
          <div>Register: ${escapeHtml(document.registerName)} | Cashier: ${escapeHtml(
            document.cashierName
          )}</div>
        </div>
        ${
          barcodeMarkup
            ? `<div style="width:48mm;height:11mm;margin:2mm 0 0 auto;">${barcodeMarkup}</div>`
            : ''
        }
      </div>
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;margin:4mm 0 5mm 0;padding:3mm 4mm;background:#f8fafc;border:0.25mm solid #e2e8f0;border-radius:1.5mm;">
      <div>
        <div style="font-size:7.2pt;font-weight:700;color:#64748b;text-transform:uppercase;">${
          document.type === '100' ? 'SUPPLIER' : 'BILL TO'
        }</div>
        <div style="font-size:10.5pt;font-weight:700;color:#0f172a;margin-top:0.8mm;">${escapeHtml(
          document.entityName || document.customerName || 'Walk-In Retail Customer'
        )}</div>
        <div style="font-size:8pt;color:#475569;margin-top:0.6mm;">Price Tier: ${escapeHtml(
          document.priceTier
        )}${document.taxExempt ? ' | Tax Exempt Applied' : ''}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:7.2pt;font-weight:700;color:#64748b;text-transform:uppercase;">SETTLEMENT SUMMARY</div>
        <div style="font-family:'Courier New',Courier,monospace;font-size:12.5pt;font-weight:700;color:#0f172a;margin-top:0.8mm;">${escapeHtml(
          formatMoney(document.grandTotal, sym)
        )}</div>
        <div style="font-size:8pt;color:#475569;margin-top:0.6mm;">Status: ${escapeHtml(
          document.status
        )}</div>
      </div>
    </div>

    <table style="width:100%;border-collapse:collapse;">
      <thead>
        <tr style="background:#0f172a;color:#ffffff;font-size:8pt;">
          <th style="padding:2mm 1.5mm;text-align:left;">SKU</th>
          <th style="padding:2mm 1.5mm;text-align:left;">Description</th>
          <th style="padding:2mm 1.5mm;text-align:right;">Qty</th>
          <th style="padding:2mm 1.5mm;text-align:right;">MRP</th>
          <th style="padding:2mm 1.5mm;text-align:right;">Unit Price</th>
          <th style="padding:2mm 1.5mm;text-align:right;">Tax</th>
          <th style="padding:2mm 1.5mm;text-align:right;">Line Total</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div style="display:flex;justify-content:space-between;gap:8mm;margin-top:6mm;align-items:flex-start;">
      <div style="flex:1;padding:3mm;border:0.25mm solid #e2e8f0;border-radius:1.5mm;">
        <div style="font-size:8.8pt;font-weight:700;color:#0f172a;margin-bottom:2mm;">Payment Breakdown</div>
        ${paymentsHtml}
        <div style="display:flex;justify-content:space-between;border-top:0.2mm solid #e2e8f0;padding-top:1.8mm;margin-top:1.8mm;font-size:8.3pt;font-weight:700;">
          <span>Total Paid / Change Due</span>
          <span style="font-family:'Courier New',Courier,monospace;">${escapeHtml(
            `${formatMoney(document.totalPaid, sym)} / ${formatMoney(document.changeDue, sym)}`
          )}</span>
        </div>
      </div>

      <div style="flex:1;">
        <div style="display:flex;justify-content:space-between;font-size:8.5pt;color:#475569;margin-bottom:1.5mm;">
          <span>Gross Subtotal</span>
          <span style="font-family:'Courier New',Courier,monospace;">${escapeHtml(
            formatMoney(document.subtotal, sym)
          )}</span>
        </div>
        ${
          totalDiscount > 0
            ? `<div style="display:flex;justify-content:space-between;font-size:8.5pt;color:#b45309;margin-bottom:1.5mm;">
                <span>Total Discounts &amp; Promotions</span>
                <span style="font-family:'Courier New',Courier,monospace;">-${escapeHtml(
                  formatMoney(totalDiscount, sym)
                )}</span>
              </div>`
            : ''
        }
        <div style="display:flex;justify-content:space-between;font-size:8.5pt;color:#475569;margin-bottom:1.5mm;">
          <span>${document.taxExempt ? 'Tax / VAT (EXEMPT)' : 'Tax / VAT'}</span>
          <span style="font-family:'Courier New',Courier,monospace;">${escapeHtml(
            formatMoney(document.taxTotal, sym)
          )}</span>
        </div>
        ${
          settings.showMrpSavings && document.totalSavings > 0
            ? `<div style="display:flex;justify-content:space-between;font-size:8.5pt;font-weight:700;color:#047857;margin-bottom:1.5mm;">
                <span>Total Savings vs. MRP</span>
                <span style="font-family:'Courier New',Courier,monospace;">${escapeHtml(
                  formatMoney(document.totalSavings, sym)
                )}</span>
              </div>`
            : ''
        }
        <div style="display:flex;justify-content:space-between;border-top:0.5mm solid #0f172a;padding-top:2mm;margin-top:2mm;font-size:12pt;font-weight:700;color:#0f172a;">
          <span>${document.type === '220' ? 'Refund Total' : 'Grand Total'}</span>
          <span style="font-family:'Courier New',Courier,monospace;">${escapeHtml(
            formatMoney(document.grandTotal, sym)
          )}</span>
        </div>
      </div>
    </div>

    <div style="margin-top:8mm;padding-top:3mm;border-top:0.2mm solid #e2e8f0;text-align:center;">
      ${
        getCustomReceiptFooter(settings.receiptFooter)
          ? `<div style="font-size:8.2pt;color:#64748b;white-space:pre-line;margin-bottom:1.5mm;">${escapeHtml(
              getCustomReceiptFooter(settings.receiptFooter)
            )}</div>`
          : ''
      }
      <div style="font-size:8pt;font-weight:700;color:#0f172a;">${escapeHtml(
        GRAFINO_POWERED_BY_LINE
      )}</div>
    </div>
  </div>
</body>
</html>`;

    return { html, paperWidthMm: 210, pageHeightMm: 297 };
  }

  // Thermal Receipt (58mm or 80mm)
  const paperWidthMm = paperSize === '58mm' ? 58 : 80;
  const is58 = paperWidthMm <= 60;
  const margins = resolveReceiptMargins(settings, is58 ? '58mm' : '80mm');
  const usableWidthMm = Math.max(24, paperWidthMm - margins.left - margins.right);
  const baseFontPt = is58 ? 7.5 : 8.5;
  const smallFontPt = is58 ? 6.8 : 7.6;

  const itemsHtml = document.items
    .map((line) => {
      const qtyDetail = `${formatQuantity(line.quantity, line.isWeighed, line.unit)} x ${formatMoney(
        line.unitPrice,
        sym
      )}${line.packLabel ? ` [${line.packLabel}]` : ''}`;
      return `
        <div style="margin-bottom:1.6mm;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:1.5mm;">
            <span style="font-weight:700;color:#000000;word-break:break-word;flex:1;">${escapeHtml(
              line.name
            )}</span>
            ${
              !is58
                ? `<span style="font-size:${smallFontPt}pt;color:#64748b;white-space:nowrap;">${escapeHtml(
                    formatMoney(line.mrp || line.retailPrice, sym)
                  )}</span>`
                : ''
            }
            <span style="font-weight:700;color:#000000;white-space:nowrap;">${escapeHtml(
              formatMoney(line.lineTotal, sym)
            )}</span>
          </div>
          <div style="font-size:${smallFontPt}pt;color:#334155;">${escapeHtml(qtyDetail)}</div>
          ${
            line.promoLabel
              ? `<div style="font-size:${smallFontPt}pt;color:#047857;font-weight:700;">${escapeHtml(
                  line.promoLabel
                )}</div>`
              : ''
          }
        </div>`;
    })
    .join('');

  const taxRowsHtml = taxBuckets
    .map(
      (b) => `
      <div style="display:flex;justify-content:space-between;gap:1mm;font-size:${smallFontPt}pt;">
        <span>VAT ${b.rate}% (Base ${escapeHtml(formatMoney(b.taxable, sym))})</span>
        <span>${escapeHtml(formatMoney(b.tax, sym))}</span>
      </div>`
    )
    .join('');

  const payRowsHtml = resolveReceiptPaymentLines(document)
    .map(
      (p) => `
      <div style="display:flex;justify-content:space-between;gap:1mm;font-size:${smallFontPt}pt;">
        <span>${escapeHtml(p.label)}</span>
        <span>${escapeHtml(formatMoney(p.amount, sym))}</span>
      </div>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Receipt #${escapeHtml(document.documentNumber)}</title>
  <style>
    @page {
      size: ${paperWidthMm}mm auto;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: ${paperWidthMm}mm;
      background: #ffffff;
      color: #000000;
      font-family: 'Courier New', Courier, monospace;
      font-size: ${baseFontPt}pt;
      line-height: 1.3;
    }
  </style>
</head>
<body>
  <div style="width:${paperWidthMm}mm;padding:${margins.top}mm ${margins.right}mm ${margins.bottom}mm ${margins.left}mm;">
    <div style="text-align:center;">
      ${logoHtml}
      <div style="font-family:Arial,Helvetica,sans-serif;font-weight:700;font-size:${
        is58 ? 10 : 12
      }pt;color:#000000;">${escapeHtml(settings.companyName || 'GRAFINO POS')}</div>
      <div style="font-size:${smallFontPt}pt;color:#334155;margin-top:0.8mm;">
        <div>${escapeHtml(branch.name)}</div>
        ${settings.address || branch.address ? `<div>${escapeHtml(settings.address || branch.address)}</div>` : ''}
        <div>Tel: ${escapeHtml(settings.phone || branch.phone)}</div>
        ${
          settings.taxNumber || branch.taxNumber
            ? `<div>Tax ID: ${escapeHtml(settings.taxNumber || branch.taxNumber)}</div>`
            : ''
        }
      </div>
      ${
        settings.receiptHeader
          ? `<div style="font-style:italic;font-size:${smallFontPt}pt;margin-top:1mm;">${escapeHtml(
              settings.receiptHeader
            )}</div>`
          : ''
      }
    </div>

    <div style="border-top:0.25mm dashed #64748b;margin:2mm 0;"></div>

    <div style="font-size:${smallFontPt}pt;">
      <div style="display:flex;justify-content:space-between;font-weight:700;">
        <span>Document:</span>
        <span>${escapeHtml(document.documentNumber)}${
          document.type === '220' ? ' (REFUND)' : ''
        }</span>
      </div>
      <div style="display:flex;justify-content:space-between;">
        <span>Date:</span>
        <span>${escapeHtml(new Date(document.createdAt).toLocaleString())}</span>
      </div>
      <div style="display:flex;justify-content:space-between;">
        <span>Register:</span>
        <span>${escapeHtml(document.registerName)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;">
        <span>Cashier:</span>
        <span>${escapeHtml(document.cashierName)}</span>
      </div>
      ${
        document.customerName
          ? `<div style="display:flex;justify-content:space-between;font-weight:700;">
              <span>Customer:</span>
              <span>${escapeHtml(document.customerName)}</span>
            </div>`
          : ''
      }
      ${
        document.relatedDocumentNumber
          ? `<div style="display:flex;justify-content:space-between;">
              <span>Orig Ref:</span>
              <span>${escapeHtml(document.relatedDocumentNumber)}</span>
            </div>`
          : ''
      }
    </div>

    <div style="border-top:0.25mm dashed #64748b;margin:2mm 0;"></div>

    <div style="display:flex;justify-content:space-between;font-weight:700;font-size:${smallFontPt}pt;border-bottom:0.2mm solid #94a3b8;padding-bottom:0.8mm;margin-bottom:1.4mm;">
      <span style="flex:1;">ITEM</span>
      ${!is58 ? '<span style="margin-right:3mm;">MRP</span>' : ''}
      <span>NET</span>
    </div>

    ${itemsHtml}

    <div style="border-top:0.25mm dashed #64748b;margin:2mm 0;"></div>

    <div>
      <div style="display:flex;justify-content:space-between;">
        <span>Gross Subtotal</span>
        <span>${escapeHtml(formatMoney(document.subtotal, sym))}</span>
      </div>
      ${
        totalDiscount > 0
          ? `<div style="display:flex;justify-content:space-between;">
              <span>Discounts &amp; Promos</span>
              <span>-${escapeHtml(formatMoney(totalDiscount, sym))}</span>
            </div>`
          : ''
      }
      <div style="display:flex;justify-content:space-between;">
        <span>${document.taxExempt ? 'Tax (EXEMPT)' : 'Tax / VAT'}</span>
        <span>${escapeHtml(formatMoney(document.taxTotal, sym))}</span>
      </div>
      <div style="display:flex;justify-content:space-between;font-weight:700;font-size:${
        is58 ? 9 : 10.5
      }pt;border-top:0.3mm solid #0f172a;margin-top:1.2mm;padding-top:1.2mm;">
        <span>${document.type === '220' ? 'REFUND TOTAL' : 'GRAND TOTAL'}</span>
        <span>${escapeHtml(formatMoney(document.grandTotal, sym))}</span>
      </div>
    </div>

    ${
      settings.showMrpSavings && document.totalSavings > 0
        ? `<div style="margin-top:1.8mm;padding:1mm;border:0.25mm dashed #475569;text-align:center;font-family:Arial,Helvetica,sans-serif;font-weight:700;font-size:${smallFontPt}pt;">
            YOU SAVED ${escapeHtml(formatMoney(document.totalSavings, sym))} ON MRP!
          </div>`
        : ''
    }

    <div style="border-top:0.25mm dashed #64748b;margin:2mm 0;"></div>

    <div style="font-weight:700;font-size:${smallFontPt}pt;margin-bottom:0.6mm;">Tax Breakdown</div>
    ${taxRowsHtml}

    <div style="border-top:0.25mm dashed #64748b;margin:2mm 0;"></div>

    <div style="font-weight:700;font-size:${smallFontPt}pt;margin-bottom:0.6mm;">Payment Split</div>
    ${payRowsHtml}
    <div style="display:flex;justify-content:space-between;font-weight:700;font-size:${smallFontPt}pt;margin-top:0.8mm;">
      <span>Total Tendered</span>
      <span>${escapeHtml(formatMoney(document.totalPaid, sym))}</span>
    </div>
    <div style="display:flex;justify-content:space-between;font-weight:700;">
      <span>CHANGE DUE</span>
      <span>${escapeHtml(formatMoney(document.changeDue, sym))}</span>
    </div>

    <div style="border-top:0.25mm dashed #64748b;margin:2mm 0;"></div>

    ${
      barcodeMarkup
        ? `<div style="width:${Math.max(
            20,
            Math.round(usableWidthMm * 0.9)
          )}mm;height:${is58 ? 11 : 13}mm;margin:1.5mm auto;">${barcodeMarkup}</div>`
        : ''
    }

    ${
      getCustomReceiptFooter(settings.receiptFooter)
        ? `<div style="text-align:center;font-size:${smallFontPt}pt;color:#334155;margin-top:1.5mm;white-space:pre-line;">${escapeHtml(
            getCustomReceiptFooter(settings.receiptFooter)
          )}</div>`
        : ''
    }
    <div style="text-align:center;font-family:Arial,Helvetica,sans-serif;font-size:${
      is58 ? 6.5 : 7.3
    }pt;font-weight:700;color:#000000;margin-top:1.5mm;">${escapeHtml(
      GRAFINO_POWERED_BY_LINE
    )}</div>
  </div>
</body>
</html>`;

  return { html, paperWidthMm };
}

export interface DirectReceiptPrintResult {
  ok: boolean;
  mode: 'electron' | 'bluetooth' | 'browser-print' | 'pdf';
  printerName: string;
  paperSize: ReceiptPaperSize;
  filename: string;
  error?: string;
}

export function buildBluetoothReceiptData(params: {
  document: AroniumDocument;
  branch: Branch;
  settings: StoreSettings;
}): BluetoothReceiptData {
  const { document, branch, settings } = params;
  const sym = settings.currencySymbol || 'Rs.';
  const totalDiscount = roundMoney(
    document.itemDiscountsTotal +
      (document.promoDiscountsTotal || 0) +
      document.cartDiscountAmount
  );

  return {
    shopName: settings.companyName || 'GRAFINO POS',
    branchName: branch.name || undefined,
    address: settings.address || branch.address || undefined,
    phone: settings.phone || branch.phone || undefined,
    taxNumber: settings.taxNumber || branch.taxNumber || undefined,
    headerNote: settings.receiptHeader?.trim() || undefined,
    invoiceNumber: document.documentNumber,
    dateTime: new Date(document.createdAt).toLocaleString(),
    registerName: document.registerName || undefined,
    cashierName: document.cashierName || undefined,
    customerName: document.customerName || undefined,
    isRefund: document.type === '220',
    items: document.items.map((line) => ({
      name: line.name,
      quantityLabel: formatQuantity(line.quantity, line.isWeighed, line.unit),
      unitPriceText: formatMoney(line.unitPrice, sym),
      lineTotalText: formatMoney(line.lineTotal, sym),
      packLabel: line.packLabel || undefined,
      promoLabel: line.promoLabel || undefined,
    })),
    subtotalText: formatMoney(document.subtotal, sym),
    discountText: totalDiscount > 0 ? `-${formatMoney(totalDiscount, sym)}` : undefined,
    taxLabel: document.taxExempt ? 'Tax (EXEMPT)' : 'Tax / VAT',
    taxText: formatMoney(document.taxTotal, sym),
    grandTotalText: formatMoney(document.grandTotal, sym),
    totalSavingsText:
      settings.showMrpSavings && document.totalSavings > 0
        ? formatMoney(document.totalSavings, sym)
        : undefined,
    payments: resolveReceiptPaymentLines(document).map((p) => ({
      label: p.label,
      amountText: formatMoney(p.amount, sym),
    })),
    totalPaidText: formatMoney(document.totalPaid, sym),
    changeDueText: formatMoney(document.changeDue, sym),
    footerNote: composeReceiptFooterText(settings.receiptFooter),
  };
}

/**
 * Prints a sale receipt using platform priority:
 * 1) Electron Windows Desktop (`window.electronPOS?.isDesktop`) -> silent native print (unchanged)
 * 2) Capacitor Android (`Capacitor.isNativePlatform()`) with saved Bluetooth printer -> 1-tap ESC/POS print
 * 3) Standard web browsers -> hidden-iframe `window.print()` fallback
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
  const safeDoc = sanitizeFilenameSegment(params.document.documentNumber);
  const filename =
    paperSize === 'a4'
      ? `Invoice_${safeDoc}_A4.pdf`
      : `Receipt_${safeDoc}_${paperSize}.pdf`;

  const configuredPrinterId =
    paperSize === 'a4'
      ? params.settings.invoicePrinterId || params.settings.receiptPrinterId || 'default'
      : params.settings.receiptPrinterId || 'default';
  const configuredPrinterName =
    paperSize === 'a4'
      ? params.settings.invoicePrinterName || params.settings.receiptPrinterName
      : params.settings.receiptPrinterName;

  // 1) Electron Windows Desktop silent print / Save as PDF (unchanged)
  if (isElectronDesktop()) {
    if (configuredPrinterId === 'pdf') {
      const built = buildReceiptPdf({
        document: params.document,
        branch: params.branch,
        settings: params.settings,
        paperSize,
        barcodeSvgEl: params.barcodeSvgEl,
      });
      built.doc.save(built.filename);
      return {
        ok: true,
        mode: 'pdf',
        printerName: 'Save as PDF',
        paperSize,
        filename: built.filename,
      };
    }

    const standalone = buildReceiptStandaloneHtml({
      document: params.document,
      branch: params.branch,
      settings: params.settings,
      paperSize,
      barcodeSvgEl: params.barcodeSvgEl,
    });

    const targetDevice =
      configuredPrinterId.startsWith('win:')
        ? configuredPrinterId.slice(4)
        : normalizePrinterDeviceName(configuredPrinterName || configuredPrinterId);

    const printRes = await printStandaloneHtml({
      html: standalone.html,
      printerName: targetDevice,
      pageWidthMm: standalone.paperWidthMm,
      pageHeightMm: standalone.pageHeightMm,
    });

    return {
      ok: printRes.ok,
      mode: printRes.mode,
      printerName: printRes.printerName,
      paperSize,
      filename,
      error: printRes.error,
    };
  }

  // 2) Capacitor native Android 1-tap silent Bluetooth ESC/POS printing
  const savedBtPrinter = isCapacitorNative() ? getSavedBluetoothPrinter() : null;
  if (savedBtPrinter && paperSize !== 'a4') {
    const btPaperWidthMm: 58 | 80 =
      paperSize === '58mm'
        ? 58
        : savedBtPrinter.paperWidthMm === 58 && !params.paperSize
          ? 58
          : 80;
    const btPayload = buildBluetoothReceiptData({
      document: params.document,
      branch: params.branch,
      settings: params.settings,
    });
    const btRes = await printBluetoothReceipt(btPayload, btPaperWidthMm);
    return {
      ok: btRes.ok,
      mode: 'bluetooth',
      printerName: btRes.printerName || savedBtPrinter.name,
      paperSize: btPaperWidthMm === 58 ? '58mm' : '80mm',
      filename,
      error: btRes.error,
    };
  }

  // 3) Fallback to standard browser `window.print()` via hidden iframe
  const standalone = buildReceiptStandaloneHtml({
    document: params.document,
    branch: params.branch,
    settings: params.settings,
    paperSize,
    barcodeSvgEl: params.barcodeSvgEl,
  });

  const printRes = await printStandaloneHtml({
    html: standalone.html,
    printerName: '',
    pageWidthMm: standalone.paperWidthMm,
    pageHeightMm: standalone.pageHeightMm,
  });

  return {
    ok: printRes.ok,
    mode: printRes.mode,
    printerName: printRes.printerName,
    paperSize,
    filename,
    error: printRes.error,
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
  const sym = settings.currencySymbol || 'Rs.';
  const storeName = settings.companyName || 'Grafino POS';
  const totalDiscount = roundMoney(
    document.itemDiscountsTotal +
      (document.promoDiscountsTotal || 0) +
      document.cartDiscountAmount
  );
  const resolvedPayments = resolveReceiptPaymentLines(document);
  const udharAmt = document.paymentSplits
    ? roundMoney(
        document.paymentSplits
          .filter((s) => s.method === 'udhar')
          .reduce((sum, s) => sum + s.amount, 0)
      )
    : roundMoney(
        document.payments
          .filter((p) => p.method === 'credit')
          .reduce((sum, p) => sum + p.amount, 0)
      );
  const paidAmount = roundMoney(document.totalPaid);
  const remainingBalance =
    udharAmt > 0.005
      ? udharAmt
      : roundMoney(Math.max(0, document.grandTotal - paidAmount));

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
    `*${document.type === '220' ? 'Refund Receipt' : 'Invoice'} #${document.documentNumber}*`
  );
  lines.push(`Date: ${new Date(document.createdAt).toLocaleString()}`);
  if (document.customerName) {
    lines.push(`Customer: ${document.customerName}`);
  }
  lines.push('------------------------');
  lines.push('*Items Summary:*');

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
  if (document.taxTotal > 0 || document.taxExempt) {
    lines.push(
      `${document.taxExempt ? 'Tax (Exempt)' : 'Tax / VAT'}: ${formatMoney(document.taxTotal, sym)}`
    );
  }
  lines.push(
    `*${document.type === '220' ? 'Refund Total' : 'Grand Total'}: ${formatMoney(
      document.grandTotal,
      sym
    )}*`
  );
  lines.push(`Paid Amount: ${formatMoney(paidAmount, sym)}`);
  if (remainingBalance > 0.005) {
    lines.push(`*Remaining Balance (Udhar): ${formatMoney(remainingBalance, sym)}*`);
    if (document.dueDate) {
      lines.push(`Promised Due Date: ${document.dueDate}`);
    }
  } else if (document.changeDue > 0) {
    lines.push(`Change Returned: ${formatMoney(document.changeDue, sym)}`);
  }

  if (resolvedPayments.length > 0) {
    lines.push('');
    lines.push('*Payment Breakdown:*');
    if (resolvedPayments.length > 1) {
      lines.push(
        resolvedPayments
          .map((p) => `${p.label}: ${formatMoney(p.amount, sym)}`)
          .join(' | ')
      );
    } else {
      for (const p of resolvedPayments) {
        lines.push(`• ${p.label}: ${formatMoney(p.amount, sym)}`);
      }
    }
  }

  if (settings.showMrpSavings && document.totalSavings > 0) {
    lines.push('');
    lines.push(`You saved *${formatMoney(document.totalSavings, sym)}* on MRP today!`);
  }

  lines.push('------------------------');
  const customWhatsAppFooter = getCustomReceiptFooter(settings.receiptFooter);
  if (customWhatsAppFooter) {
    lines.push(customWhatsAppFooter);
  }
  const hasThanks = /thank/i.test(customWhatsAppFooter);
  if (!hasThanks) {
    lines.push(
      `Thank you for shopping with *${storeName}*! We appreciate your visit and look forward to serving you again.`
    );
  }
  lines.push(GRAFINO_POWERED_BY_LINE);

  return lines.join('\n');
}

/**
 * Normalizes Pakistani & international phone numbers for WhatsApp `wa.me` links.
 * Converts local Pakistani mobile numbers starting with `03...` (e.g. `0300-1234567`)
 * into `923...`, and strips spaces, dashes, plus signs, and leading `00`.
 */
export function normalizePakistaniWhatsAppPhone(phone?: string): string {
  const digits = (phone || '').replace(/\D/g, '').replace(/^00/, '');
  if (!digits) return '';
  if (/^03\d{8,}$/.test(digits)) {
    return `92${digits.slice(1)}`;
  }
  if (/^3\d{9}$/.test(digits)) {
    return `92${digits}`;
  }
  return digits;
}

/**
 * Builds an official wa.me share URL. Normalizes Pakistani local numbers (`03...` -> `923...`);
 * if no valid phone number is saved, opens `https://wa.me/?text=...` so the user can pick any contact.
 */
export function buildWhatsAppShareUrl(message: string, phone?: string): string {
  const digits = normalizePakistaniWhatsAppPhone(phone);
  const encodedText = encodeURIComponent(message);
  if (digits.length >= 7) {
    return `https://wa.me/${digits}?text=${encodedText}`;
  }
  return `https://wa.me/?text=${encodedText}`;
}
