import React, { useCallback, useEffect, useState } from 'react';
import {
  Barcode,
  Bluetooth,
  CheckCircle2,
  Coins,
  CreditCard,
  Database,
  Loader2,
  Monitor,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Ruler,
  Save,
  Trash2,
} from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import type {
  CustomPaymentMethod,
  ReceiptMargins,
  ReceiptPaperSize,
  StoreSettings,
} from '../../../types/pos';
import { MAJOR_CURRENCIES, formatMoney } from '../../../utils/posEngine';
import {
  connectBluetoothPrinter,
  getDesktopPrinters,
  getSavedBluetoothPrinter,
  isCapacitorNative,
  isElectronDesktop,
  normalizePrinterDeviceName,
  printBluetoothTestReceipt,
  scanBluetoothPrinters,
  updateSavedBluetoothPaperWidth,
  type BluetoothPrinterDevice,
  type DetectedPCPrinter,
  type SavedBluetoothPrinter,
} from '../../../utils/printerBridge';
import {
  getDefaultReceiptMargins,
  resolveReceiptMargins,
} from '../../../utils/receiptPrinter';
import { BarcodeSvg } from '../../print/BarcodeSvg';
import { GrafinoAIStatusCard } from '../../ai/GrafinoAIStatusCard';

const BARCODE_PRINT_STORAGE_KEY = 'grafino_pos_barcode_print_settings_v2';

const RECEIPT_PAPER_SIZES: Array<{
  id: ReceiptPaperSize;
  label: string;
  subtitle: string;
}> = [
  { id: '58mm', label: '58 mm', subtitle: 'Compact Thermal' },
  { id: '80mm', label: '80 mm', subtitle: 'Standard Thermal' },
  { id: 'a4', label: 'A4', subtitle: '210 × 297 mm' },
];

