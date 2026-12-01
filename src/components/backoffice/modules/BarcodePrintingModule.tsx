import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Columns3,
  Download,
  FileDown,
  Info,
  Printer,
  RefreshCw,
  RotateCcw,
  Ruler,
  Search,
  Tag,
  Type,
  Usb,
  ZoomIn,
} from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import { formatMoney, isValidEan13 } from '../../../utils/posEngine';
import {
  buildBarcodeLabelsPdf,
  DEFAULT_BRIDGE_URL,
  downloadPCPrinterBridgeScript,
  fetchReadyPCPrinters,
  getPairedWebUsbPrinters,
  isWebUsbSupported,
  requestWebUsbPrinter,
  sendDirectWebUsbBarcodeJob,
  sendPdfJobToPCBridge,
  type DetectedPCPrinter,
} from '../../../utils/printerBridge';
import { BarcodeSvg, resolveBarcodeFormat } from '../../print/BarcodeSvg';

export type PaperWidthId = '58mm' | '80mm' | '108mm' | 'a4';

interface BarcodePrintingModuleProps {
  initialProductId?: string | null;
  cameFromProducts?: boolean;
  onBackToProducts?: () => void;
}

interface MarginSettings {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface PaperDefinition {
  id: PaperWidthId;
  label: string;
  subtitle: string;
  widthMm: number;
  heightMm: number | null;
  isSheet: boolean;
  defaultLabelWidthMm: number;
  defaultLabelHeightMm: number;
  defaultPerRow: number;
  defaultGapMm: number;
  defaultMargins: MarginSettings;
  suggestedSizes: Array<{ label: string; widthMm: number; heightMm: number }>;
}

interface SavedBarcodePrintSettings {
  paperId: PaperWidthId;
  labelWidthMm: number;
  labelHeightMm: number;
  perRow: number;
  gapMm: number;
  margins: MarginSettings;
  printerId: string;
  bridgeUrl: string;
  copies: number;
  showStoreName: boolean;
  showPrice: boolean;
  showBatchExpiry: boolean;
  martNameSize: number;
  productNameSize: number;
  priceFontSize: number;
}

const STORAGE_KEY = 'grafino_pos_barcode_print_settings_v2';

const PAPER_DEFINITIONS: PaperDefinition[] = [
  {
    id: '58mm',
    label: '58 mm',
    subtitle: 'Thermal Roll',
    widthMm: 58,
    heightMm: null,
    isSheet: false,
    defaultLabelWidthMm: 50,
    defaultLabelHeightMm: 25,
    defaultPerRow: 1,
    defaultGapMm: 2,
    defaultMargins: { top: 2, right: 2, bottom: 2, left: 2 },
    suggestedSizes: [
      { label: '50×25', widthMm: 50, heightMm: 25 },
      { label: '50×30', widthMm: 50, heightMm: 30 },
      { label: '40×30', widthMm: 40, heightMm: 30 },
      { label: '54×35', widthMm: 54, heightMm: 35 },
    ],
  },
  {
    id: '80mm',
    label: '80 mm',
    subtitle: 'Thermal Roll',
    widthMm: 80,
    heightMm: null,
    isSheet: false,
    defaultLabelWidthMm: 70,
    defaultLabelHeightMm: 30,
    defaultPerRow: 1,
    defaultGapMm: 2,
    defaultMargins: { top: 2, right: 3, bottom: 2, left: 3 },
    suggestedSizes: [
      { label: '70×30', widthMm: 70, heightMm: 30 },
      { label: '35×25', widthMm: 35, heightMm: 25 },
      { label: '50×25', widthMm: 50, heightMm: 25 },
      { label: '72×40', widthMm: 72, heightMm: 40 },
    ],
  },
  {
    id: '108mm',
    label: '108 mm',
    subtitle: 'Wide Roll',
    widthMm: 108,
    heightMm: null,
    isSheet: false,
    defaultLabelWidthMm: 50,
    defaultLabelHeightMm: 25,
    defaultPerRow: 2,
    defaultGapMm: 2,
    defaultMargins: { top: 2, right: 2, bottom: 2, left: 2 },
    suggestedSizes: [
      { label: '50×25', widthMm: 50, heightMm: 25 },
      { label: '32×22', widthMm: 32, heightMm: 22 },
      { label: '50×30', widthMm: 50, heightMm: 30 },
      { label: '100×50', widthMm: 100, heightMm: 50 },
    ],
  },
  {
    id: 'a4',
    label: 'A4 Sheet',
    subtitle: '210×297 mm',
    widthMm: 210,
    heightMm: 297,
    isSheet: true,
    defaultLabelWidthMm: 64,
    defaultLabelHeightMm: 34,
    defaultPerRow: 3,
    defaultGapMm: 3,
    defaultMargins: { top: 8, right: 6, bottom: 8, left: 6 },
    suggestedSizes: [
      { label: '64×34', widthMm: 64, heightMm: 34 },
      { label: '48×25', widthMm: 48, heightMm: 25 },
      { label: '38×21', widthMm: 38, heightMm: 21 },
      { label: '96×42', widthMm: 96, heightMm: 42 },
    ],
  },
];

const DEFAULT_SETTINGS: SavedBarcodePrintSettings = {
  paperId: '58mm',
  labelWidthMm: 50,
  labelHeightMm: 25,
  perRow: 1,
  gapMm: 2,
  margins: { top: 2, right: 2, bottom: 2, left: 2 },
  printerId: 'pdf',
  bridgeUrl: DEFAULT_BRIDGE_URL,
  copies: 6,
  showStoreName: true,
  showPrice: true,
  showBatchExpiry: false,
  martNameSize: 8,
  productNameSize: 10,
  priceFontSize: 9,
};

function getPaperDef(id: PaperWidthId): PaperDefinition {
  return PAPER_DEFINITIONS.find((p) => p.id === id) ?? PAPER_DEFINITIONS[0];
}

function sanitizeNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number.parseFloat(String(value));
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num * 10) / 10));
}

