import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { CapacitorThermalPrinter, type BluetoothDevice } from 'capacitor-thermal-printer';
import { jsPDF } from 'jspdf';

export const BT_PRINTER_STORAGE_KEY = 'grafino_bt_printer';

export interface SavedBluetoothPrinter {
  address: string;
  name: string;
  paperWidthMm?: 58 | 80;
}

export interface BluetoothPrinterDevice {
  name: string;
  address: string;
}

export interface BluetoothReceiptItem {
  name: string;
  quantityLabel: string;
  unitPriceText: string;
  lineTotalText: string;
  packLabel?: string;
  promoLabel?: string;
}

export interface BluetoothReceiptData {
  shopName: string;
  branchName?: string;
  address?: string;
  phone?: string;
  taxNumber?: string;
  headerNote?: string;
  invoiceNumber: string;
  dateTime: string;
  registerName?: string;
  cashierName?: string;
  customerName?: string;
  isRefund?: boolean;
  items: BluetoothReceiptItem[];
  subtotalText: string;
  discountText?: string;
  taxLabel?: string;
  taxText?: string;
  grandTotalText: string;
  totalSavingsText?: string;
  payments: Array<{ label: string; amountText: string }>;
  totalPaidText?: string;
  changeDueText?: string;
  footerNote?: string;
}

export interface ElectronPrinterInfo {
  name: string;
  displayName?: string;
  description?: string;
  status?: number;
  isDefault?: boolean;
  options?: Record<string, string>;
}

export interface ElectronSilentPrintPayload {
  html: string;
  printerName?: string;
  pageWidthMm?: number;
  pageHeightMm?: number;
}

export interface ElectronSilentPrintResult {
  ok: boolean;
  error?: string;
}

export interface ElectronPOSBridge {
  isDesktop: boolean;
  getPrinters: () => Promise<ElectronPrinterInfo[]>;
  printSilent: (payload: ElectronSilentPrintPayload) => Promise<ElectronSilentPrintResult>;
}

declare global {
  interface Window {
    electronPOS?: ElectronPOSBridge;
  }
}

export interface DetectedPCPrinter {
  id: string;
  name: string;
  displayName?: string;
  driverName?: string;
  isDefault?: boolean;
  status: 'ready';
  source: 'electron';
}

export function isElectronDesktop(): boolean {
  return Boolean(typeof window !== 'undefined' && window.electronPOS?.isDesktop);
}

export function isCapacitorNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getSavedBluetoothPrinter(): SavedBluetoothPrinter | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(BT_PRINTER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedBluetoothPrinter>;
    if (!parsed || typeof parsed.address !== 'string' || !parsed.address.trim()) {
      return null;
    }
    const width: 58 | 80 | undefined =
      parsed.paperWidthMm === 58 ? 58 : parsed.paperWidthMm === 80 ? 80 : undefined;
    return {
      address: parsed.address.trim(),
      name:
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim()
          : 'Bluetooth Printer',
      ...(width ? { paperWidthMm: width } : {}),
    };
  } catch {
    return null;
  }
}

export function saveBluetoothPrinter(printer: SavedBluetoothPrinter): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BT_PRINTER_STORAGE_KEY, JSON.stringify(printer));
  } catch {
    // ignore storage errors
  }
}

export function updateSavedBluetoothPaperWidth(paperWidthMm: 58 | 80): void {
  const existing = getSavedBluetoothPrinter();
  if (!existing) return;
  saveBluetoothPrinter({ ...existing, paperWidthMm });
}

