import { jsPDF } from 'jspdf';

export interface DetectedPCPrinter {
  id: string;
  name: string;
  driverName?: string;
  portName?: string;
  isDefault?: boolean;
  status: 'ready';
  source: 'pc-bridge' | 'webusb';
}

export interface BridgeScanResult {
  connected: boolean;
  platform?: string;
  printers: DetectedPCPrinter[];
  error?: string;
}

export const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:17890';

interface WebUsbEndpointLike {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: string;
}

interface WebUsbAlternateLike {
  interfaceClass: number;
  endpoints: WebUsbEndpointLike[];
}

interface WebUsbInterfaceLike {
  interfaceNumber: number;
  alternates: WebUsbAlternateLike[];
}

interface WebUsbDeviceLike {
  vendorId: number;
  productId: number;
  serialNumber?: string;
  manufacturerName?: string;
  productName?: string;
  opened?: boolean;
  configuration?: {
    interfaces: WebUsbInterfaceLike[];
  } | null;
  open: () => Promise<void>;
  close: () => Promise<void>;
  selectConfiguration: (configurationValue: number) => Promise<void>;
  claimInterface: (interfaceNumber: number) => Promise<void>;
  releaseInterface: (interfaceNumber: number) => Promise<void>;
  transferOut: (endpointNumber: number, data: BufferSource) => Promise<{ status: string }>;
}

interface NavigatorWithUsb extends Navigator {
  usb?: {
    getDevices: () => Promise<WebUsbDeviceLike[]>;
    requestDevice: (options: {
      filters: Array<{ classCode?: number }>;
    }) => Promise<WebUsbDeviceLike>;
  };
}

export function isWebUsbSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as NavigatorWithUsb).usb);
}

function getUsbDeviceId(dev: WebUsbDeviceLike): string {
  const hexVid = dev.vendorId.toString(16).padStart(4, '0');
  const hexPid = dev.productId.toString(16).padStart(4, '0');
  return `usb:${hexVid}:${hexPid}:${dev.serialNumber || '0'}`;
}

function mapUsbDeviceToPrinter(dev: WebUsbDeviceLike): DetectedPCPrinter {
  const label = [dev.manufacturerName, dev.productName].filter(Boolean).join(' ').trim();
  const hexVid = dev.vendorId.toString(16).padStart(4, '0');
  const hexPid = dev.productId.toString(16).padStart(4, '0');
  return {
    id: getUsbDeviceId(dev),
    name: label || `USB Printer (${hexVid}:${hexPid})`,
    driverName: 'Direct WebUSB',
    portName: `USB ${hexVid}:${hexPid}`,
    status: 'ready',
    source: 'webusb',
  };
}

export async function getPairedWebUsbPrinters(): Promise<DetectedPCPrinter[]> {
  const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithUsb) : null;
  if (!nav?.usb) return [];
  try {
    const devices = await nav.usb.getDevices();
    return devices.map(mapUsbDeviceToPrinter);
  } catch {
    return [];
  }
}

export async function requestWebUsbPrinter(): Promise<DetectedPCPrinter | null> {
  const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithUsb) : null;
  if (!nav?.usb) return null;
  try {
    const device = await nav.usb.requestDevice({
      filters: [{ classCode: 7 }], // USB Printer Class (0x07)
    });
    return mapUsbDeviceToPrinter(device);
  } catch {
    return null;
  }
}

/**
 * Sends raw ESC/POS bytes directly to a paired WebUSB printer (zero print dialog).
 */