function loadSavedSettings(): SavedBarcodePrintSettings {
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ||
      window.localStorage.getItem('grafino_pos_barcode_print_settings_v1');
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<SavedBarcodePrintSettings>;
    const validPaperIds: PaperWidthId[] = ['58mm', '80mm', '108mm', 'a4'];
    const paperId: PaperWidthId =
      parsed.paperId && validPaperIds.includes(parsed.paperId)
        ? parsed.paperId
        : DEFAULT_SETTINGS.paperId;
    const paper = getPaperDef(paperId);

    const savedPrinterId =
      typeof parsed.printerId === 'string' &&
      (parsed.printerId === 'pdf' ||
        parsed.printerId.startsWith('pc:') ||
        parsed.printerId.startsWith('usb:'))
        ? parsed.printerId
        : 'pdf';

    return {
      paperId,
      labelWidthMm: sanitizeNumber(parsed.labelWidthMm, paper.defaultLabelWidthMm, 25, 100),
      labelHeightMm: sanitizeNumber(parsed.labelHeightMm, paper.defaultLabelHeightMm, 15, 60),
      perRow: Math.round(sanitizeNumber(parsed.perRow, paper.defaultPerRow, 1, 5)),
      gapMm: sanitizeNumber(parsed.gapMm, paper.defaultGapMm, 0, 10),
      margins: {
        top: sanitizeNumber(parsed.margins?.top, paper.defaultMargins.top, 0, 50),
        right: sanitizeNumber(parsed.margins?.right, paper.defaultMargins.right, 0, 50),
        bottom: sanitizeNumber(parsed.margins?.bottom, paper.defaultMargins.bottom, 0, 50),
        left: sanitizeNumber(parsed.margins?.left, paper.defaultMargins.left, 0, 50),
      },
      printerId: savedPrinterId,
      bridgeUrl:
        typeof parsed.bridgeUrl === 'string' && parsed.bridgeUrl.trim()
          ? parsed.bridgeUrl.trim()
          : DEFAULT_BRIDGE_URL,
      copies: Math.round(sanitizeNumber(parsed.copies, DEFAULT_SETTINGS.copies, 1, 100)),
      showStoreName:
        typeof parsed.showStoreName === 'boolean'
          ? parsed.showStoreName
          : DEFAULT_SETTINGS.showStoreName,
      showPrice:
        typeof parsed.showPrice === 'boolean' ? parsed.showPrice : DEFAULT_SETTINGS.showPrice,
      showBatchExpiry:
        typeof parsed.showBatchExpiry === 'boolean'
          ? parsed.showBatchExpiry
          : DEFAULT_SETTINGS.showBatchExpiry,
      martNameSize: sanitizeNumber(parsed.martNameSize, DEFAULT_SETTINGS.martNameSize, 6, 14),
      productNameSize: sanitizeNumber(
        parsed.productNameSize,
        DEFAULT_SETTINGS.productNameSize,
        7,
        16
      ),
      priceFontSize: sanitizeNumber(parsed.priceFontSize, DEFAULT_SETTINGS.priceFontSize, 7, 14),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function calcMaxPerRow(printableWidthMm: number, labelWidthMm: number, gapMm: number): number {
  const safeLabelW = Math.max(25, labelWidthMm);
  const safeGap = Math.max(0, gapMm);
  if (printableWidthMm <= safeLabelW) return 1;
  return Math.max(
    1,
    Math.min(5, Math.floor((printableWidthMm + safeGap) / (safeLabelW + safeGap)))
  );
}

export const BarcodePrintingModule: React.FC<BarcodePrintingModuleProps> = ({
  initialProductId,
  cameFromProducts = false,
  onBackToProducts,
}) => {
  const { products, productBatches, settings: storeSettings, showToast } = usePOS();

  const [settings, setSettings] = useState<SavedBarcodePrintSettings>(() => loadSavedSettings());
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string>(
    () => initialProductId || products[0]?.id || ''
  );
  const [selectedBarcode, setSelectedBarcode] = useState<string>('');
  const [selectedBatchId, setSelectedBatchId] = useState<string>('');
  const [autoSavedPulse, setAutoSavedPulse] = useState(false);
  const [previewZoom, setPreviewZoom] = useState<number>(100);

  // Real detected PC/laptop printers (zero dummy printers)
  const [detectedPrinters, setDetectedPrinters] = useState<DetectedPCPrinter[]>([]);
  const [bridgeConnected, setBridgeConnected] = useState<boolean>(false);
  const [bridgePlatform, setBridgePlatform] = useState<string | undefined>(undefined);
  const [scanningPrinters, setScanningPrinters] = useState<boolean>(false);
  const [showBridgeSetup, setShowBridgeSetup] = useState<boolean>(false);
  const [printingNow, setPrintingNow] = useState<boolean>(false);

  const sampleBarcodeRef = useRef<HTMLDivElement | null>(null);

  const scanRealPrinters = useCallback(
    async (silent = false) => {
      setScanningPrinters(true);
      try {
        const [bridgeRes, usbPrinters] = await Promise.all([
          fetchReadyPCPrinters(settings.bridgeUrl),
          getPairedWebUsbPrinters(),
        ]);

        setBridgeConnected(bridgeRes.connected);
        setBridgePlatform(bridgeRes.platform);

        const combined: DetectedPCPrinter[] = [...bridgeRes.printers, ...usbPrinters];
        setDetectedPrinters(combined);

        setSettings((prev) => {
          if (
            prev.printerId !== 'pdf' &&
            !combined.some((p) => p.id === prev.printerId)
          ) {
            return { ...prev, printerId: 'pdf' };
          }
          return prev;
        });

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
              'No PC Printer connected. Clicking Save as PDF will download your exact millimeter barcode PDF directly.'
            );
          }
        }
      } finally {
        setScanningPrinters(false);
      }
    },
    [settings.bridgeUrl, showToast]
  );

  useEffect(() => {
    void scanRealPrinters(true);
  }, [scanRealPrinters]);

  const handleConnectUsbPrinter = async () => {
    const dev = await requestWebUsbPrinter();
    if (!dev) return;
    setDetectedPrinters((prev) => {
      const exists = prev.some((p) => p.id === dev.id);
      return exists ? prev : [...prev, dev];
    });
    setSettings((prev) => ({ ...prev, printerId: dev.id }));
    showToast('success', `Connected USB printer: ${dev.name}`);
  };

  useEffect(() => {
    if (initialProductId && products.some((p) => p.id === initialProductId)) {
      setSelectedProductId(initialProductId);
    } else if (!selectedProductId && products[0]) {
      setSelectedProductId(products[0].id);
    }
  }, [initialProductId, products, selectedProductId]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcodes.some((b) => b.code.toLowerCase().includes(q))
    );
  }, [products, productSearch]);

  const activeProduct =
    products.find((p) => p.id === selectedProductId) ?? products[0] ?? null;

  const activeBatches = useMemo(() => {
    if (!activeProduct) return [];
    return productBatches.filter(
      (b) => b.productId === activeProduct.id && b.status === 'active'
    );
  }, [activeProduct, productBatches]);

  useEffect(() => {
    if (!activeProduct) return;
    setSelectedBarcode(activeProduct.barcodes[0]?.code ?? activeProduct.sku);
    setSelectedBatchId(activeBatches[0]?.id ?? '');
  }, [activeProduct?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-save all print & typography settings to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      setAutoSavedPulse(true);
      const timer = window.setTimeout(() => setAutoSavedPulse(false), 1200);
      return () => window.clearTimeout(timer);
    } catch {
      return undefined;
    }
  }, [settings]);

  const paper = getPaperDef(settings.paperId);
  const printableWidthMm = Math.max(
    25,
    Math.round((paper.widthMm - settings.margins.left - settings.margins.right) * 10) / 10
  );
  const clampedLabelWidthMm = Math.max(25, Math.min(printableWidthMm, settings.labelWidthMm));
  const clampedLabelHeightMm = Math.max(15, Math.min(60, settings.labelHeightMm));
  const maxPerRow = calcMaxPerRow(printableWidthMm, clampedLabelWidthMm, settings.gapMm);
  const effectivePerRow = Math.max(1, Math.min(maxPerRow, settings.perRow));

  useEffect(() => {
    if (settings.perRow > maxPerRow) {
      setSettings((prev) => ({ ...prev, perRow: maxPerRow }));
    }
  }, [maxPerRow, settings.perRow]);

  const chosenBatch = activeBatches.find((b) => b.id === selectedBatchId);
  const effectiveBatchNum =
    chosenBatch?.batchNumber ?? (activeProduct?.trackExpiry ? 'STD' : '');
  const effectiveExpiry = chosenBatch?.expiryDate ?? activeProduct?.expiryDate ?? '';
  const hasBatchOrExpiry = Boolean(chosenBatch || effectiveExpiry);

  const effectiveBarcodeValue =
    selectedBarcode || activeProduct?.barcodes[0]?.code || activeProduct?.sku || '2900000000018';
  const detectedFormat = resolveBarcodeFormat(effectiveBarcodeValue);
  const isEan13Valid = isValidEan13(effectiveBarcodeValue);

  const selectedDetectedPrinter =
    detectedPrinters.find((p) => p.id === settings.printerId) ?? null;

  const barcodeMetrics = useMemo(() => {
    const ptToMm = 0.352778;
    const storeMm = settings.showStoreName ? settings.martNameSize * ptToMm + 1.1 : 0;
    const nameMm = settings.productNameSize * ptToMm + 1.3;
    const priceMm = settings.showPrice ? settings.priceFontSize * ptToMm + 1.8 : 0;
    const batchMm = settings.showBatchExpiry && hasBatchOrExpiry ? 3.2 : 0;
    const verticalPadMm = 2.8;

    const availableBarHeightMm = Math.max(
      6,
      clampedLabelHeightMm - (storeMm + nameMm + priceMm + batchMm + verticalPadMm)
    );
    const heightPx = Math.round(Math.max(14, Math.min(58, availableBarHeightMm * 2.15)));
    const barWidth =
      clampedLabelWidthMm <= 34
        ? 0.95
        : clampedLabelWidthMm <= 44
          ? 1.15
          : clampedLabelWidthMm <= 56
            ? 1.32
            : clampedLabelWidthMm <= 74
              ? 1.5
              : 1.72;
    const fontSize =
      clampedLabelWidthMm <= 34
        ? 7.5
        : clampedLabelWidthMm <= 46
          ? 8.5
          : clampedLabelWidthMm <= 62
            ? 9.5
            : 10.5;
    const compact = clampedLabelWidthMm <= 40 || clampedLabelHeightMm <= 24;
    return { heightPx, barWidth, fontSize, compact };
  }, [
    clampedLabelWidthMm,
    clampedLabelHeightMm,
    settings.showStoreName,
    settings.showPrice,
    settings.showBatchExpiry,
    settings.martNameSize,
    settings.productNameSize,
    settings.priceFontSize,
    hasBatchOrExpiry,
  ]);

  const handleSelectPaper = (nextPaperId: PaperWidthId) => {
    const nextPaper = getPaperDef(nextPaperId);
    setSettings((prev) => {
      const nextPrintable = Math.max(
        25,
        nextPaper.widthMm - nextPaper.defaultMargins.left - nextPaper.defaultMargins.right
      );
      const nextMaxCols = calcMaxPerRow(
        nextPrintable,
        nextPaper.defaultLabelWidthMm,
        nextPaper.defaultGapMm
      );
      return {
        ...prev,
        paperId: nextPaperId,
        labelWidthMm: nextPaper.defaultLabelWidthMm,
        labelHeightMm: nextPaper.defaultLabelHeightMm,
        perRow: Math.min(nextMaxCols, nextPaper.defaultPerRow),
        gapMm: nextPaper.defaultGapMm,
        margins: { ...nextPaper.defaultMargins },
      };
    });
  };

  const handleApplySuggestedSize = (widthMm: number, heightMm: number) => {
    setSettings((prev) => {
      const pDef = getPaperDef(prev.paperId);
      const printable = Math.max(25, pDef.widthMm - prev.margins.left - prev.margins.right);
      const clampedW = Math.max(25, Math.min(100, Math.min(printable, widthMm)));
      const clampedH = Math.max(15, Math.min(60, heightMm));
      const fitCols = calcMaxPerRow(printable, clampedW, prev.gapMm);
      return {
        ...prev,
        labelWidthMm: clampedW,
        labelHeightMm: clampedH,
        perRow: fitCols,
      };
    });
  };

  const handleLabelWidthChange = (rawVal: string) => {
    const parsed = Number.parseFloat(rawVal);
    if (!Number.isFinite(parsed)) return;
    const nextW = Math.max(25, Math.min(100, Math.round(parsed)));
    setSettings((prev) => {
      const pDef = getPaperDef(prev.paperId);
      const printable = Math.max(25, pDef.widthMm - prev.margins.left - prev.margins.right);
      const nextMax = calcMaxPerRow(printable, Math.min(printable, nextW), prev.gapMm);
      return {
        ...prev,
        labelWidthMm: nextW,
        perRow: Math.min(prev.perRow, nextMax),
      };
    });
  };

  const handleLabelHeightChange = (rawVal: string) => {
    const parsed = Number.parseFloat(rawVal);
    if (!Number.isFinite(parsed)) return;
    const nextH = Math.max(15, Math.min(60, Math.round(parsed)));
    setSettings((prev) => ({ ...prev, labelHeightMm: nextH }));
  };

  const handleGapChange = (rawVal: string) => {
    const parsed = Number.parseFloat(rawVal);
    if (!Number.isFinite(parsed)) return;
    const nextGap = Math.max(0, Math.min(10, Math.round(parsed * 2) / 2));
    setSettings((prev) => {
      const pDef = getPaperDef(prev.paperId);
      const printable = Math.max(25, pDef.widthMm - prev.margins.left - prev.margins.right);
      const nextMax = calcMaxPerRow(printable, Math.min(printable, prev.labelWidthMm), nextGap);
      return {
        ...prev,
        gapMm: nextGap,
        perRow: Math.min(prev.perRow, nextMax),
      };
    });
  };

  const handleMarginChange = (side: keyof MarginSettings, rawVal: string) => {
    const parsed = rawVal === '' ? 0 : Number.parseFloat(rawVal);
    if (!Number.isFinite(parsed)) return;
    const nextVal = Math.max(0, Math.min(50, Math.round(parsed * 10) / 10));
    setSettings((prev) => {
      const nextMargins = { ...prev.margins, [side]: nextVal };
      const pDef = getPaperDef(prev.paperId);
      const nextPrintable = Math.max(25, pDef.widthMm - nextMargins.left - nextMargins.right);
      const nextMax = calcMaxPerRow(
        nextPrintable,
        Math.min(nextPrintable, prev.labelWidthMm),
        prev.gapMm
      );
      return {
        ...prev,
        margins: nextMargins,
        perRow: Math.min(prev.perRow, nextMax),
      };
    });
  };

  const handleAutoFitColumns = () => {
    setSettings((prev) => ({ ...prev, perRow: maxPerRow }));
  };

  const handleAutoFitWidthForRow = (targetCols: number) => {
    const cols = Math.max(1, Math.min(5, targetCols));
    const computedWidth = Math.floor((printableWidthMm - settings.gapMm * (cols - 1)) / cols);
    const boundedWidth = Math.max(25, Math.min(100, computedWidth));
    setSettings((prev) => ({
      ...prev,
      labelWidthMm: boundedWidth,
      perRow: Math.min(cols, calcMaxPerRow(printableWidthMm, boundedWidth, prev.gapMm)),
    }));
  };

  const handleResetDefaults = () => {
    setSettings({
      ...DEFAULT_SETTINGS,
      bridgeUrl: settings.bridgeUrl,
    });
  };

  const handlePrint = async () => {
    if (!activeProduct) return;

    const svgEl = sampleBarcodeRef.current?.querySelector('svg') ?? null;
    const safeSku = (activeProduct.sku || 'item').replace(/[^a-zA-Z0-9_-]/g, '');
    const jobTitle = `Barcode_${safeSku}_${paper.id}_${clampedLabelWidthMm}x${clampedLabelHeightMm}mm`;

    const mrpText = `MRP ${formatMoney(activeProduct.mrp || activeProduct.retailPrice)}`;
    const priceText = formatMoney(activeProduct.retailPrice);
    const batchText = effectiveBatchNum ? `B:${effectiveBatchNum}` : '';
    const expiryText = effectiveExpiry ? `EXP:${effectiveExpiry}` : '';

    const { doc, filename, base64Pdf } = buildBarcodeLabelsPdf({
      filename: `${jobTitle}.pdf`,
      paperWidthMm: paper.widthMm,
      isSheet: paper.isSheet,
      labelWidthMm: clampedLabelWidthMm,
      labelHeightMm: clampedLabelHeightMm,
      perRow: effectivePerRow,
      gapMm: settings.gapMm,
      margins: settings.margins,
      copies: settings.copies,
      companyName: storeSettings.companyName,
      productName: activeProduct.name,
      barcodeValue: effectiveBarcodeValue,
      mrpText,
      priceText,
      batchText,
      expiryText,
      showStoreName: settings.showStoreName,
      showPrice: settings.showPrice,
      showBatchExpiry: settings.showBatchExpiry && hasBatchOrExpiry,
      compact: barcodeMetrics.compact,
      martNameSizePt: settings.martNameSize,
      productNameSizePt: settings.productNameSize,
      priceFontSizePt: settings.priceFontSize,
      svgElement: svgEl,
    });

    // Mode 1: Direct silent print via Local PC Printer Bridge
    if (selectedDetectedPrinter && selectedDetectedPrinter.source === 'pc-bridge') {
      setPrintingNow(true);
      try {
        const res = await sendPdfJobToPCBridge({
          bridgeUrl: settings.bridgeUrl,
          printerName: selectedDetectedPrinter.name,
          pdfBase64: base64Pdf,
          paperWidthMm: paper.widthMm,
          isA4: paper.isSheet,
          jobName: jobTitle,
        });
        if (res.ok) {
          showToast(
            'success',
            `Direct-printed ${settings.copies} label(s) to "${selectedDetectedPrinter.name}"`
          );
          return;
        }
        doc.save(filename);
        showToast(
          'warning',
          `Printer "${selectedDetectedPrinter.name}" not reachable. Saved directly as PDF (${filename}).`
        );
        return;
      } finally {
        setPrintingNow(false);
      }
    }

    // Mode 2: Direct raw ESC/POS print via WebUSB
    if (selectedDetectedPrinter && selectedDetectedPrinter.source === 'webusb') {
      setPrintingNow(true);
      try {
        const usbRes = await sendDirectWebUsbBarcodeJob({
          printerId: selectedDetectedPrinter.id,
          barcodeValue: effectiveBarcodeValue,
          isEan13: isEan13Valid,
          companyName: storeSettings.companyName,
          productName: activeProduct.name,
          mrpText,
          priceText,
          batchText,
          expiryText,
          copies: settings.copies,
          showStoreName: settings.showStoreName,
          showPrice: settings.showPrice,
          showBatchExpiry: settings.showBatchExpiry && hasBatchOrExpiry,
        });
        if (usbRes.ok) {
          showToast(
            'success',
            `Direct-printed ${settings.copies} label(s) to USB printer "${selectedDetectedPrinter.name}"`
          );
          return;
        }
        doc.save(filename);
        showToast(
          'warning',
          `USB printer unavailable (${usbRes.error}). Saved directly as PDF (${filename}).`
        );
        return;
      } finally {
        setPrintingNow(false);
      }
    }

    // Mode 3: Default / No Printer Connected -> Direct exact-millimeter PDF download
    doc.save(filename);
    showToast(
      'success',
      `Saved ${settings.copies} barcode label(s) directly as PDF (${filename})`
    );
  };

  const totalRows = Math.ceil(settings.copies / effectivePerRow);
  const rowContentWidthMm =
    Math.round(
      (effectivePerRow * clampedLabelWidthMm + (effectivePerRow - 1) * settings.gapMm) * 10
    ) / 10;
  const labelWidthExceedsPrintable = settings.labelWidthMm > printableWidthMm;
  const batchPreviewPt = Math.max(5.5, Math.min(10, settings.priceFontSize - 2));

  const printableCssVars = {
    '--lbl-paper-width': `${paper.widthMm}mm`,
    '--lbl-margin-top': `${settings.margins.top}mm`,
    '--lbl-margin-right': `${settings.margins.right}mm`,
    '--lbl-margin-bottom': `${settings.margins.bottom}mm`,
    '--lbl-margin-left': `${settings.margins.left}mm`,
    '--lbl-cols': String(effectivePerRow),
    '--lbl-width': `${clampedLabelWidthMm}mm`,
    '--lbl-height': `${clampedLabelHeightMm}mm`,
    '--lbl-gap': `${settings.gapMm}mm`,
  } as React.CSSProperties;

  if (!activeProduct) {
    return (
      <div className="max-w-lg mx-auto mt-12 bg-white border border-slate-200 rounded-xl p-6 text-center shadow-xs">
        <Tag className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="mt-3 font-display font-bold text-base text-slate-900">
          No Products Available
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Add at least one product in the Products catalog to generate and print barcode labels.
        </p>
      </div>
    );
  }

  return (
    <div data-testid="barcode-printing-screen" className="flex flex-col gap-3.5">
      {/* Compact Top Header Bar */}
      <div className="no-print bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          {cameFromProducts && onBackToProducts && (
            <button
              type="button"
              data-testid="btn-back-to-products"
              onClick={onBackToProducts}
              className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Products</span>
            </button>
          )}
          <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-blue-200/80 flex items-center justify-center shrink-0">
            <Tag className="w-4 h-4 text-[#2563EB]" />
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
              Barcode Label Printing
            </h2>
            <span
              data-testid="label-format-badge"
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold border ${
                isEan13Valid
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {isEan13Valid ? (
                <CheckCircle2 className="w-3 h-3" />
              ) : (
                <Info className="w-3 h-3" />
              )}
              <span>
                {detectedFormat === 'EAN13' ? 'EAN-13 · GS1 Valid' : 'CODE128 Fallback'}
              </span>
            </span>
            <span
              data-testid="label-autosave-badge"
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                autoSavedPulse
                  ? 'bg-blue-50 text-[#1D4ED8] border-blue-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              <Check className="w-3 h-3" />
              <span>Auto-Saved</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="btn-reset-label-defaults"
            onClick={handleResetDefaults}
            className="h-8 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            data-testid="btn-print-labels"
            disabled={printingNow}
            onClick={() => void handlePrint()}
            className="h-8 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-display font-bold text-xs inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            {selectedDetectedPrinter ? (
              <Printer className="w-3.5 h-3.5" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            <span>
              {printingNow
                ? 'Direct Printing...'
                : selectedDetectedPrinter
                  ? `Direct Print (${selectedDetectedPrinter.name})`
                  : `Save as PDF (${settings.copies} · ${paper.label})`}
            </span>
          </button>
        </div>
      </div>

      {/* Top Setup Row (Below Header Bar, Above Preview & Inspector Columns): Product & Barcode + Printer Selection */}
      <div
        data-testid="barcode-top-controls-row"
        className="no-print grid grid-cols-1 xl:grid-cols-12 gap-3 text-xs items-stretch"
      >
        {/* Component 1: Product & Barcode Selection (Formatted Horizontally) */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-3 shadow-xs flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Product &amp; Barcode
            </div>
            <span className="font-mono text-[10px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
              SKU: {activeProduct.sku}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            {/* Quick Search Filter */}
            <div className="sm:col-span-5 relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                data-testid="barcode-product-search"
                aria-label="Filter product by name, SKU, or barcode"
                placeholder="Filter by name, SKU, or barcode..."
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            {/* Product Dropdown */}
            <div className="sm:col-span-7">
              <select
                id="bp-product"
                data-testid="select-barcode-product"
                aria-label="Product"
                value={activeProduct.id}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="w-full h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-medium text-slate-900 text-xs"
              >
                {filteredProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {formatMoney(p.retailPrice)} ({p.sku})
                  </option>
                ))}
                {!filteredProducts.some((p) => p.id === activeProduct.id) && (
                  <option value={activeProduct.id}>
                    {activeProduct.name} · {formatMoney(activeProduct.retailPrice)} (
                    {activeProduct.sku})
                  </option>
                )}
              </select>
            </div>

            {/* Barcode / Pack */}
            <div className="sm:col-span-5">
              <label htmlFor="lbl-barcode" className="block text-[10px] font-medium text-slate-500 mb-0.5">
                Barcode / Pack
              </label>
              <select
                id="lbl-barcode"
                value={effectiveBarcodeValue}
                onChange={(e) => setSelectedBarcode(e.target.value)}
                className="w-full h-8 px-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-slate-900 text-[11px]"
              >
                {activeProduct.barcodes.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.code} ({b.label})
                  </option>
                ))}
                {activeProduct.barcodes.length === 0 && (
                  <option value={activeProduct.sku}>{activeProduct.sku} (SKU)</option>
                )}
              </select>
            </div>

            {/* Batch & Expiry Source */}
            <div className="sm:col-span-5">
              <label htmlFor="lbl-batch" className="block text-[10px] font-medium text-slate-500 mb-0.5">
                Batch &amp; Expiry Source
              </label>
              <select
                id="lbl-batch"
                value={selectedBatchId}
                onChange={(e) => {
                  setSelectedBatchId(e.target.value);
                  if (e.target.value) {
                    setSettings((prev) => ({ ...prev, showBatchExpiry: true }));
                  }
                }}
                className="w-full h-8 px-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-slate-900 text-[11px]"
              >
                <option value="">
                  {activeProduct.expiryDate
                    ? `Product Expiry (${activeProduct.expiryDate})`
                    : 'No Batch Selected'}
                </option>
                {activeBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchNumber} · Exp {b.expiryDate}
                  </option>
                ))}
              </select>
            </div>

            {/* Copies */}
            <div className="sm:col-span-2">
              <label htmlFor="lbl-copies" className="block text-[10px] font-medium text-slate-500 mb-0.5">
                Copies
              </label>
              <input
                id="lbl-copies"
                data-testid="input-label-copies"
                type="number"
                min="1"
                max="100"
                value={settings.copies}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    copies: Math.min(
                      100,
                      Math.max(1, Number.parseInt(e.target.value, 10) || 1)
                    ),
                  }))
                }
                className="w-full h-8 px-2 rounded-lg bg-slate-50 border border-slate-200 font-mono font-bold text-slate-900 text-xs text-center tabular-nums"
              />
            </div>
          </div>
        </div>

        {/* Component 2: PC / Laptop Printer Selection (Formatted Horizontally) */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-3 shadow-xs flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Printer className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>Printer Selection</span>
            </div>
            <div className="flex items-center gap-1">
              {isWebUsbSupported() && (
                <button
                  type="button"
                  data-testid="btn-connect-usb-printer"
                  onClick={() => void handleConnectUsbPrinter()}
                  className="px-2 py-0.5 rounded bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Usb className="w-3 h-3" />
                  <span>USB</span>
                </button>
              )}
              <button
                type="button"
                data-testid="btn-scan-pc-printers"
                disabled={scanningPrinters}
                onClick={() => void scanRealPrinters(false)}
                className="px-2 py-0.5 rounded bg-[#EFF6FF] hover:bg-blue-100 text-[#1D4ED8] border border-blue-200 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${scanningPrinters ? 'animate-spin' : ''}`} />
                <span>{scanningPrinters ? 'Scanning...' : 'Scan PC Printers'}</span>
              </button>
            </div>
          </div>

          <select
            id="lbl-printer"
            data-testid="select-printer"
            value={settings.printerId}
            onChange={(e) =>
              setSettings((prev) => ({ ...prev, printerId: e.target.value }))
            }
            className="w-full h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-semibold text-xs"
          >
            <option value="pdf">Save as PDF (Default · Direct Download)</option>
            {detectedPrinters.map((pr) => (
              <option key={pr.id} value={pr.id}>
                {pr.name} · Ready ({pr.source === 'pc-bridge' ? pr.driverName || 'PC Driver' : 'USB'})
              </option>
            ))}
          </select>

          {bridgeConnected ? (
            <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[10px] text-emerald-800 flex items-center justify-between gap-2">
              <div className="font-semibold flex items-center gap-1.5 min-w-0 truncate">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  PC Bridge Connected ({bridgePlatform || 'Local PC'}) ·{' '}
                  {detectedPrinters.filter((p) => p.source === 'pc-bridge').length} Ready
                </span>
              </div>
              <span className="text-emerald-700 shrink-0">Direct silent print</span>
            </div>
          ) : (
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[10px] text-slate-600 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span>
                  <strong className="text-slate-800">No PC Printer:</strong> Direct exact-mm{' '}
                  <strong>.pdf</strong> download
                </span>
                <button
                  type="button"
                  data-testid="btn-toggle-bridge-setup"
                  onClick={() => setShowBridgeSetup((v) => !v)}
                  className="font-bold text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer shrink-0"
                >
                  {showBridgeSetup ? 'Hide Setup' : 'Connect PC Driver Bridge'}
                </button>
              </div>

              {showBridgeSetup && (
                <div className="p-2 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="btn-download-bridge"
                    onClick={() => {
                      downloadPCPrinterBridgeScript();
                      showToast(
                        'success',
                        'Downloaded pos-printer-bridge.mjs. Run "node pos-printer-bridge.mjs" on your PC then click Scan PC Printers.'
                      );
                    }}
                    className="h-7 px-2.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-[10px] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Download className="w-3 h-3" />
                    <span>Download pos-printer-bridge.mjs</span>
                  </button>
                  <code className="px-2 py-1 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] text-slate-800">
                    node pos-printer-bridge.mjs
                  </code>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main 3-Column Studio Below Top Setup Row */}
      <div className="grid grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)_270px] xl:grid-cols-[285px_minmax(0,1fr)_285px] gap-3.5 lg:h-[calc(100vh-285px)] lg:min-h-[470px]">
        {/* LEFT COLUMN: Paper Width & Size/Row Layout Sliders */}
        <div className="no-print order-2 lg:order-1 lg:h-full lg:overflow-y-auto space-y-3 text-xs pr-0.5">
          {/* Card 1: Paper Width / Format */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Paper Width / Format
              </div>
              <span className="text-[10px] font-mono font-semibold text-slate-500 tabular-nums">
                Printable: {printableWidthMm} mm
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {PAPER_DEFINITIONS.map((p) => {
                const active = p.id === settings.paperId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`paper-preset-${p.id}`}
                    onClick={() => handleSelectPaper(p.id)}
                    className={`px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8] shadow-xs'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className="font-mono font-bold text-xs leading-tight">{p.label}</div>
                    <div className="text-[10px] opacity-80 truncate mt-0.5">{p.subtitle}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Card 2: Barcode Size (mm) & Barcodes / Row with Sliders */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-1.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <Ruler className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>Size &amp; Row Layout</span>
              </div>
              <button
                type="button"
                data-testid="btn-autofit-width"
                onClick={() => handleAutoFitWidthForRow(effectivePerRow)}
                className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-semibold border border-slate-200 cursor-pointer"
              >
                Auto-Fit Width
              </button>
            </div>

            {/* Quick preset pills */}
            <div className="flex flex-wrap items-center gap-1">
              {paper.suggestedSizes.map((sz) => {
                const isMatch =
                  Math.abs(settings.labelWidthMm - sz.widthMm) < 0.5 &&
                  Math.abs(settings.labelHeightMm - sz.heightMm) < 0.5;
                return (
                  <button
                    key={sz.label}
                    type="button"
                    onClick={() => handleApplySuggestedSize(sz.widthMm, sz.heightMm)}
                    className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold transition-colors cursor-pointer ${
                      isMatch
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {sz.label}
                  </button>
                );
              })}
            </div>

            {/* Range Sliders */}
            <div className="space-y-2.5">
              {/* Label Width */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="lbl-width-mm" className="text-[11px] font-medium text-slate-700">
                    Label Width
                  </label>
                  <span
                    data-testid="badge-label-width"
                    className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-bold text-slate-800 tabular-nums"
                  >
                    {settings.labelWidthMm} mm
                  </span>
                </div>
                <input
                  id="lbl-width-mm"
                  data-testid="input-label-width"
                  type="range"
                  min="25"
                  max="100"
                  step="1"
                  value={settings.labelWidthMm}
                  onChange={(e) => handleLabelWidthChange(e.target.value)}
                  className="w-full accent-[#2563EB] h-1.5 bg-slate-200 rounded-lg cursor-pointer"
                />
              </div>

              {/* Label Height */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="lbl-height-mm" className="text-[11px] font-medium text-slate-700">
                    Label Height
                  </label>
                  <span
                    data-testid="badge-label-height"
                    className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-bold text-slate-800 tabular-nums"
                  >
                    {settings.labelHeightMm} mm
                  </span>
                </div>
                <input
                  id="lbl-height-mm"
                  data-testid="input-label-height"
                  type="range"
                  min="15"
                  max="60"
                  step="1"
                  value={settings.labelHeightMm}
                  onChange={(e) => handleLabelHeightChange(e.target.value)}
                  className="w-full accent-[#2563EB] h-1.5 bg-slate-200 rounded-lg cursor-pointer"
                />
              </div>

              {/* Barcodes / Row */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="lbl-per-row" className="text-[11px] font-medium text-slate-700">
                    Barcodes / Row
                  </label>
                  <span
                    data-testid="badge-per-row"
                    className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-bold text-slate-800 tabular-nums"
                  >
                    {effectivePerRow} / {maxPerRow} max
                  </span>
                </div>
                <input
                  id="lbl-per-row"
                  data-testid="input-per-row"
                  type="range"
                  min="1"
                  max="5"
                  step="1"
                  value={effectivePerRow}
                  onChange={(e) => {
                    const n = Number.parseInt(e.target.value, 10);
                    if (!Number.isFinite(n)) return;
                    setSettings((prev) => ({
                      ...prev,
                      perRow: Math.max(1, Math.min(maxPerRow, n)),
                    }));
                  }}
                  className="w-full accent-[#2563EB] h-1.5 bg-slate-200 rounded-lg cursor-pointer"
                />
              </div>

              {/* Gap (mm) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="lbl-gap-mm" className="text-[11px] font-medium text-slate-700">
                    Label Gap
                  </label>
                  <span
                    data-testid="badge-label-gap"
                    className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-bold text-slate-800 tabular-nums"
                  >
                    {settings.gapMm} mm
                  </span>
                </div>
                <input
                  id="lbl-gap-mm"
                  data-testid="input-label-gap"
                  type="range"
                  min="0"
                  max="10"
                  step="0.5"
                  value={settings.gapMm}
                  onChange={(e) => handleGapChange(e.target.value)}
                  className="w-full accent-[#2563EB] h-1.5 bg-slate-200 rounded-lg cursor-pointer"
                />
              </div>
            </div>

            {/* Live Fit Helper */}
            <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-100 text-[10px] text-slate-600">
              <div className="inline-flex items-center gap-1 min-w-0">
                <Columns3 className="w-3 h-3 text-slate-400 shrink-0" />
                <span className="truncate tabular-nums">
                  Fits up to <strong className="text-slate-900">{maxPerRow} / row</strong> (
                  {rowContentWidthMm} / {printableWidthMm} mm)
                </span>
              </div>
              {effectivePerRow < maxPerRow && (
                <button
                  type="button"
                  onClick={handleAutoFitColumns}
                  className="px-1.5 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-[#1D4ED8] font-semibold border border-blue-200 shrink-0 cursor-pointer"
                >
                  Use {maxPerRow}
                </button>
              )}
            </div>

            {labelWidthExceedsPrintable && (
              <div className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1">
                Clamped to printable width ({clampedLabelWidthMm} mm).
              </div>
            )}
          </div>
        </div>

        {/* CENTER COLUMN: Pinned Live Barcode Preview Window */}
        <div className="order-1 lg:order-2 max-h-[460px] lg:max-h-none lg:h-full bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col shadow-xs">
          {/* Preview Top Toolbar */}
          <div className="no-print px-3.5 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-slate-600 tabular-nums">
              <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-bold text-slate-800">
                {paper.isSheet ? 'A4 Sheet' : `${paper.label} Roll`}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                {clampedLabelWidthMm}×{clampedLabelHeightMm} mm
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                {effectivePerRow}/row · {totalRows} row{totalRows === 1 ? '' : 's'}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                M: {settings.margins.top}/{settings.margins.right}/{settings.margins.bottom}/
                {settings.margins.left}mm
              </span>
            </div>

            <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200">
              <ZoomIn className="w-3.5 h-3.5 text-slate-400 mx-1.5" />
              {[75, 100, 125].map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setPreviewZoom(z)}
                  className={`px-2 py-0.5 rounded-md font-mono text-[10px] font-semibold transition-colors cursor-pointer ${
                    previewZoom === z
                      ? 'bg-[#2563EB] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {z}%
                </button>
              ))}
            </div>
          </div>

          {/* Center Paper Canvas with Subtle Dot Grid */}
          <div className="flex-1 overflow-auto p-5 flex justify-center items-start bg-[#E9EEF5] bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:16px_16px]">
            <div
              style={{
                transform: previewZoom === 100 ? undefined : `scale(${previewZoom / 100})`,
                transformOrigin: 'top center',
              }}
              className="print:transform-none"
            >
              <div
                data-paper-preset={settings.paperId}
                data-testid="printable-barcode-labels"
                style={{
                  ...printableCssVars,
                  width: `${paper.widthMm}mm`,
                  minHeight: paper.isSheet ? '297mm' : undefined,
                  paddingTop: `${settings.margins.top}mm`,
                  paddingRight: `${settings.margins.right}mm`,
                  paddingBottom: `${settings.margins.bottom}mm`,
                  paddingLeft: `${settings.margins.left}mm`,
                }}
                className="printable-barcode-labels bg-white shadow-xl ring-1 ring-slate-300/90 box-border shrink-0"
              >
                <div
                  className="printable-barcode-grid grid justify-start content-start"
                  style={{
                    gridTemplateColumns: `repeat(${effectivePerRow}, ${clampedLabelWidthMm}mm)`,
                    gap: `${settings.gapMm}mm`,
                  }}
                >
                  {Array.from({ length: settings.copies }).map((_, idx) => (
                    <div
                      key={idx}
                      style={{
                        width: `${clampedLabelWidthMm}mm`,
                        height: `${clampedLabelHeightMm}mm`,
                      }}
                      className="barcode-label-card bg-white text-black border border-dashed border-slate-400 rounded-[2px] px-1.5 py-1 flex flex-col justify-between text-center box-border overflow-hidden"
                    >
                      {settings.showStoreName && (
                        <div
                          data-testid={`label-store-name-${idx}`}
                          style={{ fontSize: `${settings.martNameSize}pt` }}
                          className="font-bold uppercase tracking-wider text-slate-700 truncate leading-tight"
                        >
                          {storeSettings.companyName}
                        </div>
                      )}

                      <div
                        data-testid={`label-product-name-${idx}`}
                        style={{ fontSize: `${settings.productNameSize}pt` }}
                        className="font-display font-extrabold text-black leading-tight truncate"
                      >
                        {activeProduct.name}
                      </div>

                      <div
                        ref={idx === 0 ? sampleBarcodeRef : undefined}
                        className="flex-1 min-h-0 flex items-center justify-center bg-white overflow-hidden"
                      >
                        <BarcodeSvg
                          value={effectiveBarcodeValue}
                          height={barcodeMetrics.heightPx}
                          width={barcodeMetrics.barWidth}
                          fontSize={barcodeMetrics.fontSize}
                          margin={2}
                          showText={true}
                        />
                      </div>

                      {settings.showPrice && (
                        <div
                          data-testid={`label-price-row-${idx}`}
                          style={{ fontSize: `${settings.priceFontSize}pt` }}
                          className="flex items-center justify-between font-mono tabular-nums border-t border-slate-200 pt-0.5 text-black leading-tight"
                        >
                          <span className="text-slate-600 truncate">
                            MRP {formatMoney(activeProduct.mrp || activeProduct.retailPrice)}
                          </span>
                          <span className="font-extrabold text-black shrink-0 ml-1">
                            {formatMoney(activeProduct.retailPrice)}
                          </span>
                        </div>
                      )}

                      {settings.showBatchExpiry && hasBatchOrExpiry && (
                        <div
                          data-testid={`label-batch-row-${idx}`}
                          style={{ fontSize: `${batchPreviewPt}pt` }}
                          className="font-mono text-slate-700 flex justify-between gap-1 leading-tight"
                        >
                          <span className="truncate">
                            {effectiveBatchNum ? `B:${effectiveBatchNum}` : ''}
                          </span>
                          <span className="shrink-0">
                            {effectiveExpiry ? `EXP:${effectiveExpiry}` : ''}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Compact Preview Bottom Status Strip (NO duplicate Save button) */}
          <div
            data-testid="preview-status-strip"
            className="no-print px-3.5 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 text-[11px] text-slate-600 shrink-0"
          >
            <span className="truncate">
              Output:{' '}
              <strong className="text-slate-900">
                {selectedDetectedPrinter
                  ? `Direct Print (${selectedDetectedPrinter.name})`
                  : 'Direct Save as PDF'}
              </strong>
            </span>
            <span className="font-mono font-semibold text-slate-700 tabular-nums shrink-0">
              {settings.copies} {settings.copies === 1 ? 'label' : 'labels'}
            </span>
          </div>
        </div>

        {/* RIGHT COLUMN: Typography Sliders & Margins (mm) */}
        <div className="no-print order-3 lg:order-3 lg:h-full lg:overflow-y-auto space-y-3 text-xs pl-0.5">
          {/* Card 1: Mart Name & Product Name Size + Visibility Toggles */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3 shadow-xs">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Type className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>Mart &amp; Product Text Size</span>
            </div>

            {/* Compact Visibility Checkboxes */}
            <div className="flex flex-wrap items-center gap-1.5">
              <label
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer select-none transition-colors ${
                  settings.showStoreName
                    ? 'bg-[#EFF6FF] border-[#2563EB]/40 text-[#1D4ED8]'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                <input
                  type="checkbox"
                  data-testid="toggle-label-store"
                  checked={settings.showStoreName}
                  onChange={(e) =>
                    setSettings((prev) => ({ ...prev, showStoreName: e.target.checked }))
                  }
                  className="accent-[#2563EB] w-3 h-3 cursor-pointer"
                />
                <span>Store Name</span>
              </label>

              <label
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer select-none transition-colors ${
                  settings.showPrice
                    ? 'bg-[#EFF6FF] border-[#2563EB]/40 text-[#1D4ED8]'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                <input
                  type="checkbox"
                  data-testid="toggle-label-price"
                  checked={settings.showPrice}
                  onChange={(e) =>
                    setSettings((prev) => ({ ...prev, showPrice: e.target.checked }))
                  }
                  className="accent-[#2563EB] w-3 h-3 cursor-pointer"
                />
                <span>Price &amp; MRP</span>
              </label>

              <label
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer select-none transition-colors ${
                  settings.showBatchExpiry
                    ? 'bg-[#EFF6FF] border-[#2563EB]/40 text-[#1D4ED8]'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                <input
                  type="checkbox"
                  data-testid="toggle-label-batch"
                  checked={settings.showBatchExpiry}
                  onChange={(e) =>
                    setSettings((prev) => ({ ...prev, showBatchExpiry: e.target.checked }))
                  }
                  className="accent-[#2563EB] w-3 h-3 cursor-pointer"
                />
                <span>Batch / Expiry</span>
              </label>
            </div>

            {/* Typography Sliders */}
            <div className="space-y-2.5 pt-1 border-t border-slate-100">
              {/* Mart / Store Name Size */}
              <div className={settings.showStoreName ? '' : 'opacity-45'}>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="lbl-mart-size"
                    className="text-[11px] font-medium text-slate-700"
                  >
                    Mart / Store Name Size
                  </label>
                  <span
                    data-testid="badge-mart-size"
                    className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-bold text-slate-800 tabular-nums"
                  >
                    {settings.martNameSize} pt
                  </span>
                </div>
                <input
                  id="lbl-mart-size"
                  data-testid="slider-mart-name-size"
                  type="range"
                  min="6"
                  max="14"
                  step="0.5"
                  disabled={!settings.showStoreName}
                  value={settings.martNameSize}
                  onChange={(e) => {
                    const v = Number.parseFloat(e.target.value);
                    if (Number.isFinite(v)) {
                      setSettings((prev) => ({ ...prev, martNameSize: v }));
                    }
                  }}
                  className="w-full accent-[#2563EB] h-1.5 bg-slate-200 rounded-lg cursor-pointer disabled:cursor-not-allowed"
                />
              </div>

              {/* Product Name Size */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="lbl-product-size"
                    className="text-[11px] font-medium text-slate-700"
                  >
                    Product Name Size
                  </label>
                  <span
                    data-testid="badge-product-size"
                    className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-bold text-slate-800 tabular-nums"
                  >
                    {settings.productNameSize} pt
                  </span>
                </div>
                <input
                  id="lbl-product-size"
                  data-testid="slider-product-name-size"
                  type="range"
                  min="7"
                  max="16"
                  step="0.5"
                  value={settings.productNameSize}
                  onChange={(e) => {
                    const v = Number.parseFloat(e.target.value);
                    if (Number.isFinite(v)) {
                      setSettings((prev) => ({ ...prev, productNameSize: v }));
                    }
                  }}
                  className="w-full accent-[#2563EB] h-1.5 bg-slate-200 rounded-lg cursor-pointer"
                />
              </div>

              {/* Price / MRP Size */}
              <div className={settings.showPrice ? '' : 'opacity-45'}>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="lbl-price-size"
                    className="text-[11px] font-medium text-slate-700"
                  >
                    Price / MRP Size
                  </label>
                  <span
                    data-testid="badge-price-size"
                    className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-bold text-slate-800 tabular-nums"
                  >
                    {settings.priceFontSize} pt
                  </span>
                </div>
                <input
                  id="lbl-price-size"
                  data-testid="slider-price-font-size"
                  type="range"
                  min="7"
                  max="14"
                  step="0.5"
                  disabled={!settings.showPrice}
                  value={settings.priceFontSize}
                  onChange={(e) => {
                    const v = Number.parseFloat(e.target.value);
                    if (Number.isFinite(v)) {
                      setSettings((prev) => ({ ...prev, priceFontSize: v }));
                    }
                  }}
                  className="w-full accent-[#2563EB] h-1.5 bg-slate-200 rounded-lg cursor-pointer disabled:cursor-not-allowed"
                />
              </div>
            </div>
          </div>

          {/* Card 2: Margins (mm) Compact Cross Diagram */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs">
            <div className="text-center text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
              Margins (mm)
            </div>

            <div className="grid grid-cols-3 items-center justify-items-center gap-x-1.5 gap-y-1.5 max-w-[230px] mx-auto">
              {/* Top */}
              <div />
              <div className="flex flex-col items-center">
                <label
                  htmlFor="margin-top"
                  className="text-[10px] font-semibold text-slate-600 mb-0.5"
                >
                  Top
                </label>
                <input
                  id="margin-top"
                  data-testid="input-margin-top"
                  type="number"
                  min="0"
                  max="50"
                  step="0.5"
                  value={settings.margins.top}
                  onChange={(e) => handleMarginChange('top', e.target.value)}
                  className="w-16 h-8 px-1.5 rounded-md bg-slate-50 border border-slate-300 text-center font-mono font-semibold text-slate-900 text-xs tabular-nums"
                />
              </div>
              <div />

              {/* Left | Center Page Icon | Right */}
              <div className="flex flex-col items-center">
                <label
                  htmlFor="margin-left"
                  className="text-[10px] font-semibold text-slate-600 mb-0.5"
                >
                  Left
                </label>
                <input
                  id="margin-left"
                  data-testid="input-margin-left"
                  type="number"
                  min="0"
                  max="50"
                  step="0.5"
                  value={settings.margins.left}
                  onChange={(e) => handleMarginChange('left', e.target.value)}
                  className="w-16 h-8 px-1.5 rounded-md bg-slate-50 border border-slate-300 text-center font-mono font-semibold text-slate-900 text-xs tabular-nums"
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
                  htmlFor="margin-right"
                  className="text-[10px] font-semibold text-slate-600 mb-0.5"
                >
                  Right
                </label>
                <input
                  id="margin-right"
                  data-testid="input-margin-right"
                  type="number"
                  min="0"
                  max="50"
                  step="0.5"
                  value={settings.margins.right}
                  onChange={(e) => handleMarginChange('right', e.target.value)}
                  className="w-16 h-8 px-1.5 rounded-md bg-slate-50 border border-slate-300 text-center font-mono font-semibold text-slate-900 text-xs tabular-nums"
                />
              </div>

              {/* Bottom */}
              <div />
              <div className="flex flex-col items-center">
                <input
                  id="margin-bottom"
                  data-testid="input-margin-bottom"
                  type="number"
                  min="0"
                  max="50"
                  step="0.5"
                  value={settings.margins.bottom}
                  onChange={(e) => handleMarginChange('bottom', e.target.value)}
                  className="w-16 h-8 px-1.5 rounded-md bg-slate-50 border border-slate-300 text-center font-mono font-semibold text-slate-900 text-xs tabular-nums"
                />
                <label
                  htmlFor="margin-bottom"
                  className="text-[10px] font-semibold text-slate-600 mt-0.5"
                >
                  Bottom
                </label>
              </div>
              <div />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
