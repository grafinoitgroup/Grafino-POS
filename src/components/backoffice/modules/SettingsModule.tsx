import React, { useCallback, useEffect, useState } from 'react';
import {
  Barcode,
  CheckCircle2,
  Coins,
  CreditCard,
  Database,
  Download,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Save,
  Trash2,
  Usb,
} from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import type {
  CustomPaymentMethod,
  ReceiptPaperSize,
  StoreSettings,
} from '../../../types/pos';
import { MAJOR_CURRENCIES, formatMoney } from '../../../utils/posEngine';
import {
  DEFAULT_BRIDGE_URL,
  downloadPCPrinterBridgeScript,
  fetchReadyPCPrinters,
  getPairedWebUsbPrinters,
  isWebUsbSupported,
  requestWebUsbPrinter,
  type DetectedPCPrinter,
} from '../../../utils/printerBridge';
import { BarcodeSvg } from '../../print/BarcodeSvg';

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

  // Real detected PC/laptop printers (zero dummy printers)
  const [detectedPrinters, setDetectedPrinters] = useState<DetectedPCPrinter[]>([]);
  const [bridgeConnected, setBridgeConnected] = useState(false);
  const [bridgePlatform, setBridgePlatform] = useState<string | undefined>(undefined);
  const [scanningPrinters, setScanningPrinters] = useState(false);
  const [showBridgeSetup, setShowBridgeSetup] = useState(false);

  useEffect(() => {
    setForm(structuredClone(settings));
  }, [settings]);

  const scanRealPrinters = useCallback(
    async (silent = false) => {
      setScanningPrinters(true);
      try {
        const bridgeUrl = form.printerBridgeUrl?.trim() || DEFAULT_BRIDGE_URL;
        const [bridgeRes, usbPrinters] = await Promise.all([
          fetchReadyPCPrinters(bridgeUrl),
          getPairedWebUsbPrinters(),
        ]);

        setBridgeConnected(bridgeRes.connected);
        setBridgePlatform(bridgeRes.platform);
        const combined = [...bridgeRes.printers, ...usbPrinters];
        setDetectedPrinters(combined);

        if (!silent) {
          if (combined.length > 0) {
            showToast(
              'success',
              `Found ${combined.length} Ready printer${combined.length === 1 ? '' : 's'} on this PC`
            );
          } else if (bridgeRes.connected) {
            showToast(
              'warning',
              'PC Printer Bridge connected, but no Ready/Online printers were found in your OS'
            );
          } else {
            showToast(
              'info',
              'PC Printer Bridge not running. Printers default to Save as PDF until connected.'
            );
          }
        }
      } finally {
        setScanningPrinters(false);
      }
    },
    [form.printerBridgeUrl, showToast]
  );

  useEffect(() => {
    void scanRealPrinters(true);
  }, [scanRealPrinters]);

  const handleConnectUsbPrinter = async () => {
    const dev = await requestWebUsbPrinter();
    if (!dev) return;
    setDetectedPrinters((prev) =>
      prev.some((p) => p.id === dev.id) ? prev : [...prev, dev]
    );
    showToast('success', `Connected USB printer: ${dev.name}`);
  };

  const resolvePrinterName = (printerId: string): string => {
    if (!printerId || printerId === 'pdf') return 'Save as PDF (Default)';
    const found = detectedPrinters.find((p) => p.id === printerId);
    return found ? found.name : printerId.replace(/^(pc:|usb:)/, '');
  };

  const activeReceiptPaperSize: ReceiptPaperSize = form.receiptPaperSize || '80mm';

  const updateAndPersistReceiptSetting = (patch: Partial<StoreSettings>) => {
    const nextForm: StoreSettings = { ...form, ...patch };
    setForm(nextForm);
    void saveSettings(nextForm);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveSettings(form);
      // Keep Barcode Label Printing screen synced with selected barcode printer & bridge URL
      try {
        const existingRaw = window.localStorage.getItem(BARCODE_PRINT_STORAGE_KEY);
        const existing = existingRaw ? (JSON.parse(existingRaw) as Record<string, unknown>) : {};
        window.localStorage.setItem(
          BARCODE_PRINT_STORAGE_KEY,
          JSON.stringify({
            ...existing,
            printerId: form.barcodePrinterId || 'pdf',
            bridgeUrl: form.printerBridgeUrl?.trim() || DEFAULT_BRIDGE_URL,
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
            Configure receipt printers, paper sizes (58 mm, 80 mm, A4), payment tenders, scale prefixes, and Firestore seeding.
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
                      'USD'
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
              <div className="flex items-center gap-1.5">
                {isWebUsbSupported() && (
                  <button
                    type="button"
                    data-testid="settings-btn-connect-usb"
                    onClick={() => void handleConnectUsbPrinter()}
                    className="h-7 px-2.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Usb className="w-3.5 h-3.5" />
                    <span>Connect USB</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="settings-btn-scan-printers"
                  disabled={scanningPrinters}
                  onClick={() => void scanRealPrinters(false)}
                  className="h-7 px-2.5 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 border border-blue-200 text-[11px] font-semibold text-[#1D4ED8] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanningPrinters ? 'animate-spin' : ''}`} />
                  <span>{scanningPrinters ? 'Scanning...' : 'Scan PC Printers'}</span>
                </button>
              </div>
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
                    value={form.receiptPrinterId || 'pdf'}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      updateAndPersistReceiptSetting({
                        receiptPrinterId: nextId,
                        receiptPrinterName: resolvePrinterName(nextId),
                      });
                    }}
                    className="w-full h-9 px-2.5 rounded-lg bg-white border border-slate-300 text-slate-900 font-medium"
                  >
                    <option value="pdf">Save as PDF (Default)</option>
                    {detectedPrinters.map((pr) => (
                      <option key={pr.id} value={pr.id}>
                        {pr.name} · Ready
                      </option>
                    ))}
                    {form.receiptPrinterId &&
                      form.receiptPrinterId !== 'pdf' &&
                      !detectedPrinters.some((p) => p.id === form.receiptPrinterId) && (
                        <option value={form.receiptPrinterId}>
                          {form.receiptPrinterName || form.receiptPrinterId} (Saved)
                        </option>
                      )}
                  </select>
                </div>

                <div>
                  <div className="font-semibold text-slate-800 mb-1">Receipt Paper Size</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {RECEIPT_PAPER_SIZES.map((opt) => {
                      const active = activeReceiptPaperSize === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`settings-receipt-paper-${opt.id}`}
                          aria-pressed={active}
                          onClick={() =>
                            updateAndPersistReceiptSetting({ receiptPaperSize: opt.id })
                          }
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
                  value={form.barcodePrinterId || 'pdf'}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      barcodePrinterId: e.target.value,
                      barcodePrinterName: resolvePrinterName(e.target.value),
                    }))
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-medium"
                >
                  <option value="pdf">Save as PDF (Default)</option>
                  {detectedPrinters.map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {pr.name} · Ready
                    </option>
                  ))}
                  {form.barcodePrinterId &&
                    form.barcodePrinterId !== 'pdf' &&
                    !detectedPrinters.some((p) => p.id === form.barcodePrinterId) && (
                      <option value={form.barcodePrinterId}>
                        {form.barcodePrinterName || form.barcodePrinterId} (Saved)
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
                  value={form.invoicePrinterId || 'pdf'}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      invoicePrinterId: e.target.value,
                      invoicePrinterName: resolvePrinterName(e.target.value),
                    }))
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-medium"
                >
                  <option value="pdf">Save as PDF (Default)</option>
                  {detectedPrinters.map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {pr.name} · Ready
                    </option>
                  ))}
                  {form.invoicePrinterId &&
                    form.invoicePrinterId !== 'pdf' &&
                    !detectedPrinters.some((p) => p.id === form.invoicePrinterId) && (
                      <option value={form.invoicePrinterId}>
                        {form.invoicePrinterName || form.invoicePrinterId} (Saved)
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

              <div className="flex items-center gap-2">
                <label htmlFor="settings-bridge-url" className="text-[11px] text-slate-500">
                  Bridge URL:
                </label>
                <input
                  id="settings-bridge-url"
                  type="text"
                  value={form.printerBridgeUrl || DEFAULT_BRIDGE_URL}
                  onChange={(e) => setForm({ ...form, printerBridgeUrl: e.target.value })}
                  className="w-44 h-7 px-2 rounded-md bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-800"
                />
              </div>
            </div>

            {bridgeConnected ? (
              <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    PC Driver Bridge Connected ({bridgePlatform || 'Local PC'}) ·{' '}
                    {detectedPrinters.filter((p) => p.source === 'pc-bridge').length} Ready printer
                    {detectedPrinters.filter((p) => p.source === 'pc-bridge').length === 1
                      ? ''
                      : 's'}{' '}
                    available
                  </span>
                </div>
                <span className="text-[10px] text-emerald-700">Direct silent printing ready</span>
              </div>
            ) : (
              <div className="px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong className="text-slate-800">No PC Driver Printer Connected:</strong>{' '}
                    Outputs default to direct <strong>Save as PDF</strong>.
                  </span>
                  <button
                    type="button"
                    data-testid="settings-btn-toggle-bridge"
                    onClick={() => setShowBridgeSetup((v) => !v)}
                    className="font-bold text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
                  >
                    {showBridgeSetup ? 'Hide PC Bridge Setup' : 'Connect PC Driver Bridge'}
                  </button>
                </div>

                {showBridgeSetup && (
                  <div className="p-2.5 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-slate-600 flex-1 min-w-[200px]">
                      Download and run our zero-dependency local bridge on your Windows/macOS/Linux
                      PC to auto-detect only <strong>Ready</strong> OS driver printers:
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="settings-btn-download-bridge"
                        onClick={() => {
                          downloadPCPrinterBridgeScript();
                          showToast(
                            'success',
                            'Downloaded pos-printer-bridge.mjs. Run "node pos-printer-bridge.mjs" on your PC then click Scan PC Printers.'
                          );
                        }}
                        className="h-7 px-2.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download pos-printer-bridge.mjs</span>
                      </button>
                      <code className="px-2 py-1 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] text-slate-800">
                        node pos-printer-bridge.mjs
                      </code>
                    </div>
                  </div>
                )}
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
            <div className="flex gap-2">
              <input
                type="text"
                value={newMethodName}
                onChange={(e) => setNewMethodName(e.target.value)}
                placeholder="Add custom tender (e.g. Meal Voucher)"
                className="flex-1 h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
              />
              <button
                type="button"
                onClick={addPaymentMethod}
                className="h-8 px-3 rounded-lg bg-sky-500 text-white font-bold flex items-center gap-1 cursor-pointer"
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
            <div className="grid grid-cols-2 gap-3">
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
                  Loyalty Earn (pts / {form.currencySymbol.trim()}1)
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
                  1 Point Value ({form.currencySymbol.trim()})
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