export async function sendRawWebUsbBytes(
  printerId: string,
  payloadBytes: Uint8Array
): Promise<{ ok: boolean; error?: string }> {
  const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithUsb) : null;
  if (!nav?.usb) {
    return { ok: false, error: 'WebUSB is not available in this browser' };
  }

  let device: WebUsbDeviceLike | undefined;
  let claimedInterface: number | null = null;

  try {
    const devices = await nav.usb.getDevices();
    device = devices.find((d) => getUsbDeviceId(d) === printerId);
    if (!device) {
      return { ok: false, error: 'USB printer is not connected' };
    }

    if (!device.opened) {
      await device.open();
    }
    if (!device.configuration) {
      await device.selectConfiguration(1);
    }

    const interfaces = device.configuration?.interfaces ?? [];
    let outEndpoint: number | null = null;
    for (const iface of interfaces) {
      for (const alt of iface.alternates) {
        const ep = alt.endpoints.find((e) => e.direction === 'out');
        if (ep) {
          claimedInterface = iface.interfaceNumber;
          outEndpoint = ep.endpointNumber;
          break;
        }
      }
      if (outEndpoint !== null) break;
    }

    if (claimedInterface === null || outEndpoint === null) {
      return { ok: false, error: 'Could not locate USB printer output endpoint' };
    }

    await device.claimInterface(claimedInterface);
    const bufferCopy = new Uint8Array(payloadBytes.byteLength);
    bufferCopy.set(payloadBytes);
    const result = await device.transferOut(outEndpoint, bufferCopy);
    if (result.status !== 'ok') {
      return { ok: false, error: `USB transfer returned status: ${result.status}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Direct USB print failed',
    };
  } finally {
    try {
      if (device && claimedInterface !== null) {
        await device.releaseInterface(claimedInterface);
      }
      if (device?.opened) {
        await device.close();
      }
    } catch {
      // ignore cleanup errors
    }
  }
}

/**
 * Direct raw ESC/POS print over WebUSB (zero browser print dialog).
 */
export async function sendDirectWebUsbBarcodeJob(params: {
  printerId: string;
  barcodeValue: string;
  isEan13: boolean;
  companyName: string;
  productName: string;
  mrpText: string;
  priceText: string;
  batchText: string;
  expiryText: string;
  copies: number;
  showStoreName: boolean;
  showPrice: boolean;
  showBatchExpiry: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const enc = new TextEncoder();
  const chunks: number[] = [];
  const pushBytes = (...bytes: number[]) => chunks.push(...bytes);
  const pushTextLine = (txt: string) => {
    const encoded = enc.encode(`${txt}\n`);
    for (const b of encoded) chunks.push(b);
  };

  for (let i = 0; i < params.copies; i += 1) {
    // ESC @ Initialize
    pushBytes(0x1b, 0x40);
    // ESC a 1 Center align
    pushBytes(0x1b, 0x61, 0x01);

    if (params.showStoreName && params.companyName) {
      pushTextLine(params.companyName.toUpperCase().slice(0, 32));
    }
    // Bold on
    pushBytes(0x1b, 0x45, 0x01);
    pushTextLine(params.productName.slice(0, 32));
    // Bold off
    pushBytes(0x1b, 0x45, 0x00);

    // GS H 2 (HRI below barcode), GS h 56 (height), GS w 2 (bar width)
    pushBytes(0x1d, 0x48, 0x02, 0x1d, 0x68, 56, 0x1d, 0x77, 0x02);

    if (params.isEan13 && /^\d{13}$/.test(params.barcodeValue)) {
      // GS k 67 13 <digits> (EAN13)
      const digits = enc.encode(params.barcodeValue);
      pushBytes(0x1d, 0x6b, 67, digits.length);
      for (const b of digits) chunks.push(b);
    } else {
      // GS k 73 <len> {B <data> (CODE128)
      const payload = enc.encode(`{B${params.barcodeValue.slice(0, 24)}`);
      pushBytes(0x1d, 0x6b, 73, payload.length);
      for (const b of payload) chunks.push(b);
    }
    pushBytes(0x0a);

    if (params.showPrice) {
      pushTextLine(`${params.mrpText}  |  ${params.priceText}`);
    }
    if (params.showBatchExpiry && (params.batchText || params.expiryText)) {
      pushTextLine([params.batchText, params.expiryText].filter(Boolean).join('  '));
    }
    // Feed 2 lines
    pushBytes(0x0a, 0x0a);
  }

  return sendRawWebUsbBytes(params.printerId, new Uint8Array(chunks));
}

/**
 * Queries the local PC Printer Bridge (running on the user's Windows/macOS/Linux PC)
 * to retrieve ONLY real driver-installed printers whose status is Ready/Online.
 */
export async function fetchReadyPCPrinters(
  bridgeUrl: string = DEFAULT_BRIDGE_URL
): Promise<BridgeScanResult> {
  const cleanUrl = bridgeUrl.replace(/\/+$/, '');
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 1800);

  try {
    const res = await fetch(`${cleanUrl}/printers`, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    window.clearTimeout(timeoutId);

    if (!res.ok) {
      return {
        connected: false,
        printers: [],
        error: `Bridge responded with HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as {
      platform?: string;
      printers?: Array<{
        name?: string;
        driverName?: string;
        portName?: string;
        isDefault?: boolean;
        status?: string;
      }>;
    };

    const rawList = Array.isArray(data.printers) ? data.printers : [];
    const readyOnly: DetectedPCPrinter[] = rawList
      .filter((p) => Boolean(p?.name && p.name.trim()) && (!p.status || p.status === 'ready'))
      .map((p) => ({
        id: `pc:${p.name!.trim()}`,
        name: p.name!.trim(),
        driverName: p.driverName,
        portName: p.portName,
        isDefault: Boolean(p.isDefault),
        status: 'ready' as const,
        source: 'pc-bridge' as const,
      }));

    return {
      connected: true,
      platform: data.platform,
      printers: readyOnly,
    };
  } catch {
    window.clearTimeout(timeoutId);
    return {
      connected: false,
      printers: [],
    };
  }
}

/**
 * Sends a ready-to-print exact-millimeter PDF directly to the Local PC Printer Bridge
 * for silent direct printing (NO browser print dialog).
 */
export async function sendPdfJobToPCBridge(params: {
  bridgeUrl?: string;
  printerName: string;
  pdfBase64: string;
  paperWidthMm: number;
  isA4: boolean;
  jobName: string;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanUrl = (params.bridgeUrl || DEFAULT_BRIDGE_URL).replace(/\/+$/, '');
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(`${cleanUrl}/print`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        printerName: params.printerName,
        pdfBase64: params.pdfBase64,
        paperWidthMm: params.paperWidthMm,
        isA4: params.isA4,
        jobName: params.jobName,
      }),
    });
    window.clearTimeout(timeoutId);

    const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !payload.ok) {
      return {
        ok: false,
        error: payload.error || `Print bridge error (HTTP ${res.status})`,
      };
    }
    return { ok: true };
  } catch (err) {
    window.clearTimeout(timeoutId);
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Could not reach PC Printer Bridge on 127.0.0.1:17890',
    };
  }
}