export function clearSavedBluetoothPrinter(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(BT_PRINTER_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function sanitizeEscPosText(value: string): string {
  return String(value ?? '')
    .replace(/₹|₨/g, 'Rs.')
    .replace(/×/g, 'x')
    .replace(/[—–]/g, '-')
    .replace(/·/g, '|')
    .replace(/…/g, '...')
    .replace(/[^\x20-\x7E\n]/g, '');
}

function formatTwoColumnEscLine(left: string, right: string, cols: number): string {
  const cleanLeft = sanitizeEscPosText(left).trim();
  const cleanRight = sanitizeEscPosText(right).trim();
  if (!cleanRight) return cleanLeft.slice(0, cols);
  if (cleanRight.length >= cols) return cleanRight.slice(0, cols);
  const maxLeft = Math.max(1, cols - cleanRight.length - 1);
  const clippedLeft =
    cleanLeft.length > maxLeft ? `${cleanLeft.slice(0, Math.max(1, maxLeft - 1))}.` : cleanLeft;
  const spaces = Math.max(1, cols - clippedLeft.length - cleanRight.length);
  return `${clippedLeft}${' '.repeat(spaces)}${cleanRight}`;
}

function wrapEscPosLines(text: string, cols: number): string[] {
  const clean = sanitizeEscPosText(text);
  const paragraphs = clean.split(/\r?\n/);
  const result: string[] = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    let remaining = trimmed;
    while (remaining.length > cols) {
      let splitIdx = remaining.lastIndexOf(' ', cols);
      if (splitIdx <= 0) splitIdx = cols;
      result.push(remaining.slice(0, splitIdx).trim());
      remaining = remaining.slice(splitIdx).trim();
    }
    if (remaining) result.push(remaining);
  }
  return result;
}

/**
 * Starts Android Bluetooth discovery via CapacitorThermalPrinter and returns
 * paired / nearby thermal printers (`name`, `address`).
 */
export async function scanBluetoothPrinters(timeoutMs = 7000): Promise<BluetoothPrinterDevice[]> {
  if (!isCapacitorNative()) {
    return [];
  }

  const found = new Map<string, BluetoothPrinterDevice>();
  const handles: PluginListenerHandle[] = [];

  try {
    let finishResolve: (() => void) | null = null;
    const donePromise = new Promise<void>((resolve) => {
      finishResolve = resolve;
    });

    const addDevices = (devices: BluetoothDevice[]) => {
      if (!Array.isArray(devices)) return;
      for (const dev of devices) {
        const addr = typeof dev?.address === 'string' ? dev.address.trim() : '';
        if (!addr) continue;
        const devName =
          typeof dev?.name === 'string' && dev.name.trim() ? dev.name.trim() : 'Bluetooth Printer';
        found.set(addr, { name: devName, address: addr });
      }
    };

    handles.push(
      await CapacitorThermalPrinter.addListener('discoverDevices', (payload) => {
        addDevices(payload?.devices ?? []);
      })
    );

    handles.push(
      await CapacitorThermalPrinter.addListener('discoveryFinish', () => {
        finishResolve?.();
      })
    );

    await CapacitorThermalPrinter.startScan();

    await Promise.race([
      donePromise,
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, timeoutMs);
      }),
    ]);

    try {
      await CapacitorThermalPrinter.stopScan();
    } catch {
      // ignore if already stopped
    }
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? err.message
        : 'Unable to scan Bluetooth printers. Check Bluetooth and location permissions.'
    );
  } finally {
    for (const handle of handles) {
      try {
        await handle.remove();
      } catch {
        // ignore listener cleanup error
      }
    }
  }

  return Array.from(found.values());
}

/**
 * Connects to a Bluetooth thermal printer by MAC address and persists it in
 * `localStorage` (`grafino_bt_printer`) so future prints auto-reconnect silently.
 */
export async function connectBluetoothPrinter(
  address: string,
  fallbackName?: string,
  paperWidthMm?: 58 | 80
): Promise<{ ok: boolean; device?: SavedBluetoothPrinter; error?: string }> {
  const cleanAddress = (address || '').trim();
  if (!cleanAddress) {
    return { ok: false, error: 'Printer Bluetooth address is required.' };
  }
  if (!isCapacitorNative()) {
    return { ok: false, error: 'Bluetooth thermal printing requires the Android app.' };
  }

  try {
    const connected = await CapacitorThermalPrinter.connect({ address: cleanAddress });
    const isNowConnected = Boolean(connected) || (await CapacitorThermalPrinter.isConnected());
    if (!isNowConnected) {
      return {
        ok: false,
        error: 'Could not connect to the selected Bluetooth printer. Ensure it is powered on and paired.',
      };
    }

    const existing = getSavedBluetoothPrinter();
    const resolvedWidth: 58 | 80 =
      paperWidthMm === 58 || paperWidthMm === 80
        ? paperWidthMm
        : existing?.paperWidthMm === 58
          ? 58
          : 80;

    const saved: SavedBluetoothPrinter = {
      address: connected?.address?.trim() || cleanAddress,
      name: connected?.name?.trim() || fallbackName?.trim() || existing?.name || 'Bluetooth Printer',
      paperWidthMm: resolvedWidth,
    };
    saveBluetoothPrinter(saved);
    return { ok: true, device: saved };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Bluetooth printer connection failed. Make sure the printer is turned on.',
    };
  }
}

/**
 * Formats and silently prints an ESC/POS thermal receipt (58mm = 32 chars/line,
 * 80mm = 48 chars/line) to the saved Android Bluetooth thermal printer.
 */