export const SettingsModule: React.FC = () => {
  const { settings, saveSettings, seedDemoToFirestore, isDemoMode, showToast } = usePOS();

  const [form, setForm] = useState<StoreSettings>(structuredClone(settings));
  const [newMethodName, setNewMethodName] = useState('');
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Native Electron Windows printers (when running inside Grafino POS Desktop .exe)
  const desktopMode = isElectronDesktop();
  const [detectedPrinters, setDetectedPrinters] = useState<DetectedPCPrinter[]>([]);
  const [scanningPrinters, setScanningPrinters] = useState(false);

  // Native Capacitor Android Bluetooth thermal printer state
  const nativeAndroidMode = isCapacitorNative();
  const [btSavedPrinter, setBtSavedPrinter] = useState<SavedBluetoothPrinter | null>(() =>
    getSavedBluetoothPrinter()
  );
  const [btPaperWidth, setBtPaperWidth] = useState<58 | 80>(() => {
    const saved = getSavedBluetoothPrinter();
    if (saved?.paperWidthMm === 58 || saved?.paperWidthMm === 80) return saved.paperWidthMm;
    return settings.receiptPaperSize === '58mm' ? 58 : 80;
  });
  const [btDevices, setBtDevices] = useState<BluetoothPrinterDevice[]>([]);
  const [scanningBt, setScanningBt] = useState(false);
  const [connectingBtAddr, setConnectingBtAddr] = useState<string | null>(null);
  const [testingBtPrint, setTestingBtPrint] = useState(false);

  useEffect(() => {
    setForm(structuredClone(settings));
  }, [settings]);

  const handleBtPaperWidthChange = (width: 58 | 80) => {
    setBtPaperWidth(width);
    updateSavedBluetoothPaperWidth(width);
    setBtSavedPrinter(getSavedBluetoothPrinter());
    const nextSize: ReceiptPaperSize = width === 58 ? '58mm' : '80mm';
    const nextMargins = resolveReceiptMargins(form, nextSize);
    const nextForm: StoreSettings = {
      ...form,
      receiptPaperSize: nextSize,
      receiptMargins: nextMargins,
    };
    setForm(nextForm);
    void saveSettings(nextForm);
  };

  const handleScanBluetoothPrinters = async () => {
    if (!nativeAndroidMode || scanningBt) return;
    setScanningBt(true);
    try {
      const devices = await scanBluetoothPrinters();
      setBtDevices(devices);
      if (devices.length > 0) {
        showToast(
          'success',
          `Found ${devices.length} Bluetooth device${devices.length === 1 ? '' : 's'}`
        );
      } else {
        showToast(
          'info',
          'No Bluetooth printers found. Pair your thermal printer in Android Bluetooth settings and scan again.'
        );
      }
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Failed to scan Bluetooth printers.'
      );
    } finally {
      setScanningBt(false);
    }
  };

  const handleConnectBluetoothPrinter = async (device: BluetoothPrinterDevice) => {
    setConnectingBtAddr(device.address);
    try {
      const res = await connectBluetoothPrinter(device.address, device.name, btPaperWidth);
      if (res.ok && res.device) {
        setBtSavedPrinter(res.device);
        showToast('success', `Connected to ${res.device.name}`);
      } else {
        showToast('error', res.error || `Could not connect to ${device.name}`);
      }
    } finally {
      setConnectingBtAddr(null);
    }
  };

  const handleBluetoothTestPrint = async () => {
    if (!btSavedPrinter || testingBtPrint) return;
    setTestingBtPrint(true);
    try {
      const res = await printBluetoothTestReceipt(form.companyName || 'Grafino POS', btPaperWidth);
      if (res.ok) {
        showToast('success', `Test receipt printed on ${res.printerName} (${btPaperWidth}mm)`);
      } else {
        showToast('error', res.error || 'Bluetooth test print failed.');
      }
    } finally {
      setTestingBtPrint(false);
    }
  };

  const scanRealPrinters = useCallback(
    async (silent = false) => {
      if (!desktopMode) {
        setDetectedPrinters([]);
        if (!silent) {
          showToast(
            'info',
            'Running in web browser mode. Printing uses your browser print dialog automatically.'
          );
        }
        return;
      }

      setScanningPrinters(true);
      try {
        const printers = await getDesktopPrinters();
        setDetectedPrinters(printers);

        if (!silent) {
          if (printers.length > 0) {
            showToast(
              'success',
              `Loaded ${printers.length} installed Windows printer${printers.length === 1 ? '' : 's'}`
            );
          } else {
            showToast('info', 'No Windows printers were returned by the system.');
          }
        }
      } finally {
        setScanningPrinters(false);
      }
    },
    [desktopMode, showToast]
  );

  useEffect(() => {
    void scanRealPrinters(true);
  }, [scanRealPrinters]);

  const resolvePrinterName = (printerId: string): string => {
    if (!printerId || printerId === 'default') {
      return desktopMode ? 'Default Windows Printer' : 'Browser Print';
    }
    if (printerId === 'pdf') return 'Save as PDF';
    const found = detectedPrinters.find((p) => p.id === printerId);
    return found ? found.name : normalizePrinterDeviceName(printerId);
  };

  const activeReceiptPaperSize: ReceiptPaperSize = form.receiptPaperSize || '80mm';
  const activeReceiptMargins: ReceiptMargins = resolveReceiptMargins(
    form,
    activeReceiptPaperSize
  );
  const activePaperWidthMm =
    activeReceiptPaperSize === 'a4' ? 210 : activeReceiptPaperSize === '58mm' ? 58 : 80;
  const activePrintableWidthMm =
    Math.round((activePaperWidthMm - activeReceiptMargins.left - activeReceiptMargins.right) * 10) /
    10;

  const updateAndPersistReceiptSetting = (patch: Partial<StoreSettings>) => {
    const nextForm: StoreSettings = { ...form, ...patch };
    setForm(nextForm);
    void saveSettings(nextForm);
  };

  const handleReceiptPaperSizeChange = (nextSize: ReceiptPaperSize) => {
    const prevDefaults = getDefaultReceiptMargins(activeReceiptPaperSize);
    const current = activeReceiptMargins;
    const isUsingPrevDefaults =
      !form.receiptMargins ||
      (current.top === prevDefaults.top &&
        current.right === prevDefaults.right &&
        current.bottom === prevDefaults.bottom &&
        current.left === prevDefaults.left);

    const nextMargins = isUsingPrevDefaults
      ? getDefaultReceiptMargins(nextSize)
      : resolveReceiptMargins({ receiptMargins: current }, nextSize);

    updateAndPersistReceiptSetting({
      receiptPaperSize: nextSize,
      receiptMargins: nextMargins,
    });
  };

  const handleReceiptMarginChange = (side: keyof ReceiptMargins, rawValue: string) => {
    const parsed = Number.parseFloat(rawValue);
    const clamped = Number.isFinite(parsed)
      ? Math.round(Math.min(50, Math.max(0, parsed)) * 10) / 10
      : 0;
    const candidate: ReceiptMargins = {
      ...activeReceiptMargins,
      [side]: clamped,
    };
    const resolved = resolveReceiptMargins(
      { receiptMargins: candidate },
      activeReceiptPaperSize
    );
    setForm((prev) => ({
      ...prev,
      receiptMargins: resolved,
    }));
  };

  const handleResetReceiptMargins = () => {
    setForm((prev) => ({
      ...prev,
      receiptMargins: getDefaultReceiptMargins(activeReceiptPaperSize),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveSettings(form);
      // Keep Barcode Label Printing screen synced with selected barcode printer
      try {
        const existingRaw = window.localStorage.getItem(BARCODE_PRINT_STORAGE_KEY);
        const existing = existingRaw ? (JSON.parse(existingRaw) as Record<string, unknown>) : {};
        window.localStorage.setItem(
          BARCODE_PRINT_STORAGE_KEY,
          JSON.stringify({
            ...existing,
            printerId: form.barcodePrinterId || 'default',
          })
        );
      } catch {
        // ignore storage errors
      }
    } finally {
      setSaving(false);
    }
  };

  const addPaymentMethod = () => {
    if (!newMethodName.trim()) return;
    const code = newMethodName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_');
    const next: CustomPaymentMethod = {
      id: `pm-${Date.now().toString(36)}`,
      code,
      name: newMethodName.trim(),
      enabled: true,
      isBuiltIn: false,
    };
    setForm((prev) => ({
      ...prev,
      customPaymentMethods: [...prev.customPaymentMethods, next],
    }));
    setNewMethodName('');
  };

  const handleSeedFirestore = async () => {
    setSeeding(true);
    try {
      await seedDemoToFirestore();
    } finally {
      setSeeding(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            POS Settings, Receipt Designer &amp; Printers
          </h2>
          <p className="text-xs text-slate-500">
            Configure receipt printers, paper sizes (58 mm, 80 mm, A4), page margins, payment tenders, scale prefixes, and Firestore seeding.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="h-9 px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save All Settings'}
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left Column: 80mm Receipt Designer + Printer Selection Section */}
        <div className="xl:col-span-7 space-y-4">
          {/* Receipt Designer + Live Preview */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Receipt className="w-4 h-4 text-[#2563EB]" />
                <span>Receipt Header, Footer &amp; Live Preview</span>
              </div>
              <span className="text-[11px] font-mono font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
                {activeReceiptPaperSize === '58mm'
                  ? '58 mm Thermal'
                  : activeReceiptPaperSize === 'a4'
                    ? 'A4 Invoice (210 × 297 mm)'
                    : '80 mm Thermal'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-3">
                <div>
                  <label className="block text-slate-700 mb-1">Receipt Header Text</label>
                  <textarea
                    rows={2}
                    value={form.receiptHeader}
                    onChange={(e) => setForm({ ...form, receiptHeader: e.target.value })}
                    className="w-full p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 mb-1">Receipt Footer Text</label>
                  <textarea
                    rows={3}
                    value={form.receiptFooter}
                    onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
                    className="w-full p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                  />
                </div>
                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.showLogoOnReceipt !== false}
                      onChange={(e) => setForm({ ...form, showLogoOnReceipt: e.target.checked })}
                    />
                    Print store logo on receipts &amp; invoices
                  </label>
                  <label className="flex items-center gap-2 text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.showMrpSavings}
                      onChange={(e) => setForm({ ...form, showMrpSavings: e.target.checked })}
                    />
                    Print MRP &amp; Total Customer Savings banner
                  </label>
                  <label className="flex items-center gap-2 text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.showReceiptBarcode}
                      onChange={(e) => setForm({ ...form, showReceiptBarcode: e.target.checked })}
                    />
                    Print scannable Document Barcode at bottom
                  </label>
                </div>
                <div className="pt-1">
                  <label className="flex items-center gap-1.5 text-slate-700 font-medium mb-1">
                    <Coins className="w-3.5 h-3.5 text-[#2563EB]" />
                    <span>Active Store Currency</span>
                  </label>
                  <select
                    value={
                      form.currencyCode ||
                      MAJOR_CURRENCIES.find((c) => c.symbol === form.currencySymbol)?.code ||
                      'PKR'
                    }
                    onChange={(e) => {
                      const selected = MAJOR_CURRENCIES.find((c) => c.code === e.target.value);
                      if (!selected) return;
                      setForm({
                        ...form,
                        currencyCode: selected.code,
                        currencySymbol: selected.symbol,
                      });
                    }}
                    className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-medium"
                  >
                    {MAJOR_CURRENCIES.map((cur) => (
                      <option key={cur.code} value={cur.code}>
                        {cur.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Dynamic Live Preview matching selected Receipt Paper Size (58mm / 80mm / A4) */}
              <div className="bg-slate-50 rounded-lg p-3 border border-slate-200 flex items-start justify-center">
                {activeReceiptPaperSize === 'a4' ? (
                  <div
                    data-testid="settings-preview-a4"
                    className="w-full bg-white text-slate-900 rounded-md p-3 font-sans text-[9.5px] leading-snug shadow-sm border border-slate-300 space-y-2"
                  >
                    <div className="flex items-start justify-between border-b border-slate-800 pb-2">
                      <div>
                        {form.showLogoOnReceipt !== false && form.logoDataUrl && (
                          <img
                            src={form.logoDataUrl}
                            alt={`${form.companyName} logo`}
                            className="max-h-7 max-w-[90px] object-contain mb-1"
                          />
                        )}
                        <div className="font-bold text-[11px]">{form.companyName}</div>
                        <div className="text-[8.5px] text-slate-600">{form.address}</div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-[10px]">TAX INVOICE</div>
                        <div className="font-mono text-[9px] text-emerald-700 font-bold">
                          #200-00001
                        </div>
                        <div className="text-[8.5px] text-slate-500">Counter 1</div>
                      </div>
                    </div>
                    <table className="w-full text-[9px] border-collapse">
                      <thead>
                        <tr className="bg-slate-900 text-white">
                          <th className="py-1 px-1.5 text-left">Item</th>
                          <th className="py-1 px-1.5 text-right">Qty</th>
                          <th className="py-1 px-1.5 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 font-mono">
                        <tr>
                          <td className="py-1 px-1.5 font-sans">Organic Whole Milk</td>
                          <td className="py-1 px-1.5 text-right">1</td>
                          <td className="py-1 px-1.5 text-right">
                            {formatMoney(3.49, form.currencySymbol)}
                          </td>
                        </tr>
                        <tr>
                          <td className="py-1 px-1.5 font-sans">Honeycrisp Apples</td>
                          <td className="py-1 px-1.5 text-right">1.25kg</td>
                          <td className="py-1 px-1.5 text-right">
                            {formatMoney(4.99, form.currencySymbol)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                    <div className="flex justify-between font-bold text-[10.5px] border-t border-slate-800 pt-1.5">
                      <span>GRAND TOTAL</span>
                      <span className="font-mono">{formatMoney(8.48, form.currencySymbol)}</span>
                    </div>
                    {form.showReceiptBarcode && (
                      <div className="pt-1 flex justify-center">
                        <BarcodeSvg value="200-00001" height={20} />
                      </div>
                    )}
                    <div className="pt-1 border-t border-slate-200 text-center text-[8.5px] text-slate-500">
                      {form.receiptFooter}
                    </div>
                  </div>
                ) : (
                  <div
                    data-testid={
                      activeReceiptPaperSize === '58mm'
                        ? 'settings-preview-58mm'
                        : 'settings-preview-80mm'
                    }
                    className={`w-full ${
                      activeReceiptPaperSize === '58mm'
                        ? 'max-w-[205px] p-2.5 text-[9px]'
                        : 'max-w-[270px] p-3 text-[10px]'
                    } bg-white text-slate-900 rounded-md font-mono leading-tight shadow-sm border border-slate-300 transition-all`}
                  >
                    <div className="text-center border-b border-dashed border-slate-400 pb-2 mb-2">
                      {form.showLogoOnReceipt !== false && form.logoDataUrl && (
                        <img
                          src={form.logoDataUrl}
                          alt={`${form.companyName} logo`}
                          className={`${
                            activeReceiptPaperSize === '58mm'
                              ? 'max-h-9 max-w-[110px]'
                              : 'max-h-12 max-w-[150px]'
                          } object-contain mx-auto mb-1`}
                        />
                      )}
                      <div className="font-bold text-xs">{form.companyName}</div>
                      <div>{form.address}</div>
                      <div className="italic mt-1">{form.receiptHeader}</div>
                    </div>
                    <div className="flex justify-between">
                      <span>Doc: 200-00001</span>
                      <span>Counter 1</span>
                    </div>
                    <div className="border-y border-dashed border-slate-400 my-2 py-1.5 space-y-1">
                      <div className="flex justify-between gap-1">
                        <span className="truncate">1x Organic Whole Milk</span>
                        <span className="shrink-0">{formatMoney(3.49, form.currencySymbol)}</span>
                      </div>
                      <div className="flex justify-between gap-1">
                        <span className="truncate">1.25kg Honeycrisp Apples</span>
                        <span className="shrink-0">{formatMoney(4.99, form.currencySymbol)}</span>
                      </div>
                    </div>
                    <div className="flex justify-between font-bold text-xs">
                      <span>TOTAL</span>
                      <span>{formatMoney(8.48, form.currencySymbol)}</span>
                    </div>
                    {form.showMrpSavings && (
                      <div className="mt-1.5 py-0.5 text-center border border-dashed border-slate-400 font-bold">
                        YOU SAVED {formatMoney(1.1, form.currencySymbol)} ON MRP!
                      </div>
                    )}
                    {form.showReceiptBarcode && (
                      <div className="mt-2 flex flex-col items-center">
                        <BarcodeSvg
                          value="200-00001"
                          height={activeReceiptPaperSize === '58mm' ? 20 : 24}
                        />
                      </div>
                    )}
                    <div className="mt-2 pt-1.5 border-t border-dashed border-slate-400 text-center text-[9px]">
                      {form.receiptFooter}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Margins (mm) Section */}
          <div
            data-testid="settings-margins-section"
            className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Ruler className="w-4 h-4 text-[#2563EB]" />
                <span>Margins (mm)</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-mono font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded tabular-nums">
                  {activePaperWidthMm} mm · Printable {activePrintableWidthMm} mm
                </span>
                <button
                  type="button"
                  data-testid="settings-btn-reset-margins"
                  onClick={handleResetReceiptMargins}
                  className="h-7 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              {/* Compact Cross Diagram matching Barcode Printing Studio */}
              <div className="md:col-span-6 bg-slate-50 border border-slate-200 rounded-lg py-3 px-2">
                <div className="grid grid-cols-3 items-center justify-items-center gap-x-1.5 gap-y-1.5 max-w-[230px] mx-auto">
                  {/* Top */}
                  <div />
                  <div className="flex flex-col items-center">
                    <label
                      htmlFor="receipt-margin-top"
                      className="text-[10px] font-semibold text-slate-600 mb-0.5"
                    >
                      Top
                    </label>
                    <input
                      id="receipt-margin-top"
                      data-testid="settings-input-margin-top"
                      type="number"
                      min="0"
                      max="50"
                      step="0.5"
                      value={activeReceiptMargins.top}
                      onChange={(e) => handleReceiptMarginChange('top', e.target.value)}
                      className="w-16 h-8 px-1.5 rounded-md bg-white border border-slate-300 text-center font-mono font-semibold text-slate-900 text-xs tabular-nums"
                    />
                  </div>
                  <div />

                  {/* Left | Center Page Icon | Right */}
                  <div className="flex flex-col items-center">
                    <label
                      htmlFor="receipt-margin-left"
                      className="text-[10px] font-semibold text-slate-600 mb-0.5"
                    >
                      Left
                    </label>
                    <input
                      id="receipt-margin-left"
                      data-testid="settings-input-margin-left"
                      type="number"
                      min="0"
                      max="50"
                      step="0.5"
                      value={activeReceiptMargins.left}
                      onChange={(e) => handleReceiptMarginChange('left', e.target.value)}
                      className="w-16 h-8 px-1.5 rounded-md bg-white border border-slate-300 text-center font-mono font-semibold text-slate-900 text-xs tabular-nums"
                    />
                  </div>

                  <div className="flex items-center justify-center pt-3">
                    <svg
                      width="32"
                      height="40"
                      viewBox="0 0 34 44"
                      fill="none"
                      aria-hidden="true"
                      className="text-slate-500"
                    >
                      <rect
                        x="2"
                        y="2"
                        width="30"
                        height="40"
                        rx="1.5"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        fill="#ffffff"
                      />
                      <line x1="2" y1="8" x2="32" y2="8" stroke="currentColor" strokeWidth="1" />
                      <line x1="2" y1="36" x2="32" y2="36" stroke="currentColor" strokeWidth="1" />
                      <line x1="8" y1="2" x2="8" y2="42" stroke="currentColor" strokeWidth="1" />
                      <line x1="26" y1="2" x2="26" y2="42" stroke="currentColor" strokeWidth="1" />
                    </svg>
                  </div>

                  <div className="flex flex-col items-center">
                    <label
                      htmlFor="receipt-margin-right"
                      className="text-[10px] font-semibold text-slate-600 mb-0.5"
                    >
                      Right
                    </label>
                    <input
                      id="receipt-margin-right"
                      data-testid="settings-input-margin-right"
                      type="number"
                      min="0"
                      max="50"
                      step="0.5"
                      value={activeReceiptMargins.right}
                      onChange={(e) => handleReceiptMarginChange('right', e.target.value)}
                      className="w-16 h-8 px-1.5 rounded-md bg-white border border-slate-300 text-center font-mono font-semibold text-slate-900 text-xs tabular-nums"
                    />
                  </div>

                  {/* Bottom */}
                  <div />
                  <div className="flex flex-col items-center">
                    <input
                      id="receipt-margin-bottom"
                      data-testid="settings-input-margin-bottom"
                      type="number"
                      min="0"
                      max="50"
                      step="0.5"
                      value={activeReceiptMargins.bottom}
                      onChange={(e) => handleReceiptMarginChange('bottom', e.target.value)}
                      className="w-16 h-8 px-1.5 rounded-md bg-white border border-slate-300 text-center font-mono font-semibold text-slate-900 text-xs tabular-nums"
                    />
                    <label
                      htmlFor="receipt-margin-bottom"
                      className="text-[10px] font-semibold text-slate-600 mt-0.5"
                    >
                      Bottom
                    </label>
                  </div>
                  <div />
                </div>
              </div>

              {/* Margin Summary & Guidance */}
              <div className="md:col-span-6 space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                      Paper Width
                    </div>
                    <div className="font-mono font-bold text-slate-900 text-sm tabular-nums mt-0.5">
                      {activePaperWidthMm} mm
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                      Printable Width
                    </div>
                    <div className="font-mono font-bold text-[#2563EB] text-sm tabular-nums mt-0.5">
                      {activePrintableWidthMm} mm
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                      Left + Right
                    </div>
                    <div className="font-mono font-semibold text-slate-800 text-xs tabular-nums mt-0.5">
                      {activeReceiptMargins.left} + {activeReceiptMargins.right} mm
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                      Top + Bottom
                    </div>
                    <div className="font-mono font-semibold text-slate-800 text-xs tabular-nums mt-0.5">
                      {activeReceiptMargins.top} + {activeReceiptMargins.bottom} mm
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Applies to thermal receipts (58 mm / 80 mm), A4 invoices, silent desktop printing,
                  and PDF exports. Increase Left/Right to prevent edge clipping or Bottom for extra
                  thermal paper feed before auto-cut.
                </p>
              </div>
            </div>
          </div>

          {/* Android Bluetooth Thermal Printer Section (Capacitor APK only) */}
          {nativeAndroidMode && (
            <div
              data-testid="settings-bluetooth-printer-section"
              className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Bluetooth className="w-4 h-4 text-[#2563EB]" />
                  <span>Bluetooth Thermal Printer</span>
                </div>
                {btSavedPrinter ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="max-w-[180px] truncate">{btSavedPrinter.name}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-600">
                    Not connected
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                <div>
                  <div className="font-semibold text-slate-800 mb-1">Thermal Paper Width</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([58, 80] as const).map((width) => {
                      const active = btPaperWidth === width;
                      return (
                        <button
                          key={width}
                          type="button"
                          onClick={() => handleBtPaperWidthChange(width)}
                          aria-pressed={active}
                          className={`h-9 px-3 rounded-lg border text-center transition-colors cursor-pointer flex flex-col items-center justify-center leading-tight ${
                            active
                              ? 'bg-[#2563EB] border-[#2563EB] text-white shadow-xs'
                              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <span className="font-mono text-[11px] font-bold">{width}mm</span>
                          <span className={`text-[9px] ${active ? 'text-blue-100' : 'text-slate-500'}`}>
                            {width === 58 ? '32 chars/line' : '48 chars/line'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 md:justify-end pt-1 md:pt-4">
                  <button
                    type="button"
                    disabled={scanningBt}
                    onClick={() => void handleScanBluetoothPrinters()}
                    className="h-9 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {scanningBt ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Bluetooth className="w-3.5 h-3.5" />
                    )}
                    <span>{scanningBt ? 'Scanning...' : 'Scan Bluetooth Printers'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!btSavedPrinter || testingBtPrint}
                    onClick={() => void handleBluetoothTestPrint()}
                    className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {testingBtPrint ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Printer className="w-3.5 h-3.5" />
                    )}
                    <span>{testingBtPrint ? 'Printing...' : 'Test Print'}</span>
                  </button>
                </div>
              </div>

              {btSavedPrinter && (
                <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold">Saved Printer:</span>{' '}
                    <span className="font-bold">{btSavedPrinter.name}</span>{' '}
                    <span className="font-mono text-emerald-700">({btSavedPrinter.address})</span>
                  </div>
                  <span className="text-[10px] font-semibold shrink-0">Auto-reconnect enabled</span>
                </div>
              )}

              {btDevices.length > 0 && (
                <div className="rounded-lg border border-slate-200 divide-y divide-slate-200 overflow-hidden">
                  {btDevices.map((dev) => {
                    const isCurrent = btSavedPrinter?.address === dev.address;
                    const isConnecting = connectingBtAddr === dev.address;
                    return (
                      <div
                        key={dev.address}
                        className="px-3 py-2.5 bg-slate-50/70 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-3"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{dev.name}</div>
                          <div className="text-[10px] font-mono text-slate-500">{dev.address}</div>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(connectingBtAddr)}
                          onClick={() => void handleConnectBluetoothPrinter(dev)}
                          className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60 ${
                            isCurrent
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                              : 'bg-[#EFF6FF] hover:bg-blue-100 text-[#1D4ED8] border border-blue-200'
                          }`}
                        >
                          {isConnecting && <Loader2 className="w-3 h-3 animate-spin" />}
                          <span>{isConnecting ? 'Connecting...' : isCurrent ? 'Connected' : 'Connect'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Printer Selection Section */}
          <div
            data-testid="settings-printer-selection-section"
            className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Printer className="w-4 h-4 text-[#2563EB]" />
                <span>Printer Selection</span>
              </div>
              {desktopMode && (
                <button
                  type="button"
                  data-testid="settings-btn-scan-printers"
                  disabled={scanningPrinters}
                  onClick={() => void scanRealPrinters(false)}
                  className="h-7 px-2.5 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 border border-blue-200 text-[11px] font-semibold text-[#1D4ED8] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanningPrinters ? 'animate-spin' : ''}`} />
                  <span>{scanningPrinters ? 'Refreshing...' : 'Refresh Windows Printers'}</span>
                </button>
              )}
            </div>

            {/* Receipt Printer & Paper Size (Primary Direct Print Configuration) */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="settings-receipt-printer"
                    className="block font-semibold text-slate-800 mb-1"
                  >
                    Receipt Printer
                  </label>
                  <select
                    id="settings-receipt-printer"
                    data-testid="settings-select-receipt-printer"
                    value={form.receiptPrinterId || 'default'}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      updateAndPersistReceiptSetting({
                        receiptPrinterId: nextId,
                        receiptPrinterName: resolvePrinterName(nextId),
                      });
                    }}
                    className="w-full h-9 px-2.5 rounded-lg bg-white border border-slate-300 text-slate-900 font-medium"
                  >
                    <option value="default">
                      {desktopMode ? 'Default Windows Printer' : 'Browser Print Dialog (Default)'}
                    </option>
                    {detectedPrinters.map((pr) => (
                      <option key={pr.id} value={pr.id}>
                        {pr.name}
                        {pr.isDefault ? ' (Default)' : ''}
                      </option>
                    ))}
                    <option value="pdf">Save as PDF</option>
                    {form.receiptPrinterId &&
                      form.receiptPrinterId !== 'default' &&
                      form.receiptPrinterId !== 'pdf' &&
                      !detectedPrinters.some((p) => p.id === form.receiptPrinterId) && (
                        <option value={form.receiptPrinterId}>
                          {form.receiptPrinterName ||
                            normalizePrinterDeviceName(form.receiptPrinterId)}{' '}
                          (Saved)
                        </option>
                      )}
                  </select>
                </div>

                <div>
                  <div className="font-semibold text-slate-800 mb-1">Receipt Paper Size</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    {RECEIPT_PAPER_SIZES.map((opt) => {
                      const active = activeReceiptPaperSize === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`settings-receipt-paper-${opt.id}`}
                          aria-pressed={active}
                          onClick={() => handleReceiptPaperSizeChange(opt.id)}
                          className={`h-9 px-2 rounded-lg border text-center transition-colors cursor-pointer flex flex-col items-center justify-center leading-tight ${
                            active
                              ? 'bg-[#2563EB] border-[#2563EB] text-white shadow-xs'
                              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <span className="font-mono text-[11px] font-bold">{opt.label}</span>
                          <span
                            className={`text-[9px] ${
                              active ? 'text-blue-100' : 'text-slate-500'
                            }`}
                          >
                            {opt.subtitle}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Other Printer Roles */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="settings-barcode-printer"
                  className="block font-medium text-slate-700 mb-1"
                >
                  Barcode Label Printer
                </label>
                <select
                  id="settings-barcode-printer"
                  data-testid="settings-select-barcode-printer"
                  value={form.barcodePrinterId || 'default'}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      barcodePrinterId: e.target.value,
                      barcodePrinterName: resolvePrinterName(e.target.value),
                    }))
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-medium"
                >
                  <option value="default">
                    {desktopMode ? 'Default Windows Printer' : 'Browser Print Dialog (Default)'}
                  </option>
                  {detectedPrinters.map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {pr.name}
                      {pr.isDefault ? ' (Default)' : ''}
                    </option>
                  ))}
                  <option value="pdf">Save as PDF</option>
                  {form.barcodePrinterId &&
                    form.barcodePrinterId !== 'default' &&
                    form.barcodePrinterId !== 'pdf' &&
                    !detectedPrinters.some((p) => p.id === form.barcodePrinterId) && (
                      <option value={form.barcodePrinterId}>
                        {form.barcodePrinterName ||
                          normalizePrinterDeviceName(form.barcodePrinterId)}{' '}
                        (Saved)
                      </option>
                    )}
                </select>
              </div>

              <div>
                <label
                  htmlFor="settings-invoice-printer"
                  className="block font-medium text-slate-700 mb-1"
                >
                  A4 Invoice &amp; Report Printer
                </label>
                <select
                  id="settings-invoice-printer"
                  data-testid="settings-select-invoice-printer"
                  value={form.invoicePrinterId || 'default'}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      invoicePrinterId: e.target.value,
                      invoicePrinterName: resolvePrinterName(e.target.value),
                    }))
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-medium"
                >
                  <option value="default">
                    {desktopMode ? 'Default Windows Printer' : 'Browser Print Dialog (Default)'}
                  </option>
                  {detectedPrinters.map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {pr.name}
                      {pr.isDefault ? ' (Default)' : ''}
                    </option>
                  ))}
                  <option value="pdf">Save as PDF</option>
                  {form.invoicePrinterId &&
                    form.invoicePrinterId !== 'default' &&
                    form.invoicePrinterId !== 'pdf' &&
                    !detectedPrinters.some((p) => p.id === form.invoicePrinterId) && (
                      <option value={form.invoicePrinterId}>
                        {form.invoicePrinterName ||
                          normalizePrinterDeviceName(form.invoicePrinterId)}{' '}
                        (Saved)
                      </option>
                    )}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex items-center gap-2 text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.autoPrintReceipt)}
                  onChange={(e) => setForm({ ...form, autoPrintReceipt: e.target.checked })}
                  className="accent-[#2563EB]"
                />
                <span>Auto-print receipt directly after checkout</span>
              </label>
            </div>

            {desktopMode ? (
              <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Windows Desktop Direct Print Ready · {detectedPrinters.length} installed printer
                    {detectedPrinters.length === 1 ? '' : 's'} detected
                  </span>
                </div>
                <span className="text-[10px] text-emerald-700">Zero-popup silent print</span>
              </div>
            ) : (
              <div className="px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2">
                <Monitor className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-800">Web Browser Mode:</strong> Receipts and barcode
                  labels print cleanly via your browser print dialog. Use the{' '}
                  <strong className="text-slate-800">Grafino POS Windows Desktop App (.exe)</strong>{' '}
                  to assign thermal/A4 Windows printers and print silently with zero popups.
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Payment Methods + Scale Barcode Config + Firestore Seed */}
        <div className="xl:col-span-5 space-y-4 text-xs">
          {/* Custom Payment Methods */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 border-b border-slate-200 pb-2">
              <CreditCard className="w-4 h-4 text-sky-700" />
              Payment Methods
            </div>
            <div className="space-y-1.5">
              {form.customPaymentMethods.map((pm) => (
                <div
                  key={pm.id}
                  className="px-3 py-2 rounded-lg bg-slate-50 flex items-center justify-between"
                >
                  <label className="flex items-center gap-2 text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pm.enabled}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          customPaymentMethods: prev.customPaymentMethods.map((m) =>
                            m.id === pm.id ? { ...m, enabled: e.target.checked } : m
                          ),
                        }))
                      }
                    />
                    <span className="font-semibold">{pm.name}</span>
                    <span className="text-[10px] font-mono text-slate-500">({pm.code})</span>
                  </label>
                  {!pm.isBuiltIn && (
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          customPaymentMethods: prev.customPaymentMethods.filter(
                            (m) => m.id !== pm.id
                          ),
                        }))
                      }
                      className="text-red-700 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <input
                type="text"
                value={newMethodName}
                onChange={(e) => setNewMethodName(e.target.value)}
                placeholder="Add custom tender (e.g. Meal Voucher)"
                className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
              />
              <button
                type="button"
                onClick={addPaymentMethod}
                className="h-8 px-3 rounded-lg bg-sky-500 text-white font-bold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
          </div>

          {/* EAN-13 Scale Barcode Prefixes & Loyalty */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 border-b border-slate-200 pb-2">
              <Barcode className="w-4 h-4 text-amber-700" />
              EAN-13 Scale Prefixes & Loyalty Rates
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">Weight Prefix (grams)</label>
                <input
                  type="text"
                  maxLength={2}
                  value={form.weightBarcodePrefixWeight}
                  onChange={(e) =>
                    setForm({ ...form, weightBarcodePrefixWeight: e.target.value.replace(/\D/g, '') })
                  }
                  className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Price Prefix (cents)</label>
                <input
                  type="text"
                  maxLength={2}
                  value={form.weightBarcodePrefixPrice}
                  onChange={(e) =>
                    setForm({ ...form, weightBarcodePrefixPrice: e.target.value.replace(/\D/g, '') })
                  }
                  className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">
                  Loyalty Earn (pts / {form.currencySymbol.trim() || 'Rs.'} 1)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={form.loyaltyEarnRate}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      loyaltyEarnRate: Math.max(0, Number.parseFloat(e.target.value) || 0),
                    })
                  }
                  className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">
                  1 Point Value ({form.currencySymbol.trim() || 'Rs.'})
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={form.loyaltyPointValue}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      loyaltyPointValue: Math.max(0.01, Number.parseFloat(e.target.value) || 0.05),
                    })
                  }
                  className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Grafino AI 2.0 Status Card (Supervisor / Admin PIN Protected) */}
          <GrafinoAIStatusCard />

          {/* One-Click Seed Demo Supermarket Data to Firestore */}
          <div className="bg-white border border-[#2563EB]/40 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Database className="w-4 h-4 text-[#2563EB]" />
              Firestore Cloud Setup & Seeder
            </div>
            <p className="text-[11px] text-slate-500">
              {isDemoMode
                ? 'Currently running in Offline-First Demo mode. Clicking below refreshes all 30 supermarket items, FEFO batches, entities, promotions, and sample documents.' : 'Connected to Cloud Firestore. Clicking below batch-writes all 30 demo supermarket items, batches, categories, entities, staff PINs, and sample documents.'}
            </p>
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedFirestore}
              className="w-full h-9 rounded-lg bg-[#EFF6FF] hover:bg-[#1D4ED8]/30 border border-[#2563EB]/40 text-[#2563EB] font-bold cursor-pointer disabled:opacity-50"
            >
              {seeding
                ? 'Seeding Supermarket Data...' : 'Seed Demo Supermarket Data to Firestore'}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
};