export interface BarcodePdfPayload {
  filename: string;
  paperWidthMm: number;
  isSheet: boolean;
  labelWidthMm: number;
  labelHeightMm: number;
  perRow: number;
  gapMm: number;
  margins: { top: number; right: number; bottom: number; left: number };
  copies: number;
  companyName: string;
  productName: string;
  barcodeValue: string;
  mrpText: string;
  priceText: string;
  batchText: string;
  expiryText: string;
  showStoreName: boolean;
  showPrice: boolean;
  showBatchExpiry: boolean;
  compact: boolean;
  martNameSizePt: number;
  productNameSizePt: number;
  priceFontSizePt: number;
  svgElement: SVGSVGElement | null;
}

interface ParsedSvgRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ParsedSvgText {
  x: number;
  y: number;
  text: string;
  fontSize: number;
  align: 'left' | 'center' | 'right';
}

export interface ParsedBarcodeVector {
  viewWidth: number;
  viewHeight: number;
  rects: ParsedSvgRect[];
  texts: ParsedSvgText[];
}

function parseTranslate(transformAttr: string | null): { tx: number; ty: number } {
  if (!transformAttr) return { tx: 0, ty: 0 };
  const match = transformAttr.match(/translate\(\s*([-\d.]+)(?:[\s,]+([-\d.]+))?\s*\)/i);
  if (!match) return { tx: 0, ty: 0 };
  return {
    tx: Number.parseFloat(match[1]) || 0,
    ty: match[2] !== undefined ? Number.parseFloat(match[2]) || 0 : 0,
  };
}