export async function printBluetoothReceipt(
  receiptData: BluetoothReceiptData,
  paperWidthMm: 58 | 80 = 80
): Promise<{ ok: boolean; printerName: string; error?: string }> {
  if (!isCapacitorNative()) {
    return {
      ok: false,
      printerName: '',
      error: 'Bluetooth printing is only supported on Android.',
    };
  }

  const saved = getSavedBluetoothPrinter();
  if (!saved) {
    return {
      ok: false,
      printerName: '',
      error: 'No Bluetooth thermal printer connected. Connect one in Settings first.',
    };
  }

  const widthMm: 58 | 80 = paperWidthMm === 58 ? 58 : 80;
  const cols = widthMm <= 60 ? 32 : 48;
  const dashed = '-'.repeat(cols);
  const solid = '='.repeat(cols);

  try {
    let connected = false;
    try {
      connected = await CapacitorThermalPrinter.isConnected();
    } catch {
      connected = false;
    }

    if (!connected) {
      const reconnected = await CapacitorThermalPrinter.connect({ address: saved.address });
      if (!reconnected && !(await CapacitorThermalPrinter.isConnected())) {
        return {
          ok: false,
          printerName: saved.name,
          error: `Could not auto-reconnect to Bluetooth printer (${saved.name}). Turn on the printer and try again.`,
        };
      }
    }

    const printer = CapacitorThermalPrinter.begin().clearFormatting();

    // Header (Centered)
    printer.align('center').bold(true).doubleHeight(true);
    for (const ln of wrapEscPosLines(receiptData.shopName || 'GRAFINO POS', cols)) {
      printer.text(`${ln}\n`);
    }
    printer.doubleHeight(false).bold(false);

    const metaHeader = [
      receiptData.branchName,
      receiptData.address,
      receiptData.phone ? `Tel: ${receiptData.phone}` : '',
      receiptData.taxNumber ? `Tax ID: ${receiptData.taxNumber}` : '',
      receiptData.headerNote,
    ].filter((line): line is string => Boolean(line && line.trim()));

    for (const info of metaHeader) {
      for (const ln of wrapEscPosLines(info, cols)) {
        printer.text(`${ln}\n`);
      }
    }

    // Document Metadata (Left-aligned)
    printer.align('left').text(`${dashed}\n`);
    const invTitle = receiptData.isRefund
      ? `${receiptData.invoiceNumber} (REFUND)`
      : receiptData.invoiceNumber;
    printer.bold(true).text(`${formatTwoColumnEscLine('Invoice:', invTitle, cols)}\n`).bold(false);
    printer.text(`${formatTwoColumnEscLine('Date:', receiptData.dateTime, cols)}\n`);
    if (receiptData.registerName) {
      printer.text(`${formatTwoColumnEscLine('Register:', receiptData.registerName, cols)}\n`);
    }
    if (receiptData.cashierName) {
      printer.text(`${formatTwoColumnEscLine('Cashier:', receiptData.cashierName, cols)}\n`);
    }
    if (receiptData.customerName) {
      printer
        .bold(true)
        .text(`${formatTwoColumnEscLine('Customer:', receiptData.customerName, cols)}\n`)
        .bold(false);
    }

    // Itemized Lines
    printer.text(`${dashed}\n`);
    printer.bold(true).text(`${formatTwoColumnEscLine('ITEM', 'TOTAL', cols)}\n`).bold(false);
    printer.text(`${dashed}\n`);

    for (const item of receiptData.items) {
      const nameLines = wrapEscPosLines(item.name, Math.max(12, cols - 12));
      const firstName = nameLines[0] || 'Item';
      printer.bold(true).text(`${formatTwoColumnEscLine(firstName, item.lineTotalText, cols)}\n`).bold(false);
      for (let i = 1; i < nameLines.length; i += 1) {
        printer.text(`${nameLines[i]}\n`);
      }
      const detail = `  ${item.quantityLabel} x ${item.unitPriceText}${
        item.packLabel ? ` [${item.packLabel}]` : ''
      }`;
      for (const ln of wrapEscPosLines(detail, cols)) {
        printer.text(`${ln}\n`);
      }
      if (item.promoLabel) {
        for (const ln of wrapEscPosLines(`  ${item.promoLabel}`, cols)) {
          printer.text(`${ln}\n`);
        }
      }
    }

    // Totals
    printer.text(`${dashed}\n`);
    printer.text(`${formatTwoColumnEscLine('Subtotal:', receiptData.subtotalText, cols)}\n`);
    if (receiptData.discountText) {
      printer.text(`${formatTwoColumnEscLine('Discount:', receiptData.discountText, cols)}\n`);
    }
    if (receiptData.taxText) {
      printer.text(
        `${formatTwoColumnEscLine(`${receiptData.taxLabel || 'Tax / VAT'}:`, receiptData.taxText, cols)}\n`
      );
    }

    printer.text(`${solid}\n`);
    printer
      .bold(true)
      .doubleHeight(true)
      .text(
        `${formatTwoColumnEscLine(
          receiptData.isRefund ? 'REFUND TOTAL' : 'GRAND TOTAL',
          receiptData.grandTotalText,
          cols
        )}\n`
      )
      .doubleHeight(false)
      .bold(false);
    printer.text(`${solid}\n`);

    if (receiptData.totalSavingsText) {
      printer
        .align('center')
        .bold(true)
        .text(`YOU SAVED ${sanitizeEscPosText(receiptData.totalSavingsText)} ON MRP!\n`)
        .bold(false)
        .align('left');
    }

    // Payment Method Summary
    if (receiptData.payments.length > 0) {
      for (const pay of receiptData.payments) {
        printer.text(`${formatTwoColumnEscLine(pay.label, pay.amountText, cols)}\n`);
      }
    }
    if (receiptData.totalPaidText) {
      printer.text(`${formatTwoColumnEscLine('Total Paid:', receiptData.totalPaidText, cols)}\n`);
    }
    if (receiptData.changeDueText) {
      printer
        .bold(true)
        .text(`${formatTwoColumnEscLine('Change Due:', receiptData.changeDueText, cols)}\n`)
        .bold(false);
    }

    // Footer & Paper Cut/Feed
    printer.text(`${dashed}\n`);
    if (receiptData.footerNote) {
      printer.align('center');
      for (const ln of wrapEscPosLines(receiptData.footerNote, cols)) {
        printer.text(`${ln}\n`);
      }
    }

    printer.align('center').text('\n\n\n').feedCutPaper();
    await printer.write();

    return { ok: true, printerName: saved.name };
  } catch (err) {
    return {
      ok: false,
      printerName: saved.name,
      error:
        err instanceof Error
          ? err.message
          : `Bluetooth print failed on ${saved.name}. Check printer paper and power.`,
    };
  }
}

export async function printBluetoothTestReceipt(
  storeName: string,
  paperWidthMm: 58 | 80 = 80
): Promise<{ ok: boolean; printerName: string; error?: string }> {
  return printBluetoothReceipt(
    {
      shopName: storeName || 'GRAFINO POS',
      branchName: 'Bluetooth Printer Test',
      invoiceNumber: 'TEST-001',
      dateTime: new Date().toLocaleString(),
      items: [
        {
          name: 'Sample Thermal Line Item',
          quantityLabel: '1 pcs',
          unitPriceText: 'Rs. 100.00',
          lineTotalText: 'Rs. 100.00',
        },
      ],
      subtotalText: 'Rs. 100.00',
      grandTotalText: 'Rs. 100.00',
      payments: [{ label: 'Cash', amountText: 'Rs. 100.00' }],
      changeDueText: 'Rs. 0.00',
      footerNote: `${paperWidthMm}mm ESC/POS Bluetooth print test OK!`,
    },
    paperWidthMm
  );
}

/**
 * Strips any internal prefix (`win:`, `pc:`, `usb:`) and converts sentinel IDs
 * (`default`, `pdf`, `browser`) to empty string so Electron uses the system default printer.
 */
export function normalizePrinterDeviceName(printerIdOrName?: string): string {
  const raw = (printerIdOrName || '').trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (lower === 'default' || lower === 'pdf' || lower === 'browser' || lower === 'save as pdf' || lower === 'save as pdf (default)') {
    return '';
  }
  return raw.replace(/^(win:|pc:|usb:)/i, '').trim();
}

/**
 * Loads all installed OS printers natively via Electron IPC (`window.electronPOS.getPrinters()`).
 * Returns an empty list when opened in a standard web browser.
 */