function isWhiteFill(el: Element): boolean {
  const fillAttr = (el.getAttribute('fill') || '').toLowerCase().trim();
  const styleAttr = (el.getAttribute('style') || '').toLowerCase();
  if (fillAttr === '#ffffff' || fillAttr === '#fff' || fillAttr === 'white') return true;
  if (/fill\s*:\s*(#ffffff|#fff|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))/i.test(styleAttr)) {
    return true;
  }
  return false;
}

export function extractJsBarcodeVectors(svgEl: SVGSVGElement | null): ParsedBarcodeVector | null {
  if (!svgEl) return null;

  const vbAttr = svgEl.getAttribute('viewBox');
  let viewWidth = Number.parseFloat(svgEl.getAttribute('width') || '0') || 0;
  let viewHeight = Number.parseFloat(svgEl.getAttribute('height') || '0') || 0;
  if (vbAttr) {
    const parts = vbAttr
      .trim()
      .split(/[\s,]+/)
      .map((n) => Number.parseFloat(n));
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      viewWidth = parts[2];
      viewHeight = parts[3];
    }
  }
  if (viewWidth <= 0 || viewHeight <= 0) return null;

  const rects: ParsedSvgRect[] = [];
  const texts: ParsedSvgText[] = [];

  const walk = (node: Element, offsetX: number, offsetY: number) => {
    const { tx, ty } = parseTranslate(node.getAttribute('transform'));
    const curX = offsetX + tx;
    const curY = offsetY + ty;
    const tag = node.tagName.toLowerCase();

    if (tag === 'rect') {
      const w = Number.parseFloat(node.getAttribute('width') || '0') || 0;
      const h = Number.parseFloat(node.getAttribute('height') || '0') || 0;
      const x = Number.parseFloat(node.getAttribute('x') || '0') || 0;
      const y = Number.parseFloat(node.getAttribute('y') || '0') || 0;
      const isBg = isWhiteFill(node) || (w >= viewWidth * 0.98 && h >= viewHeight * 0.98);
      if (!isBg && w > 0 && h > 0) {
        rects.push({ x: curX + x, y: curY + y, w, h });
      }
      return;
    }

    if (tag === 'text') {
      const text = (node.textContent || '').trim();
      if (text) {
        const x = Number.parseFloat(node.getAttribute('x') || '0') || 0;
        const y = Number.parseFloat(node.getAttribute('y') || '0') || 0;
        const anchor = (node.getAttribute('text-anchor') || 'start').toLowerCase();
        const styleAttr = node.getAttribute('style') || '';
        const fontMatch = styleAttr.match(/(\d+(?:\.\d+)?)px/i);
        const fontSize = fontMatch ? Number.parseFloat(fontMatch[1]) : 10;
        const align: 'left' | 'center' | 'right' =
          anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left';
        texts.push({ x: curX + x, y: curY + y, text, fontSize, align });
      }
      return;
    }

    for (const child of Array.from(node.children)) {
      walk(child, curX, curY);
    }
  };

  walk(svgEl, 0, 0);
  if (rects.length === 0) return null;
  return { viewWidth, viewHeight, rects, texts };
}