export async function getDesktopPrinters(): Promise<DetectedPCPrinter[]> {
  if (!isElectronDesktop() || !window.electronPOS?.getPrinters) {
    return [];
  }
  try {
    const list = await window.electronPOS.getPrinters();
    if (!Array.isArray(list)) return [];
    return list
      .filter((p) => Boolean(p && typeof p.name === 'string' && p.name.trim()))
      .map((p) => {
        const cleanName = p.name.trim();
        const driver =
          p.description?.trim() ||
          p.options?.['printer-make-and-model']?.trim() ||
          'Windows Printer';
        return {
          id: `win:${cleanName}`,
          name: cleanName,
          displayName: p.displayName?.trim() || cleanName,
          driverName: driver,
          isDefault: Boolean(p.isDefault),
          status: 'ready' as const,
          source: 'electron' as const,
        };
      });
  } catch {
    return [];
  }
}

export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function serializeSvgMarkup(svgEl: SVGSVGElement | null | undefined): string {
  if (!svgEl || typeof XMLSerializer === 'undefined') return '';
  try {
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    if (!clone.getAttribute('xmlns')) {
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    const existingStyle = clone.getAttribute('style') || '';
    clone.setAttribute(
      'style',
      `${existingStyle};width:100%;height:100%;max-width:100%;max-height:100%;display:block;`
    );
    return new XMLSerializer().serializeToString(clone);
  } catch {
    return '';
  }
}

/**
 * Cleanly prints standalone HTML in a standard web browser using a hidden iframe
 * so the main POS screen layout is never disturbed.
 */
export function printHtmlViaHiddenIframe(html: string): Promise<{ ok: boolean; error?: string }> {
  if (typeof document === 'undefined') {
    return Promise.resolve({ ok: false, error: 'Browser document is not available.' });
  }

  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      try {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      } catch {
        // ignore cleanup issues
      }
    };

    document.body.appendChild(iframe);

    const win = iframe.contentWindow;
    const doc = iframe.contentDocument || win?.document;
    if (!win || !doc) {
      cleanup();
      resolve({ ok: false, error: 'Unable to open browser print frame.' });
      return;
    }

    const triggerPrint = () => {
      try {
        win.focus();
        const onAfterPrint = () => {
          win.removeEventListener('afterprint', onAfterPrint);
          cleanup();
        };
        win.addEventListener('afterprint', onAfterPrint);
        win.print();
        window.setTimeout(cleanup, 60000);
        resolve({ ok: true });
      } catch (err) {
        cleanup();
        resolve({
          ok: false,
          error: err instanceof Error ? err.message : 'Browser print failed.',
        });
      }
    };

    doc.open();
    doc.write(html);
    doc.close();

    // Allow inline SVG and embedded data-URL logos to settle before invoking print
    window.setTimeout(triggerPrint, 120);
  });
}

/**
 * Prints standalone HTML silently via Electron IPC when running inside the Windows Desktop `.exe`,
 * or falls back cleanly to `window.print()` via a hidden iframe in normal web browsers.
 */