function fitTextToWidth(doc: jsPDF, text: string, maxWidthMm: number): string {
  if (!text) return '';
  if (doc.getTextWidth(text) <= maxWidthMm) return text;
  let trimmed = text;
  while (trimmed.length > 2 && doc.getTextWidth(`${trimmed}…`) > maxWidthMm) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

/**
 * Generates a real, scanner-grade pure-vector exact-millimeter PDF document
 * matching 58mm, 80mm, 108mm, or A4 paper width, custom label dimensions,
 * barcodes per row, gap, and Top/Right/Bottom/Left margins.
 */
export function buildBarcodeLabelsPdf(p: BarcodePdfPayload): {
  doc: jsPDF;
  filename: string;
  base64Pdf: string;
} {
  const totalRows = Math.ceil(p.copies / p.perRow);
  const pageWidthMm = p.paperWidthMm;
  const pageHeightMm = p.isSheet
    ? 297
    : Math.max(
        20,
        Math.round(
          (p.margins.top +
            totalRows * p.labelHeightMm +
            Math.max(0, totalRows - 1) * p.gapMm +
            p.margins.bottom) *
            10
        ) / 10
      );

  const orientation = pageWidthMm > pageHeightMm ? 'landscape' : 'portrait';
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: [pageWidthMm, pageHeightMm],
    compress: true,
  });

  const usableHeightMm = Math.max(
    p.labelHeightMm,
    pageHeightMm - p.margins.top - p.margins.bottom
  );
  const rowsPerPage = p.isSheet
    ? Math.max(1, Math.floor((usableHeightMm + p.gapMm) / (p.labelHeightMm + p.gapMm)))
    : totalRows;
  const labelsPerPage = Math.max(1, rowsPerPage * p.perRow);

  const vectorBarcode = extractJsBarcodeVectors(p.svgElement);
  const padX = Math.min(1.8, p.labelWidthMm * 0.04);
  const padY = Math.min(1.4, p.labelHeightMm * 0.05);

  const storePt = Math.max(6, Math.min(14, p.martNameSizePt || 8));
  const namePt = Math.max(7, Math.min(16, p.productNameSizePt || 10));
  const pricePt = Math.max(7, Math.min(14, p.priceFontSizePt || 9));
  const batchPt = Math.max(5.5, Math.min(10, Math.round((pricePt - 2) * 10) / 10));

  const ptToMm = 0.352778;

  for (let idx = 0; idx < p.copies; idx += 1) {
    if (idx > 0 && idx % labelsPerPage === 0) {
      doc.addPage([pageWidthMm, pageHeightMm], orientation);
    }

    const indexOnPage = idx % labelsPerPage;
    const row = Math.floor(indexOnPage / p.perRow);
    const col = indexOnPage % p.perRow;

    const cardX = p.margins.left + col * (p.labelWidthMm + p.gapMm);
    const cardY = p.margins.top + row * (p.labelHeightMm + p.gapMm);
    const innerX = cardX + padX;
    const innerW = Math.max(10, p.labelWidthMm - padX * 2);

    // Pure white label background
    doc.setFillColor(255, 255, 255);
    doc.rect(cardX, cardY, p.labelWidthMm, p.labelHeightMm, 'F');

    // Subtle cut guide border on A4 sheets
    if (p.isSheet) {
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.15);
      doc.rect(cardX, cardY, p.labelWidthMm, p.labelHeightMm, 'S');
    }

    let topCursor = cardY + padY;
    let bottomCursor = cardY + p.labelHeightMm - padY;

    // 1. Store Name (top)
    if (p.showStoreName && p.companyName) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(storePt);
      doc.setTextColor(51, 65, 85);
      const storeLine = fitTextToWidth(doc, p.companyName.toUpperCase(), innerW);
      topCursor += storePt * ptToMm * 0.85;
      doc.text(storeLine, cardX + p.labelWidthMm / 2, topCursor, { align: 'center' });
      topCursor += 0.8;
    }

    // 2. Product Name (below store name)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(namePt);
    doc.setTextColor(0, 0, 0);
    const nameLine = fitTextToWidth(doc, p.productName, innerW);
    topCursor += namePt * ptToMm * 0.88;
    doc.text(nameLine, cardX + p.labelWidthMm / 2, topCursor, { align: 'center' });
    topCursor += 0.9;

    // 3. Batch / Expiry (bottom-most)
    if (p.showBatchExpiry && (p.batchText || p.expiryText)) {
      doc.setFont('courier', 'normal');
      doc.setFontSize(batchPt);
      doc.setTextColor(30, 41, 59);
      if (p.batchText) {
        doc.text(fitTextToWidth(doc, p.batchText, innerW * 0.5), innerX, bottomCursor, {
          align: 'left',
        });
      }
      if (p.expiryText) {
        doc.text(
          fitTextToWidth(doc, p.expiryText, innerW * 0.5),
          innerX + innerW,
          bottomCursor,
          { align: 'right' }
        );
      }
      bottomCursor -= batchPt * ptToMm * 1.15;
    }

    // 4. Price & MRP (above batch)
    if (p.showPrice) {
      doc.setFont('courier', 'normal');
      doc.setFontSize(pricePt);
      doc.setTextColor(71, 85, 105);
      doc.text(fitTextToWidth(doc, p.mrpText, innerW * 0.55), innerX, bottomCursor, {
        align: 'left',
      });

      doc.setFont('courier', 'bold');
      doc.setFontSize(pricePt + 0.4);
      doc.setTextColor(0, 0, 0);
      doc.text(fitTextToWidth(doc, p.priceText, innerW * 0.45), innerX + innerW, bottomCursor, {
        align: 'right',
      });

      const lineY = bottomCursor - pricePt * ptToMm * 0.95 - 0.5;
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.15);
      doc.line(innerX, lineY, innerX + innerW, lineY);
      bottomCursor = lineY - 0.7;
    }

    // 5. Pure Vector JsBarcode (#000000 bars + monospace digits) in remaining middle box
    const barBoxX = innerX;
    const barBoxY = topCursor;
    const barBoxW = innerW;
    const barBoxH = Math.max(5, bottomCursor - topCursor);

    if (vectorBarcode) {
      const scale = Math.min(
        barBoxW / vectorBarcode.viewWidth,
        barBoxH / vectorBarcode.viewHeight
      );
      const drawW = vectorBarcode.viewWidth * scale;
      const drawH = vectorBarcode.viewHeight * scale;
      const offX = barBoxX + (barBoxW - drawW) / 2;
      const offY = barBoxY + (barBoxH - drawH) / 2;

      doc.setFillColor(0, 0, 0);
      for (const r of vectorBarcode.rects) {
        doc.rect(offX + r.x * scale, offY + r.y * scale, r.w * scale, r.h * scale, 'F');
      }

      doc.setFont('courier', 'bold');
      doc.setTextColor(0, 0, 0);
      for (const t of vectorBarcode.texts) {
        const fontPt = Math.max(4.5, Math.min(12, t.fontSize * scale * 2.83465));
        doc.setFontSize(fontPt);
        doc.text(t.text, offX + t.x * scale, offY + t.y * scale, { align: t.align });
      }
    } else {
      // Fallback text only if SVG ref was unavailable
      doc.setFont('courier', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(0, 0, 0);
      doc.text(p.barcodeValue, cardX + p.labelWidthMm / 2, barBoxY + barBoxH / 2, {
        align: 'center',
      });
    }
  }

  const dataUri = doc.output('datauristring');
  const base64Pdf = dataUri.includes(',') ? dataUri.split(',')[1] : dataUri;

  return {
    doc,
    filename: p.filename.endsWith('.pdf') ? p.filename : `${p.filename}.pdf`,
    base64Pdf,
  };
}