export async function printStandaloneHtml(params: {
  html: string;
  printerName?: string;
  pageWidthMm?: number;
  pageHeightMm?: number;
}): Promise<{
  ok: boolean;
  mode: 'electron' | 'browser-print';
  printerName: string;
  error?: string;
}> {
  if (isElectronDesktop() && window.electronPOS?.printSilent) {
    const cleanDeviceName = normalizePrinterDeviceName(params.printerName);
    try {
      const res = await window.electronPOS.printSilent({
        html: params.html,
        printerName: cleanDeviceName,
        pageWidthMm: params.pageWidthMm,
        pageHeightMm: params.pageHeightMm,
      });
      return {
        ok: Boolean(res?.ok),
        mode: 'electron',
        printerName: cleanDeviceName || 'Default Windows Printer',
        error: res?.ok ? undefined : res?.error || 'Silent print failed.',
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'electron',
        printerName: cleanDeviceName || 'Default Windows Printer',
        error: err instanceof Error ? err.message : 'Desktop silent print failed.',
      };
    }
  }

  const browserRes = await printHtmlViaHiddenIframe(params.html);
  return {
    ok: browserRes.ok,
    mode: 'browser-print',
    printerName: 'Browser Print',
    error: browserRes.error,
  };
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

/**
 * Generates a complete standalone HTML document with exact millimeter `@page` CSS
 * and crisp inline-SVG barcodes for direct Electron silent printing or browser iframe print.
 */
export function buildBarcodeLabelsHtml(p: BarcodePdfPayload): {
  html: string;
  pageWidthMm: number;
  pageHeightMm: number;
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

  const usableHeightMm = Math.max(
    p.labelHeightMm,
    pageHeightMm - p.margins.top - p.margins.bottom
  );
  const rowsPerPage = p.isSheet
    ? Math.max(1, Math.floor((usableHeightMm + p.gapMm) / (p.labelHeightMm + p.gapMm)))
    : totalRows;
  const labelsPerPage = Math.max(1, rowsPerPage * p.perRow);

  const storePt = Math.max(6, Math.min(14, p.martNameSizePt || 8));
  const namePt = Math.max(7, Math.min(16, p.productNameSizePt || 10));
  const pricePt = Math.max(7, Math.min(14, p.priceFontSizePt || 9));
  const batchPt = Math.max(5.5, Math.min(10, Math.round((pricePt - 2) * 10) / 10));
  const padX = Math.min(1.8, p.labelWidthMm * 0.04);
  const padY = Math.min(1.4, p.labelHeightMm * 0.05);

  const svgMarkup = serializeSvgMarkup(p.svgElement);
  const barcodeBlock = svgMarkup
    ? `<div style="flex:1;min-height:0;width:100%;display:flex;align-items:center;justify-content:center;overflow:hidden;">${svgMarkup}</div>`
    : `<div style="flex:1;min-height:0;width:100%;display:flex;align-items:center;justify-content:center;font-family:monospace;font-weight:700;font-size:8pt;">${escapeHtml(
        p.barcodeValue
      )}</div>`;

  const labelCardHtml = `
    <div style="box-sizing:border-box;width:${p.labelWidthMm}mm;height:${p.labelHeightMm}mm;background:#ffffff;${
      p.isSheet ? 'border:0.15mm solid #cbd5e1;' : ''
    }padding:${padY}mm ${padX}mm;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;page-break-inside:avoid;break-inside:avoid;">
      <div style="text-align:center;line-height:1.12;flex-shrink:0;">
        ${
          p.showStoreName && p.companyName
            ? `<div style="font-family:Arial,Helvetica,sans-serif;font-weight:700;font-size:${storePt}pt;color:#334155;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
                p.companyName
              )}</div>`
            : ''
        }
        <div style="font-family:Arial,Helvetica,sans-serif;font-weight:700;font-size:${namePt}pt;color:#000000;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:0.4mm;">${escapeHtml(
          p.productName
        )}</div>
      </div>
      ${barcodeBlock}
      <div style="flex-shrink:0;">
        ${
          p.showPrice
            ? `<div style="display:flex;align-items:baseline;justify-content:space-between;gap:1mm;border-top:0.15mm solid #cbd5e1;padding-top:0.5mm;font-family:'Courier New',Courier,monospace;">
                <span style="font-size:${pricePt}pt;color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
                  p.mrpText
                )}</span>
                <span style="font-size:${pricePt + 0.4}pt;font-weight:700;color:#000000;white-space:nowrap;">${escapeHtml(
                  p.priceText
                )}</span>
              </div>`
            : ''
        }
        ${
          p.showBatchExpiry && (p.batchText || p.expiryText)
            ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:1mm;font-family:'Courier New',Courier,monospace;font-size:${batchPt}pt;color:#1e293b;margin-top:0.3mm;">
                <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
                  p.batchText
                )}</span>
                <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
                  p.expiryText
                )}</span>
              </div>`
            : ''
        }
      </div>
    </div>
  `;

  const pagesHtml: string[] = [];
  for (let start = 0; start < p.copies; start += labelsPerPage) {
    const count = Math.min(labelsPerPage, p.copies - start);
    const cards = Array.from({ length: count }, () => labelCardHtml).join('');
    pagesHtml.push(`
      <div style="box-sizing:border-box;width:${pageWidthMm}mm;min-height:${
        p.isSheet ? `${pageHeightMm}mm` : 'auto'
      };padding:${p.margins.top}mm ${p.margins.right}mm ${p.margins.bottom}mm ${
        p.margins.left
      }mm;background:#ffffff;page-break-after:${
        start + labelsPerPage < p.copies ? 'always' : 'auto'
      };">
        <div style="display:grid;grid-template-columns:repeat(${p.perRow}, ${
          p.labelWidthMm
        }mm);gap:${p.gapMm}mm;align-content:start;justify-content:start;">
          ${cards}
        </div>
      </div>
    `);
  }

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(p.filename)}</title>
  <style>
    @page {
      size: ${pageWidthMm}mm ${pageHeightMm}mm;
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
      width: ${pageWidthMm}mm;
      background: #ffffff;
      color: #000000;
    }
  </style>
</head>
<body>
  ${pagesHtml.join('')}
</body>
</html>`;

  return { html, pageWidthMm, pageHeightMm };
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