/**
 * Downloads a zero-dependency Node.js local PC Printer Bridge script (`pos-printer-bridge.mjs`).
 * When run on the store's Windows / macOS / Linux PC (`node pos-printer-bridge.mjs`),
 * the browser POS automatically lists ONLY real Ready driver printers connected to that PC
 * and prints received PDF label jobs silently & directly to the selected driver printer.
 */
export function downloadPCPrinterBridgeScript(): void {
  const scriptContent = `#!/usr/bin/env node
/**
 * Grafino POS — Local PC Direct Printer Bridge (Zero Dependencies, Node 18+)
 *
 * Run on the Windows, macOS, or Linux PC connected to your thermal/office printers:
 *   node pos-printer-bridge.mjs
 *
 * Endpoints on http://127.0.0.1:17890:
 *   GET  /printers  -> Lists ONLY Ready / Online OS driver printers
 *   POST /print     -> Prints exact-millimeter PDF directly to the selected driver printer (no dialog)
 */
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const PORT = 17890;
const HOST = '127.0.0.1';

async function listReadyPrinters() {
  const platform = os.platform();
  if (platform === 'win32') {
    const psCmd = [
      'Get-Printer |',
      'Where-Object { $_.WorkOffline -eq $false -and ($_.PrinterStatus -eq "Normal" -or $_.PrinterStatus -eq 0 -or $_.PrinterStatus -eq "Idle") } |',
      'Select-Object Name,DriverName,PortName,Default |',
      'ConvertTo-Json -Compress',
    ].join(' ');
    const { stdout } = await execFileAsync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      psCmd,
    ]);
    const trimmed = stdout.trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    const items = Array.isArray(parsed) ? parsed : [parsed];
    return items
      .filter((p) => p && p.Name)
      .map((p) => ({
        name: String(p.Name),
        driverName: p.DriverName ? String(p.DriverName) : undefined,
        portName: p.PortName ? String(p.PortName) : undefined,
        isDefault: Boolean(p.Default),
        status: 'ready',
      }));
  }

  let defaultPrinter = '';
  try {
    const defOut = await execFileAsync('lpstat', ['-d']);
    const match = defOut.stdout.match(/destination:\\s*(.+)/i);
    if (match) defaultPrinter = match[1].trim();
  } catch {
    // ignore if no default set
  }

  const { stdout } = await execFileAsync('lpstat', ['-p']);
  const printers = [];
  for (const line of stdout.split(/\\r?\\n/)) {
    const match = line.match(/^printer\\s+(\\S+)\\s+(.+)$/i);
    if (!match) continue;
    const name = match[1];
    const rest = match[2].toLowerCase();
    const isReady =
      (rest.includes('idle') || rest.includes('ready') || rest.includes('enabled')) &&
      !rest.includes('disabled') &&
      !rest.includes('offline');
    if (isReady) {
      printers.push({
        name,
        driverName: 'CUPS Driver',
        isDefault: name === defaultPrinter,
        status: 'ready',
      });
    }
  }
  return printers;
}

async function printPdfDirectly({ printerName, pdfBase64, jobName }) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grafino-pos-print-'));
  const pdfPath = path.join(tmpDir, 'labels.pdf');
  await fs.writeFile(pdfPath, Buffer.from(pdfBase64, 'base64'));

  try {
    if (os.platform() === 'win32') {
      const safePrinter = printerName.replace(/'/g, "''");
      const safePdf = pdfPath.replace(/'/g, "''");
      await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        \`Start-Process -FilePath '\${safePdf}' -Verb PrintTo -ArgumentList '"\${safePrinter}"' -WindowStyle Hidden\`,
      ]);
    } else {
      await execFileAsync('lp', ['-d', printerName, '-t', jobName || 'POS Labels', pdfPath]);
    }
  } finally {
    setTimeout(() => {
      fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }, 15000);
  }
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET' && req.url === '/printers') {
    try {
      const printers = await listReadyPrinters();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, platform: os.platform(), printers }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err), printers: [] }));
    }
    return;
  }

  if (req.method === 'POST' && req.url === '/print') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        if (!payload.printerName || !payload.pdfBase64) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'printerName and pdfBase64 are required' }));
          return;
        }
        await printPdfDirectly(payload);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: false, error: 'Not found' }));
});

server.listen(PORT, HOST, () => {
  console.log(\`Grafino POS Direct Printer Bridge running at http://\${HOST}:\${PORT}\`);
  console.log('Keep this terminal open to auto-detect Ready PC printers and direct-print without print popups.');
});
`;

  const blob = new Blob([scriptContent], { type: 'text/javascript;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'pos-printer-bridge.mjs';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
