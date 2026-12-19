import type {
  AroniumDocument,
  CartItem,
  CartTotals,
  CashMovement,
  Category,
  ComboItem,
  ComputedLineItem,
  Discount,
  DocumentLineItem,
  DocumentType,
  PaymentSplit,
  PriceTier,
  Product,
  ProductBarcode,
  ProductBatch,
  Promotion,
  StaffMember,
  StaffPermissions,
  StaffRole,
  StoreTenant,
  ZReportSummary,
} from '../types/pos';

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundWeight(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export interface CurrencyOption {
  code: string;
  symbol: string;
  name: string;
  label: string;
}

export const DEFAULT_CURRENCY_CODE = 'PKR';
export const DEFAULT_CURRENCY_SYMBOL = 'Rs.';

export const MAJOR_CURRENCIES: CurrencyOption[] = [
  { code: 'PKR', symbol: 'Rs.', name: 'Pakistani Rupee', label: 'Rs. - Pakistani Rupee (PKR)' },
  { code: 'USD', symbol: '$', name: 'US Dollar', label: '$ - US Dollar (USD)' },
  { code: 'INR', symbol: '₹', name: 'Indian Rupee', label: '₹ - Indian Rupee (INR)' },
  { code: 'EUR', symbol: '€', name: 'Euro', label: '€ - Euro (EUR)' },
  { code: 'GBP', symbol: '£', name: 'British Pound', label: '£ - British Pound (GBP)' },
  { code: 'AED', symbol: 'AED', name: 'UAE Dirham', label: 'AED - UAE Dirham (AED)' },
  { code: 'SAR', symbol: 'SAR', name: 'Saudi Riyal', label: 'SAR - Saudi Riyal (SAR)' },
  { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', label: 'C$ - Canadian Dollar (CAD)' },
  { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', label: 'A$ - Australian Dollar (AUD)' },
  { code: 'JPY', symbol: '¥', name: 'Japanese Yen', label: '¥ - Japanese Yen (JPY)' },
  { code: 'CNY', symbol: 'CN¥', name: 'Chinese Yuan', label: 'CN¥ - Chinese Yuan (CNY)' },
  { code: 'CHF', symbol: 'CHF', name: 'Swiss Franc', label: 'CHF - Swiss Franc (CHF)' },
  { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', label: 'S$ - Singapore Dollar (SGD)' },
  { code: 'MYR', symbol: 'RM', name: 'Malaysian Ringgit', label: 'RM - Malaysian Ringgit (MYR)' },
  { code: 'BDT', symbol: '৳', name: 'Bangladeshi Taka', label: '৳ - Bangladeshi Taka (BDT)' },
  { code: 'LKR', symbol: 'LKR', name: 'Sri Lankan Rupee', label: 'LKR - Sri Lankan Rupee (LKR)' },
  { code: 'NPR', symbol: 'NPR', name: 'Nepalese Rupee', label: 'NPR - Nepalese Rupee (NPR)' },
  { code: 'QAR', symbol: 'QAR', name: 'Qatari Riyal', label: 'QAR - Qatari Riyal (QAR)' },
  { code: 'KWD', symbol: 'KWD', name: 'Kuwaiti Dinar', label: 'KWD - Kuwaiti Dinar (KWD)' },
  { code: 'OMR', symbol: 'OMR', name: 'Omani Rial', label: 'OMR - Omani Rial (OMR)' },
  { code: 'TRY', symbol: '₺', name: 'Turkish Lira', label: '₺ - Turkish Lira (TRY)' },
  { code: 'ZAR', symbol: 'R', name: 'South African Rand', label: 'R - South African Rand (ZAR)' },
  { code: 'NGN', symbol: '₦', name: 'Nigerian Naira', label: '₦ - Nigerian Naira (NGN)' },
];

let activeCurrencySymbol = DEFAULT_CURRENCY_SYMBOL;

function formatCurrencyPrefix(rawSymbol?: string): string {
  const sym = (rawSymbol || activeCurrencySymbol || DEFAULT_CURRENCY_SYMBOL).trim();
  if (!sym) return `${DEFAULT_CURRENCY_SYMBOL} `;
  if (/[A-Za-z.]$/.test(sym)) {
    return `${sym} `;
  }
  return sym;
}

export function getActiveCurrencySymbol(): string {
  return activeCurrencySymbol;
}

export function setActiveCurrencySymbol(symbol: string): void {
  activeCurrencySymbol = symbol?.trim() || DEFAULT_CURRENCY_SYMBOL;
}

export function formatMoney(value: number, symbol?: string): string {
  const prefix = formatCurrencyPrefix(symbol);
  const rounded = roundMoney(value);
  const abs = Math.abs(rounded).toLocaleString('en-PK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return rounded < 0 ? `-${prefix}${abs}` : `${prefix}${abs}`;
}

export function formatCompactMoney(amount: number, symbol?: string): string {
  const prefix = formatCurrencyPrefix(symbol);
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  if (abs >= 10000) return `${sign}${prefix}${(abs / 1000).toFixed(1)}k`;
  if (abs >= 1000) return `${sign}${prefix}${(abs / 1000).toFixed(2)}k`;
  return `${sign}${prefix}${Math.round(abs).toLocaleString('en-PK')}`;
}

export function formatQuantity(quantity: number, isWeighed: boolean, unit: string): string {
  if (isWeighed || unit === 'kg') {
    return `${roundWeight(quantity).toFixed(3)} kg`;
  }
  return Number.isInteger(quantity) ? `${quantity}` : `${roundWeight(quantity)}`;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value?: string | null): boolean {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim());
}

/**
 * Generates a collision-free UUID v4 for Firestore document IDs so offline terminals
 * never overwrite each other's sales or inventory records on sync.
 */
export function generateUniqueDocumentId(): string {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  const randomHex = (len: number) =>
    Array.from({ length: len }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${randomHex(8)}-${randomHex(4)}-4${randomHex(3)}-${((Math.floor(Math.random() * 4) + 8).toString(16))}${randomHex(3)}-${randomHex(12)}`;
}

let activeTerminalPrefix = '';

function normalizeTerminalPrefix(prefix?: string | null): string {
  if (!prefix) return '';
  return prefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function getActiveTerminalPrefix(): string {
  return activeTerminalPrefix;
}

export function setActiveTerminalPrefix(prefix?: string | null): void {
  activeTerminalPrefix = normalizeTerminalPrefix(prefix);
}

/**
 * Derives a compact, offline-safe terminal prefix from the register code and device ID
 * (e.g., POS-01 + DEV-A3F9K2 -> T1-9K2, MTR-01 + DEV-B2C4X7 -> M1-4X7, fallback -> last 3 chars of deviceId).
 */
export function deriveTerminalShortCode(
  registerCode?: string | null,
  deviceId?: string | null
): string {
  const rawReg = (registerCode || '').trim().toUpperCase();
  let regShort = '';
  if (rawReg) {
    const posNumeric = /^(?:POS|REG|TERM|COUNTER|T)-?0*(\d+)$/.exec(rawReg);
    const posTagged = /^POS-([A-Z]\d+)$/.exec(rawReg);
    const alphaNumeric = /^([A-Z])[A-Z]*-0*(\d+)$/.exec(rawReg);
    if (posNumeric) {
      regShort = `T${Number(posNumeric[1])}`;
    } else if (posTagged) {
      regShort = posTagged[1];
    } else if (alphaNumeric) {
      regShort = `${alphaNumeric[1]}${Number(alphaNumeric[2])}`;
    } else {
      const compact = rawReg.replace(/[^A-Z0-9]/g, '');
      regShort = compact.length <= 4 ? compact : compact.slice(0, 3);
    }
  }

  const cleanedDevice = (deviceId || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const deviceSuffix = cleanedDevice.length >= 3 ? cleanedDevice.slice(-3) : cleanedDevice;

  if (regShort && deviceSuffix && !regShort.endsWith(deviceSuffix)) {
    return normalizeTerminalPrefix(`${regShort}-${deviceSuffix}`);
  }
  return normalizeTerminalPrefix(regShort || deviceSuffix || 'T1');
}

export function prefixDocumentNumber(rawNumber: string, terminalPrefix?: string): string {
  const trimmed = rawNumber.trim();
  if (!trimmed) return '';
  const effectivePrefix = normalizeTerminalPrefix(
    terminalPrefix !== undefined ? terminalPrefix : activeTerminalPrefix
  );
  if (!effectivePrefix) return trimmed;
  if (trimmed.toUpperCase().startsWith(`${effectivePrefix}-`)) {
    return trimmed;
  }
  return `${effectivePrefix}-${trimmed}`;
}

export function stripTerminalPrefix(documentNumber: string, terminalPrefix?: string): string {
  const trimmed = (documentNumber || '').trim();
  if (!trimmed) return '';
  const effectivePrefix = normalizeTerminalPrefix(
    terminalPrefix !== undefined ? terminalPrefix : activeTerminalPrefix
  );
  if (effectivePrefix && trimmed.toUpperCase().startsWith(`${effectivePrefix}-`)) {
    return trimmed.slice(effectivePrefix.length + 1);
  }
  return trimmed;
}

/**
 * Formats sequential Aronium document numbers:
 * - Unprefixed (default when no active terminal prefix): e.g., 200-00001, 220-00001, 100-00001
 * - With terminal prefix: e.g., T1-9K2-200-00001, M1-4X7-220-00001
 */
export function formatDocumentNumber(
  type: DocumentType,
  sequence: number,
  terminalPrefix?: string
): string {
  const safeSeq = Math.max(1, Math.floor(sequence));
  const baseNumber = `${type}-${String(safeSeq).padStart(5, '0')}`;
  return prefixDocumentNumber(baseNumber, terminalPrefix);
}

export function getNextDocumentSequence(
  documents: AroniumDocument[],
  type: DocumentType,
  terminalPrefix?: string
): number {
  let maxSeq = 0;
  const effectivePrefix = normalizeTerminalPrefix(
    terminalPrefix !== undefined ? terminalPrefix : activeTerminalPrefix
  );
  const fullPrefix = effectivePrefix ? `${effectivePrefix}-${type}-` : `${type}-`;
  const upperFullPrefix = fullPrefix.toUpperCase();

  for (const docItem of documents) {
    if (docItem.type !== type || !docItem.documentNumber) continue;
    const rawNumber = docItem.documentNumber.trim();
    if (rawNumber.toUpperCase().startsWith(upperFullPrefix)) {
      const tail = rawNumber.slice(fullPrefix.length);
      const parsed = Number.parseInt(tail, 10);
      if (!Number.isNaN(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }
  return maxSeq + 1;
}

export function computeMarkupPercent(costPrice: number, sellPrice: number): number {
  if (costPrice <= 0) return 0;
  return roundMoney(((sellPrice - costPrice) / costPrice) * 100);
}

export function computePriceFromMarkup(costPrice: number, markupPercent: number): number {
  if (costPrice <= 0) return 0;
  return roundMoney(costPrice * (1 + markupPercent / 100));
}

export function getProductPriceForTier(product: Pick<Product, 'retailPrice' | 'wholesalePrice' | 'vipPrice'>, tier: PriceTier): number {
  if (tier === 'wholesale') return product.wholesalePrice;
  if (tier === 'vip') return product.vipPrice ?? product.wholesalePrice;
  return product.retailPrice;
}

export interface ParsedWeightBarcode {
  prefix: string;
  plu: string;
  rawValue: number;
  mode: 'weight_grams' | 'price_cents';
  weightKg?: number;
  embeddedPrice?: number;
}

/**
 * Parses EAN-13 variable-measure supermarket scale barcodes:
 * - Default Weight Prefix '20': 20 + [5-digit PLU] + [5-digit weight in grams] + [1 check digit]
 * - Default Price Prefix '21': 21 + [5-digit PLU] + [5-digit embedded price in cents] + [1 check digit]
 */
export function parseWeightEmbeddedBarcode(
  rawCode: string,
  weightPrefix = '20',
  pricePrefix = '21'
): ParsedWeightBarcode | null {
  const code = rawCode.trim();
  if (!/^\d{13}$/.test(code)) {
    return null;
  }

  const prefix = code.slice(0, 2);
  if (prefix !== weightPrefix && prefix !== pricePrefix) {
    return null;
  }

  const plu = code.slice(2, 7);
  const valueDigits = Number.parseInt(code.slice(7, 12), 10);

  if (Number.isNaN(valueDigits) || valueDigits <= 0) {
    return null;
  }

  if (prefix === weightPrefix) {
    return {
      prefix,
      plu,
      rawValue: valueDigits,
      mode: 'weight_grams',
      weightKg: roundWeight(valueDigits / 1000),
    };
  }

  return {
    prefix,
    plu,
    rawValue: valueDigits,
    mode: 'price_cents',
    embeddedPrice: roundMoney(valueDigits / 100),
  };
}

export interface ScanResolution {
  product: Product;
  quantity: number;
  packMultiplier: number;
  scannedBarcode: string;
  packLabel?: string;
  source: 'ean13_weight' | 'ean13_price' | 'barcode' | 'sku' | 'plu';
}

/**
 * Resolves a barcode, weight-embedded EAN-13, carton pack barcode, SKU, or PLU against the catalog.
 */
export function resolveScannedInput(
  rawInput: string,
  products: Product[],
  tier: PriceTier = 'retail',
  weightPrefix = '20',
  pricePrefix = '21'
): ScanResolution | null {
  const input = rawInput.trim();
  if (!input) return null;

  const activeProducts = products.filter((p) => p.active);

  // 1. Weight-embedded or price-embedded EAN-13 scale barcode (default 20 or 21)
  const parsedScale = parseWeightEmbeddedBarcode(input, weightPrefix, pricePrefix);
  if (parsedScale) {
    const matched = activeProducts.find((p) => p.plu === parsedScale.plu);
    if (matched) {
      if (parsedScale.mode === 'weight_grams' && parsedScale.weightKg) {
        return {
          product: matched,
          quantity: parsedScale.weightKg,
          packMultiplier: 1,
          scannedBarcode: input,
          packLabel: `${parsedScale.weightKg.toFixed(3)} kg scale`,
          source: 'ean13_weight',
        };
      }
      if (parsedScale.mode === 'price_cents' && parsedScale.embeddedPrice) {
        const unitPrice = getProductPriceForTier(matched, tier);
        const computedKg = unitPrice > 0 ? roundWeight(parsedScale.embeddedPrice / unitPrice) : 1;
        return {
          product: matched,
          quantity: Math.max(0.001, computedKg),
          packMultiplier: 1,
          scannedBarcode: input,
          packLabel: `${computedKg.toFixed(3)} kg (${formatMoney(parsedScale.embeddedPrice)})`,
          source: 'ean13_price',
        };
      }
    }
  }

  // 2. Exact match on any product barcode (supports multiple barcodes & carton pack multipliers)
  for (const product of activeProducts) {
    const barcodeEntry: ProductBarcode | undefined = product.barcodes.find(
      (b) => b.code.toLowerCase() === input.toLowerCase()
    );
    if (barcodeEntry) {
      return {
        product,
        quantity: barcodeEntry.packMultiplier,
        packMultiplier: barcodeEntry.packMultiplier,
        scannedBarcode: barcodeEntry.code,
        packLabel: barcodeEntry.packMultiplier > 1 ? barcodeEntry.label : undefined,
        source: 'barcode',
      };
    }
  }

  // 3. Exact SKU match
  const skuMatch = activeProducts.find((p) => p.sku.toLowerCase() === input.toLowerCase());
  if (skuMatch) {
    return {
      product: skuMatch,
      quantity: 1,
      packMultiplier: 1,
      scannedBarcode: skuMatch.barcodes[0]?.code ?? skuMatch.sku,
      source: 'sku',
    };
  }

  // 4. Exact 5-digit PLU match
  const pluMatch = activeProducts.find((p) => p.plu && p.plu === input);
  if (pluMatch) {
    return {
      product: pluMatch,
      quantity: 1,
      packMultiplier: 1,
      scannedBarcode: pluMatch.plu ?? pluMatch.sku,
      source: 'plu',
    };
  }

  return null;
}

/**
 * Checks if a Happy Hour time window is active at a given Date (handles HH:mm comparisons).
 */
export function isWithinTimeWindow(now: Date, startTime?: string, endTime?: string): boolean {
  if (!startTime || !endTime) return true;
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return true;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = sh * 60 + sm;
  const endMinutes = eh * 60 + em;
  if (startMinutes <= endMinutes) {
    return nowMinutes >= startMinutes && nowMinutes <= endMinutes;
  }
  return nowMinutes >= startMinutes || nowMinutes <= endMinutes;
}

/**
 * Evaluates active Happy Hour and Buy-X-Get-Y promotions for a single cart line.
 */
export function evaluateLinePromotion(
  item: CartItem,
  unitPrice: number,
  tier: PriceTier,
  promotions: Promotion[] = [],
  now: Date = new Date()
): { promoDiscountAmount: number; promoLabel?: string } {
  let bestDiscount = 0;
  let bestLabel: string | undefined;

  for (const promo of promotions) {
    if (!promo.active) continue;
    if (promo.minTier && promo.minTier !== 'all' && promo.minTier !== tier) continue;
    if (promo.targetProductId && promo.targetProductId !== item.productId) continue;
    if (promo.targetCategoryId && promo.targetCategoryId !== item.categoryId) continue;

    if (promo.type === 'happy_hour' && promo.discountPercent && promo.discountPercent > 0) {
      if (!isWithinTimeWindow(now, promo.startTime, promo.endTime)) continue;
      const gross = roundMoney(unitPrice * item.quantity);
      const amt = roundMoney(gross * (Math.min(100, promo.discountPercent) / 100));
      if (amt > bestDiscount) {
        bestDiscount = amt;
        bestLabel = `${promo.name} (-${promo.discountPercent}%)`;
      }
    } else if (promo.type === 'buy_x_get_y' && promo.buyQty && promo.getQty && !item.isWeighed) {
      const groupSize = promo.buyQty + promo.getQty;
      if (item.quantity >= groupSize) {
        const freeSets = Math.floor(item.quantity / groupSize);
        const freeUnits = freeSets * promo.getQty;
        const amt = roundMoney(freeUnits * unitPrice);
        if (amt > bestDiscount) {
          bestDiscount = amt;
          bestLabel = `${promo.name} (${freeUnits} free)`;
        }
      }
    }
  }

  return { promoDiscountAmount: bestDiscount, promoLabel: bestLabel };
}

export function calculateLineItem(
  item: CartItem,
  tier: PriceTier,
  taxExempt = false,
  promotions: Promotion[] = [],
  now: Date = new Date()
): ComputedLineItem {
  const unitPrice = getProductPriceForTier(item, tier);
  const qty = item.isWeighed ? roundWeight(Math.max(0, item.quantity)) : Math.max(0, item.quantity);
  const grossSubtotal = roundMoney(unitPrice * qty);
  const effectiveMrp = Math.max(item.mrp || item.retailPrice, unitPrice);
  const mrpSubtotal = roundMoney(effectiveMrp * qty);

  const { promoDiscountAmount, promoLabel } = evaluateLinePromotion(
    { ...item, quantity: qty },
    unitPrice,
    tier,
    promotions,
    now
  );

  const afterPromo = roundMoney(Math.max(0, grossSubtotal - promoDiscountAmount));

  let manualDiscount = 0;
  if (item.discount && item.discount.value > 0) {
    if (item.discount.type === 'percent') {
      const clampedPct = Math.min(100, Math.max(0, item.discount.value));
      manualDiscount = roundMoney(afterPromo * (clampedPct / 100));
    } else {
      manualDiscount = roundMoney(Math.min(afterPromo, Math.max(0, item.discount.value)));
    }
  }

  const netBeforeTax = roundMoney(Math.max(0, afterPromo - manualDiscount));
  const taxAmount = taxExempt ? 0 : roundMoney(netBeforeTax * (item.taxRate / 100));
  const lineTotal = roundMoney(netBeforeTax + taxAmount);
  const lineCost = roundMoney((item.costPrice || 0) * qty);

  return {
    ...item,
    quantity: qty,
    unitPrice,
    grossSubtotal,
    mrpSubtotal,
    promoDiscountAmount,
    promoLabel,
    discountAmount: manualDiscount,
    netBeforeTax,
    taxAmount,
    lineTotal,
    lineCost,
  };
}

export function calculateCartTotals(
  items: CartItem[],
  cartDiscount: Discount | null,
  tier: PriceTier,
  taxExempt = false,
  promotions: Promotion[] = [],
  now: Date = new Date()
): CartTotals {
  const rawLines = items.map((item) => calculateLineItem(item, tier, taxExempt, promotions, now));

  const mrpTotal = roundMoney(rawLines.reduce((sum, l) => sum + l.mrpSubtotal, 0));
  const grossSubtotal = roundMoney(rawLines.reduce((sum, l) => sum + l.grossSubtotal, 0));
  const itemDiscountsTotal = roundMoney(rawLines.reduce((sum, l) => sum + l.discountAmount, 0));
  const promoDiscountsTotal = roundMoney(
    rawLines.reduce((sum, l) => sum + l.promoDiscountAmount, 0)
  );
  const subtotalAfterItemDiscounts = roundMoney(
    rawLines.reduce((sum, l) => sum + l.netBeforeTax, 0)
  );

  let cartDiscountAmount = 0;
  if (cartDiscount && cartDiscount.value > 0 && subtotalAfterItemDiscounts > 0) {
    if (cartDiscount.type === 'percent') {
      const clampedPct = Math.min(100, Math.max(0, cartDiscount.value));
      cartDiscountAmount = roundMoney(subtotalAfterItemDiscounts * (clampedPct / 100));
    } else {
      cartDiscountAmount = roundMoney(
        Math.min(subtotalAfterItemDiscounts, Math.max(0, cartDiscount.value))
      );
    }
  }

  const discountRatio =
    subtotalAfterItemDiscounts > 0 ? cartDiscountAmount / subtotalAfterItemDiscounts : 0;

  let taxTotal = 0;
  const adjustedLines = rawLines.map((line) => {
    const lineCartShare = roundMoney(line.netBeforeTax * discountRatio);
    const taxableBase = roundMoney(Math.max(0, line.netBeforeTax - lineCartShare));
    const adjustedTax = taxExempt ? 0 : roundMoney(taxableBase * (line.taxRate / 100));
    taxTotal = roundMoney(taxTotal + adjustedTax);
    return {
      ...line,
      taxAmount: adjustedTax,
      lineTotal: roundMoney(taxableBase + adjustedTax),
    };
  });

  const netBeforeTaxTotal = roundMoney(
    Math.max(0, subtotalAfterItemDiscounts - cartDiscountAmount)
  );
  const grandTotal = roundMoney(netBeforeTaxTotal + taxTotal);
  const totalCost = roundMoney(adjustedLines.reduce((sum, l) => sum + l.lineCost, 0));
  const grossProfit = roundMoney(netBeforeTaxTotal - totalCost);
  const totalSavings = roundMoney(Math.max(0, mrpTotal - netBeforeTaxTotal));

  const itemCount = rawLines.reduce(
    (sum, line) => sum + (line.isWeighed ? 1 : line.quantity),
    0
  );

  return {
    lines: adjustedLines,
    mrpTotal,
    grossSubtotal,
    itemDiscountsTotal,
    promoDiscountsTotal,
    subtotalAfterItemDiscounts,
    cartDiscountAmount,
    totalSavings,
    taxTotal,
    taxExempt,
    grandTotal,
    totalCost,
    grossProfit,
    itemCount: Math.round(itemCount * 100) / 100,
    lineCount: rawLines.length,
  };
}

export function calculatePaymentSummary(grandTotal: number, payments: PaymentSplit[]) {
  const totalPaid = roundMoney(payments.reduce((sum, p) => sum + Math.max(0, p.amount), 0));
  const diff = roundMoney(totalPaid - grandTotal);
  const remainingDue = diff < 0 ? roundMoney(Math.abs(diff)) : 0;
  const changeDue = diff > 0 ? diff : 0;

  return {
    totalPaid,
    remainingDue,
    changeDue,
    isSettled: totalPaid >= roundMoney(grandTotal) && grandTotal >= 0,
  };
}

/**
 * Computes how many complete combo packs can be assembled from current child stock levels.
 */
export function computeComboAvailableStock(
  combo: Pick<Product, 'isCombo' | 'comboItems' | 'stockQty'>,
  products: Product[]
): number {
  if (!combo.isCombo || !combo.comboItems || combo.comboItems.length === 0) {
    return typeof combo.stockQty === 'number' ? combo.stockQty : 0;
  }

  const productById = new Map<string, Product>(products.map((p) => [p.id, p]));
  let minBuildable = Number.POSITIVE_INFINITY;

  for (const item of combo.comboItems) {
    if (!item.qty || item.qty <= 0) continue;
    const child = productById.get(item.productId);
    if (!child) return 0;
    const childStock = Math.max(0, typeof child.stockQty === 'number' ? child.stockQty : child.stock);
    const buildable = Math.floor(childStock / item.qty);
    if (buildable < minBuildable) {
      minBuildable = buildable;
    }
  }

  return Number.isFinite(minBuildable) ? Math.max(0, minBuildable) : 0;
}

/**
 * Computes total component cost, regular retail value, savings, profit, and margin for a combo.
 */
export function computeComboEconomics(
  comboItems: ComboItem[],
  products: Product[],
  comboSalePrice: number
): {
  totalCost: number;
  totalRetailValue: number;
  bundleSavings: number;
  profit: number;
  marginPercent: number;
} {
  const productById = new Map<string, Product>(products.map((p) => [p.id, p]));
  let totalCost = 0;
  let totalRetailValue = 0;

  for (const item of comboItems) {
    const qty = Math.max(0, item.qty);
    const child = productById.get(item.productId);
    if (!child || qty <= 0) continue;
    totalCost = roundMoney(totalCost + (child.costPrice || 0) * qty);
    totalRetailValue = roundMoney(totalRetailValue + (child.retailPrice || 0) * qty);
  }

  const safeSalePrice = roundMoney(Math.max(0, comboSalePrice));
  const profit = roundMoney(safeSalePrice - totalCost);
  const bundleSavings = roundMoney(Math.max(0, totalRetailValue - safeSalePrice));
  const marginPercent = safeSalePrice > 0 ? roundMoney((profit / safeSalePrice) * 100) : 0;

  return {
    totalCost,
    totalRetailValue,
    bundleSavings,
    profit,
    marginPercent,
  };
}

/**
 * Expands sale or refund line items into per-product stock deltas.
 * When a combo product (`isCombo && comboItems.length > 0`) is sold or refunded,
 * deducts (mode === 'sale') or restores (mode === 'refund') each child product's stock
 * by `child.qty * line.quantity`.
 */
export function expandComboStockDeltas(
  lines: Array<{ productId: string; quantity: number }>,
  products: Product[],
  mode: 'sale' | 'refund' = 'sale'
): Map<string, number> {
  const productById = new Map<string, Product>(products.map((p) => [p.id, p]));
  const deltas = new Map<string, number>();
  const sign = mode === 'refund' ? 1 : -1;

  const accumulate = (productId: string, qty: number, visited: Set<string>) => {
    const safeQty = roundWeight(Math.max(0, qty));
    if (safeQty <= 0) return;

    const prod = productById.get(productId);
    if (
      prod?.isCombo &&
      Array.isArray(prod.comboItems) &&
      prod.comboItems.length > 0 &&
      !visited.has(productId)
    ) {
      const nextVisited = new Set(visited);
      nextVisited.add(productId);
      for (const child of prod.comboItems) {
        if (!child.productId || child.qty <= 0) continue;
        accumulate(child.productId, roundWeight(child.qty * safeQty), nextVisited);
      }
      return;
    }

    const prev = deltas.get(productId) ?? 0;
    deltas.set(productId, roundWeight(prev + sign * safeQty));
  };

  for (const line of lines) {
    if (!line.productId || line.quantity <= 0) continue;
    accumulate(line.productId, line.quantity, new Set());
  }

  return deltas;
}

/**
 * Applies sale deductions or refund restorations to a product catalog, automatically
 * deducting/restoring child product stock for combo items and refreshing combo availability.
 */
export function applyComboStockAdjustment(
  products: Product[],
  lines: Array<{ productId: string; quantity: number }>,
  mode: 'sale' | 'refund'
): { updatedProducts: Product[]; stockDeltas: Map<string, number> } {
  const stockDeltas = expandComboStockDeltas(lines, products, mode);
  if (stockDeltas.size === 0) {
    return { updatedProducts: products, stockDeltas };
  }

  const afterDirectAdjust = products.map((prod) => {
    const delta = stockDeltas.get(prod.id);
    if (!delta) return prod;
    const currentQty = typeof prod.stockQty === 'number' ? prod.stockQty : prod.stock;
    const nextQty = roundWeight(Math.max(0, currentQty + delta));
    return {
      ...prod,
      stock: nextQty,
      stockQty: nextQty,
    };
  });

  const updatedProducts = afterDirectAdjust.map((prod) => {
    if (!prod.isCombo || !prod.comboItems || prod.comboItems.length === 0) {
      return prod;
    }
    const touchesChild = prod.comboItems.some((c) => stockDeltas.has(c.productId));
    if (!touchesChild) return prod;
    const buildable = computeComboAvailableStock(prod, afterDirectAdjust);
    return {
      ...prod,
      stock: buildable,
      stockQty: buildable,
    };
  });

  return { updatedProducts, stockDeltas };
}

export function deductComboSaleStock(
  products: Product[],
  lines: Array<{ productId: string; quantity: number }>
): Product[] {
  return applyComboStockAdjustment(products, lines, 'sale').updatedProducts;
}

export function restoreComboRefundStock(
  products: Product[],
  lines: Array<{ productId: string; quantity: number }>
): Product[] {
  return applyComboStockAdjustment(products, lines, 'refund').updatedProducts;
}

/**
 * FEFO (First-Expired, First-Out) batch deduction pure algorithm.
 * Deducts `quantityToDeduct` across oldest non-expired active batches for `productId`.
 * When `products` is provided and `productId` is a combo, automatically deducts FEFO batches
 * for each child product in `comboItems`.
 */
export function deductBatchesFEFO(
  allBatches: ProductBatch[],
  productId: string,
  quantityToDeduct: number,
  todayIso = new Date().toISOString().slice(0, 10),
  products?: Product[]
): { updatedBatches: ProductBatch[]; touchedBatchIds: string[] } {
  let remaining = roundWeight(Math.max(0, quantityToDeduct));
  if (remaining <= 0) {
    return { updatedBatches: allBatches, touchedBatchIds: [] };
  }

  if (products && products.length > 0) {
    const combo = products.find((p) => p.id === productId);
    if (combo?.isCombo && combo.comboItems && combo.comboItems.length > 0) {
      const childDeltas = expandComboStockDeltas(
        [{ productId, quantity: remaining }],
        products,
        'sale'
      );
      let workingBatches = allBatches;
      const touched = new Set<string>();
      for (const [childProductId, delta] of childDeltas.entries()) {
        const qtyToTake = Math.abs(delta);
        if (qtyToTake <= 0) continue;
        const res = deductBatchesFEFO(workingBatches, childProductId, qtyToTake, todayIso);
        workingBatches = res.updatedBatches;
        for (const id of res.touchedBatchIds) touched.add(id);
      }
      return { updatedBatches: workingBatches, touchedBatchIds: Array.from(touched) };
    }
  }

  const activeForProduct = allBatches
    .filter(
      (b) =>
        b.productId === productId &&
        b.status === 'active' &&
        b.quantity > 0 &&
        (!b.expiryDate || b.expiryDate >= todayIso)
    )
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

  const deltaMap = new Map<string, number>();
  for (const batch of activeForProduct) {
    if (remaining <= 0) break;
    const take = Math.min(batch.quantity, remaining);
    deltaMap.set(batch.id, take);
    remaining = roundWeight(remaining - take);
  }

  const touchedBatchIds = Array.from(deltaMap.keys());
  const updatedBatches = allBatches.map((batch) => {
    const deducted = deltaMap.get(batch.id);
    if (!deducted) return batch;
    const nextQty = roundWeight(Math.max(0, batch.quantity - deducted));
    return {
      ...batch,
      quantity: nextQty,
      status: nextQty <= 0 ? ('depleted' as const) : batch.status,
    };
  });

  return { updatedBatches, touchedBatchIds };
}

/**
 * Classifies active batches into expiring-soon buckets (7, 15, and 30 days).
 */
export function classifyExpiringBatches(batches: ProductBatch[], now: Date = new Date()) {
  const msPerDay = 24 * 60 * 60 * 1000;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  const expired: Array<ProductBatch & { daysRemaining: number }> = [];
  const within7: Array<ProductBatch & { daysRemaining: number }> = [];
  const within15: Array<ProductBatch & { daysRemaining: number }> = [];
  const within30: Array<ProductBatch & { daysRemaining: number }> = [];

  for (const batch of batches) {
    if (batch.status === 'depleted' || batch.quantity <= 0) continue;
    const expTime = new Date(`${batch.expiryDate}T00:00:00`).getTime();
    if (Number.isNaN(expTime)) continue;
    const daysRemaining = Math.ceil((expTime - startOfToday) / msPerDay);
    const enriched = { ...batch, daysRemaining };

    if (daysRemaining <= 0) {
      expired.push(enriched);
    } else if (daysRemaining <= 7) {
      within7.push(enriched);
    } else if (daysRemaining <= 15) {
      within15.push(enriched);
    } else if (daysRemaining <= 30) {
      within30.push(enriched);
    }
  }

  const byDays = (a: { daysRemaining: number }, b: { daysRemaining: number }) =>
    a.daysRemaining - b.daysRemaining;

  return {
    expired: expired.sort(byDays),
    within7: within7.sort(byDays),
    within15: within15.sort(byDays),
    within30: within30.sort(byDays),
  };
}

export function isDemoModeEnabled(): boolean {
  try {
    const env = (import.meta as { env?: Record<string, unknown> })?.env;
    return env?.VITE_DEMO_MODE === 'true';
  } catch {
    return false;
  }
}

export const SUPER_ADMIN_CREDENTIALS = {
  email: 'fkid.hnd11@gmail.com',
  uid: 'vwd7oT32TndttcPEos5qasJP4cY2',
  name: 'Platform Super Admin',
} as const;

export function isAuthorizedSuperAdminUser(
  uid?: string | null,
  email?: string | null
): boolean {
  const cleanUid = uid?.trim();
  const cleanEmail = email?.trim().toLowerCase();
  return (
    cleanUid === SUPER_ADMIN_CREDENTIALS.uid ||
    cleanEmail === SUPER_ADMIN_CREDENTIALS.email
  );
}

/**
 * Hashes a credential (password or 4-digit PIN) with a per-account salt using Web Crypto SHA-256.
 * Returns a `sha256:<hex>` digest. Idempotent if the input is already hashed.
 */
export async function hashCredential(plainText: string, salt: string): Promise<string> {
  const normalized = plainText.trim();
  if (!normalized) return '';
  if (normalized.startsWith('sha256:')) return normalized;

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API is required for secure credential hashing.');
  }
  const encoded = new TextEncoder().encode(`${salt.trim().toLowerCase()}:${normalized}`);
  const digest = await subtle.digest('SHA-256', encoded);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `sha256:${hex}`;
}

export async function verifyHashedCredential(
  plainText: string,
  salt: string,
  storedHash?: string,
  legacyPlaintext?: string
): Promise<boolean> {
  const clean = plainText.trim();
  if (!clean) return false;

  if (storedHash && storedHash.startsWith('sha256:')) {
    const candidateHash = await hashCredential(clean, salt);
    return candidateHash === storedHash;
  }

  if (legacyPlaintext && legacyPlaintext.trim().length > 0) {
    return legacyPlaintext.trim() === clean;
  }

  return false;
}

/**
 * Prepares a StaffMember record for safe persistence:
 * hashes any newly provided plaintext password/PIN into `passwordHash` / `pinHash`,
 * preserves existing hashes when not changing credentials, and strips raw plaintext fields.
 */
export async function prepareStaffMemberForStorage(
  member: StaffMember,
  existing?: StaffMember
): Promise<StaffMember> {
  const salt = member.id || (member.email ?? 'staff').trim().toLowerCase();

  let passwordHash = member.passwordHash ?? existing?.passwordHash;
  if (member.password && member.password.trim().length > 0) {
    passwordHash = await hashCredential(member.password.trim(), salt);
  } else if (!passwordHash && existing?.password && existing.password.trim().length > 0) {
    passwordHash = await hashCredential(existing.password.trim(), salt);
  }

  let pinHash = member.pinHash ?? existing?.pinHash;
  if (member.pin && /^\d{4}$/.test(member.pin.trim())) {
    pinHash = await hashCredential(member.pin.trim(), salt);
  } else if (!pinHash && existing?.pin && /^\d{4}$/.test(existing.pin.trim())) {
    pinHash = await hashCredential(existing.pin.trim(), salt);
  }

  const sanitized: StaffMember = {
    ...member,
    passwordHash,
    pinHash,
  };
  delete sanitized.password;
  delete sanitized.pin;
  return sanitized;
}

export function getDefaultPermissionsForRole(role: StaffRole): StaffPermissions {
  if (role === 'super_admin' || role === 'owner' || role === 'admin') {
    // Owner and Admin have equal full store permissions
    return {
      canVoid: true,
      canRefund: true,
      maxDiscountPercent: 100,
      canViewCostPrice: true,
      canAccessBackOffice: true,
      canManageStaff: true,
      canManageSettings: true,
    };
  }
  if (role === 'manager') {
    return {
      canVoid: true,
      canRefund: true,
      maxDiscountPercent: 40,
      canViewCostPrice: true,
      canAccessBackOffice: true,
      canManageStaff: false,
      canManageSettings: false,
    };
  }
  // Cashier: POS main register access only by default
  return {
    canVoid: false,
    canRefund: false,
    maxDiscountPercent: 10,
    canViewCostPrice: false,
    canAccessBackOffice: false,
    canManageStaff: false,
    canManageSettings: false,
  };
}

export function canAuthorizeSupervisorAction(staff: StaffMember | undefined): boolean {
  if (!staff || !staff.active) return false;
  return (
    staff.role === 'super_admin' ||
    staff.role === 'owner' ||
    staff.role === 'admin' ||
    staff.role === 'manager' ||
    Boolean(staff.permissions?.canVoid)
  );
}

export function canAuthorizeRefund(staff: StaffMember | undefined): boolean {
  if (!staff || !staff.active) return false;
  return (
    staff.role === 'super_admin' ||
    staff.role === 'owner' ||
    staff.role === 'admin' ||
    staff.role === 'manager' ||
    Boolean(staff.permissions?.canRefund)
  );
}

export function canAccessBackOffice(staff: StaffMember | null | undefined): boolean {
  if (!staff || !staff.active) return false;
  if (staff.role === 'super_admin' || staff.role === 'owner' || staff.role === 'admin') {
    return true;
  }
  return Boolean(staff.permissions?.canAccessBackOffice);
}

export function canManageStoreStaff(staff: StaffMember | null | undefined): boolean {
  if (!staff || !staff.active) return false;
  if (staff.role === 'super_admin' || staff.role === 'owner' || staff.role === 'admin') {
    return true;
  }
  return Boolean(staff.permissions?.canManageStaff);
}

export type AccountAuthResult =
  | { ok: true; kind: 'super_admin'; uid: string; email: string; name: string }
  | { ok: true; kind: 'store_user'; user: StaffMember; store: StoreTenant }
  | { ok: false; error: string };

export async function authenticateAccountByEmailPassword(
  rawEmail: string,
  rawPassword: string,
  staffList: StaffMember[],
  stores: StoreTenant[],
  options?: { allowDemoAccounts?: boolean }
): Promise<AccountAuthResult> {
  const email = rawEmail.trim().toLowerCase();
  const password = rawPassword.trim();
  if (!email || !password) {
    return { ok: false, error: 'Enter both email address and password.' };
  }

  const allowDemo = options?.allowDemoAccounts ?? isDemoModeEnabled();

  // Super Admin authentication is strictly handled via Firebase Auth (never plaintext local check)
  const candidates = staffList.filter(
    (u) => u.email && u.email.trim().toLowerCase() === email
  );

  let matchedUser: StaffMember | undefined;
  for (const candidate of candidates) {
    if (candidate.isDemoAccount && !allowDemo) {
      continue;
    }
    const saltById = candidate.id;
    const saltByEmail = candidate.email?.trim().toLowerCase() || candidate.id;
    const okById = await verifyHashedCredential(
      password,
      saltById,
      candidate.passwordHash,
      candidate.password
    );
    const okByEmail =
      !okById && saltByEmail !== saltById && candidate.passwordHash
        ? await verifyHashedCredential(password, saltByEmail, candidate.passwordHash)
        : false;

    if (okById || okByEmail) {
      matchedUser = candidate;
      break;
    }
  }

  if (!matchedUser) {
    return {
      ok: false,
      error: 'Invalid email or password. Check your account credentials.',
    };
  }

  if (!matchedUser.active) {
    return {
      ok: false,
      error: 'This staff account has been deactivated by the Store Owner.',
    };
  }

  const store = stores.find((s) => s.id === matchedUser.storeId);
  if (!store) {
    return {
      ok: false,
      error: 'No store is currently assigned to this account.',
    };
  }

  if (store.status !== 'active') {
    return {
      ok: false,
      error: `Store "${store.name}" is currently suspended by Super Admin.`,
    };
  }

  return {
    ok: true,
    kind: 'store_user',
    user: matchedUser,
    store,
  };
}

export async function authenticateStaffByPin(
  pin: string,
  staffList: StaffMember[],
  options?: { allowDemoAccounts?: boolean }
): Promise<StaffMember | undefined> {
  const cleaned = pin.trim();
  if (!/^\d{4}$/.test(cleaned)) return undefined;
  const allowDemo = options?.allowDemoAccounts ?? isDemoModeEnabled();

  for (const member of staffList) {
    if (!member.active) continue;
    if (member.isDemoAccount && !allowDemo) continue;
    const matched = await verifyHashedCredential(
      cleaned,
      member.id,
      member.pinHash,
      member.pin
    );
    if (matched) return member;
  }
  return undefined;
}

export interface StoreQuotaUsage {
  usedBranches: number;
  maxBranches: number;
  remainingBranches: number;
  canCreateBranch: boolean;
  usedCounters: number;
  maxCounters: number; // 1 Counter = 1 Cashier
  remainingCounters: number;
  canCreateCounter: boolean;
  usedCashiers: number;
  maxCashiers: number;
  remainingCashiers: number;
  canCreateCashier: boolean;
}

export function getStoreQuotaUsage(
  store: Pick<StoreTenant, 'id' | 'maxBranches' | 'maxCashiers'>,
  branches: Array<{ storeId?: string; registers?: Array<{ id: string }> }>,
  staffList: Array<Pick<StaffMember, 'storeId' | 'role'>>
): StoreQuotaUsage {
  const maxBranches = Math.max(1, Number.isFinite(store.maxBranches) ? store.maxBranches : 1);
  const maxCashiers = Math.max(0, Number.isFinite(store.maxCashiers) ? store.maxCashiers : 1);
  const maxCounters = maxCashiers; // Strict 1 Counter = 1 Cashier rule

  const storeBranches = branches.filter((b) => b.storeId === store.id);
  const usedBranches = storeBranches.length;
  const usedCounters = storeBranches.reduce(
    (sum, b) => sum + (Array.isArray(b.registers) ? b.registers.length : 0),
    0
  );
  const usedCashiers = staffList.filter(
    (s) => s.storeId === store.id && s.role === 'cashier'
  ).length;

  return {
    usedBranches,
    maxBranches,
    remainingBranches: Math.max(0, maxBranches - usedBranches),
    canCreateBranch: usedBranches < maxBranches,
    usedCounters,
    maxCounters,
    remainingCounters: Math.max(0, maxCounters - usedCounters),
    canCreateCounter: usedCounters < maxCounters,
    usedCashiers,
    maxCashiers,
    remainingCashiers: Math.max(0, maxCashiers - usedCashiers),
    canCreateCashier: usedCashiers < maxCashiers,
  };
}

export function validateBranchCreationQuota(
  store: Pick<StoreTenant, 'id' | 'name' | 'maxBranches' | 'maxCashiers'>,
  branches: Array<{ storeId?: string; registers?: Array<{ id: string }> }>
): { ok: true } | { ok: false; error: string } {
  const usage = getStoreQuotaUsage(store, branches, []);
  if (!usage.canCreateBranch) {
    return {
      ok: false,
      error: `Branch quota reached (${usage.usedBranches}/${usage.maxBranches}). Ask Super Admin to increase the branch quota for "${store.name}".`,
    };
  }
  return { ok: true };
}

export function validateCounterCreationQuota(
  store: Pick<StoreTenant, 'id' | 'name' | 'maxBranches' | 'maxCashiers'>,
  branches: Array<{ storeId?: string; registers?: Array<{ id: string }> }>,
  requestedToAdd = 1
): { ok: true } | { ok: false; error: string } {
  const usage = getStoreQuotaUsage(store, branches, []);
  if (usage.usedCounters + requestedToAdd > usage.maxCounters) {
    return {
      ok: false,
      error: `Counter limit reached (${usage.usedCounters}/${usage.maxCounters}). Since 1 Counter = 1 Cashier, ask Super Admin to increase the Counter/Cashier quota for "${store.name}".`,
    };
  }
  return { ok: true };
}

export function validateCashierCreationQuota(
  store: Pick<StoreTenant, 'id' | 'name' | 'maxBranches' | 'maxCashiers'>,
  staffList: Array<Pick<StaffMember, 'storeId' | 'role'>>,
  targetRole: StaffRole
): { ok: true } | { ok: false; error: string } {
  if (targetRole !== 'cashier') return { ok: true };
  const usage = getStoreQuotaUsage(store, [], staffList);
  if (!usage.canCreateCashier) {
    return {
      ok: false,
      error: `Counter / Cashier quota reached (${usage.usedCashiers}/${usage.maxCashiers}). Ask Super Admin to increase the quota for "${store.name}".`,
    };
  }
  return { ok: true };
}

export function validateCashierCounterBinding(
  storeId: string,
  registerId: string | undefined,
  staffList: Array<Pick<StaffMember, 'id' | 'storeId' | 'role' | 'registerId' | 'name'>>,
  excludeStaffId?: string
): { ok: true } | { ok: false; error: string } {
  if (!registerId) {
    return {
      ok: false,
      error: 'Every cashier must be assigned to 1 dedicated counter (1 Counter = 1 Cashier).',
    };
  }
  const conflict = staffList.find(
    (s) =>
      s.storeId === storeId &&
      s.role === 'cashier' &&
      s.registerId === registerId &&
      s.id !== excludeStaffId
  );
  if (conflict) {
    return {
      ok: false,
      error: `This counter is already assigned to cashier "${conflict.name}". Rule: 1 Counter = 1 Cashier.`,
    };
  }
  return { ok: true };
}

export function validateCashierDeviceLogin(
  staffMember: Pick<StaffMember, 'role' | 'name' | 'activeDeviceId' | 'activeDeviceLabel'>,
  currentDeviceId: string
): { ok: true } | { ok: false; error: string } {
  if (staffMember.role !== 'cashier') return { ok: true };
  if (staffMember.activeDeviceId && staffMember.activeDeviceId !== currentDeviceId) {
    const lockedLabel = staffMember.activeDeviceLabel || staffMember.activeDeviceId;
    return {
      ok: false,
      error: `1 Device Limit: Cashier "${staffMember.name}" is already signed in on another device (${lockedLabel}). Sign out on that device or ask the Store Owner/Admin to reset the device lock.`,
    };
  }
  return { ok: true };
}

export function computeZReport(
  documents: AroniumDocument[],
  cashMovements: CashMovement[],
  openingFloat: number,
  categories: Category[],
  products: Product[]
): ZReportSummary {
  const completedSales = documents.filter((d) => d.type === '200' && d.status === 'completed');
  const completedRefunds = documents.filter((d) => d.type === '220' && d.status === 'completed');
  const voided = documents.filter((d) => d.status === 'voided');

  const grossSales = roundMoney(completedSales.reduce((sum, s) => sum + s.subtotal, 0));
  const totalDiscounts = roundMoney(
    completedSales.reduce(
      (sum, s) => sum + s.itemDiscountsTotal + (s.promoDiscountsTotal || 0) + s.cartDiscountAmount,
      0
    )
  );
  const taxCollected = roundMoney(
    completedSales.reduce((sum, s) => sum + s.taxTotal, 0) -
      completedRefunds.reduce((sum, r) => sum + r.taxTotal, 0)
  );
  const refundsTotal = roundMoney(completedRefunds.reduce((sum, r) => sum + r.grandTotal, 0));
  const netSales = roundMoney(
    completedSales.reduce((sum, s) => sum + s.grandTotal, 0) - refundsTotal
  );
  const totalCost = roundMoney(
    completedSales.reduce((sum, s) => sum + (s.totalCost || 0), 0) -
      completedRefunds.reduce((sum, r) => sum + (r.totalCost || 0), 0)
  );
  const grossProfit = roundMoney(netSales - taxCollected - totalCost);
  const profitMarginPercent =
    netSales - taxCollected > 0 ? roundMoney((grossProfit / (netSales - taxCollected)) * 100) : 0;

  let cashSales = 0;
  let cardSales = 0;
  let mobileSales = 0;
  let creditSales = 0;
  let loyaltySales = 0;
  let otherSales = 0;

  for (const sale of completedSales) {
    let saleCashTendered = 0;
    for (const payment of sale.payments) {
      if (payment.method === 'cash') {
        saleCashTendered += payment.amount;
      } else if (payment.method === 'card') {
        cardSales += payment.amount;
      } else if (payment.method === 'mobile') {
        mobileSales += payment.amount;
      } else if (payment.method === 'credit') {
        creditSales += payment.amount;
      } else if (payment.method === 'loyalty') {
        loyaltySales += payment.amount;
      } else {
        otherSales += payment.amount;
      }
    }
    cashSales += Math.max(0, saleCashTendered - sale.changeDue);
  }

  const cashRefunds = roundMoney(
    completedRefunds.reduce((sum, r) => {
      const cashPart = r.payments
        .filter((p) => p.method === 'cash')
        .reduce((ps, p) => ps + p.amount, 0);
      return sum + (cashPart > 0 ? cashPart : r.grandTotal);
    }, 0)
  );

  cashSales = roundMoney(cashSales);
  cardSales = roundMoney(cardSales);
  mobileSales = roundMoney(mobileSales);
  creditSales = roundMoney(creditSales);
  loyaltySales = roundMoney(loyaltySales);
  otherSales = roundMoney(otherSales);

  const cashInTotal = roundMoney(
    cashMovements.filter((m) => m.type === 'cash_in').reduce((s, m) => s + m.amount, 0)
  );
  const cashOutTotal = roundMoney(
    cashMovements.filter((m) => m.type === 'cash_out').reduce((s, m) => s + m.amount, 0)
  );

  const expectedCashInDrawer = roundMoney(
    openingFloat + cashSales - cashRefunds + cashInTotal - cashOutTotal
  );
  const averageBasket =
    completedSales.length > 0
      ? roundMoney(completedSales.reduce((s, x) => s + x.grandTotal, 0) / completedSales.length)
      : 0;

  const productCatMap = new Map<string, string>();
  for (const p of products) {
    productCatMap.set(p.id, p.categoryId);
  }

  const catAgg = new Map<string, { quantity: number; revenue: number }>();
  for (const sale of completedSales) {
    for (const line of sale.items) {
      const catId = line.categoryId ?? productCatMap.get(line.productId) ?? 'uncategorized';
      const prev = catAgg.get(catId) ?? { quantity: 0, revenue: 0 };
      catAgg.set(catId, {
        quantity: roundWeight(prev.quantity + line.quantity),
        revenue: roundMoney(prev.revenue + line.lineTotal),
      });
    }
  }

  const categoryBreakdown = categories
    .map((cat) => {
      const agg = catAgg.get(cat.id) ?? { quantity: 0, revenue: 0 };
      return {
        categoryId: cat.id,
        categoryName: cat.name,
        quantity: agg.quantity,
        revenue: agg.revenue,
      };
    })
    .filter((entry) => entry.revenue > 0)
    .sort((a, b) => b.revenue - a.revenue);

  return {
    openingFloat: roundMoney(openingFloat),
    completedSalesCount: completedSales.length,
    refundsCount: completedRefunds.length,
    refundsTotal,
    voidedOrdersCount: voided.length,
    grossSales,
    totalDiscounts,
    taxCollected,
    netSales,
    totalCost,
    grossProfit,
    profitMarginPercent,
    cashSales,
    cardSales,
    mobileSales,
    creditSales,
    loyaltySales,
    otherSales,
    cashRefunds,
    cashInTotal,
    cashOutTotal,
    expectedCashInDrawer,
    averageBasket,
    categoryBreakdown,
  };
}

/**
 * Computes the GS1 Modulo-10 check digit for a 12-digit EAN-13 payload.
 * Odd positions (1,3,5,7,9,11 -> 0-based even indices) have weight 1;
 * Even positions (2,4,6,8,10,12 -> 0-based odd indices) have weight 3.
 */
export function computeEan13CheckDigit(first12Digits: string): string {
  const digits = first12Digits.trim();
  if (!/^\d{12}$/.test(digits)) {
    throw new Error(`EAN-13 check digit requires exactly 12 numeric digits (received "${first12Digits}")`);
  }
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const num = digits.charCodeAt(i) - 48;
    sum += i % 2 === 0 ? num : num * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

/**
 * Validates whether a barcode string is a strict 13-digit GS1 EAN-13 code
 * with a mathematically valid Modulo-10 check digit.
 */
export function isValidEan13(code: string): boolean {
  const trimmed = code.trim();
  if (!/^\d{13}$/.test(trimmed)) return false;
  return trimmed[12] === computeEan13CheckDigit(trimmed.slice(0, 12));
}

/**
 * Generates a valid 13-digit GS1 in-store internal EAN-13 barcode using
 * restricted-circulation prefix "29" + 10 numeric payload digits + Modulo-10 check digit.
 */
export function generateInternalEan13(seed?: number | string): string {
  const prefix = '29';
  let payload10: string;

  if (seed !== undefined && seed !== null && String(seed).trim() !== '') {
    const raw = String(seed).trim();
    if (/^\d+$/.test(raw)) {
      payload10 = raw.slice(-10).padStart(10, '0');
    } else {
      // Deterministic numeric hash for non-numeric seeds (e.g. SKUs)
      let h1 = 2166136261;
      for (let i = 0; i < raw.length; i++) {
        h1 ^= raw.charCodeAt(i);
        h1 = Math.imul(h1, 16777619) >>> 0;
      }
      payload10 = String(h1).padStart(10, '0').slice(-10);
    }
  } else {
    const timePart = String(Date.now()).slice(-6);
    const randPart = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
    payload10 = `${timePart}${randPart}`;
  }

  const base12 = `${prefix}${payload10}`;
  return `${base12}${computeEan13CheckDigit(base12)}`;
}

/**
 * Generates deterministic Code128-style bar width array (alternating black bar / white space)
 * kept for legacy callers; live SVG rendering uses JsBarcode.
 */
export function generateBarcodePattern(value: string): number[] {
  const input = value.trim() || '200-00001';
  // Start quiet-ish guard + start code B pattern
  const widths: number[] = [2, 1, 1, 2, 1, 4];
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    // Deterministic 6-element bar/space tuple summing to 11 modules per symbol (Code 128 spec)
    const b1 = ((code * 7 + i * 3) % 3) + 1;
    const s1 = ((code * 5 + i * 2) % 2) + 1;
    const b2 = ((code * 11 + i) % 3) + 1;
    const s2 = ((code * 13 + i * 5) % 2) + 1;
    const used = b1 + s1 + b2 + s2;
    const remaining = Math.max(2, 11 - used);
    const b3 = Math.max(1, Math.floor(remaining / 2));
    const s3 = Math.max(1, remaining - b3);
    widths.push(b1, s1, b2, s2, b3, s3);
  }
  // Stop pattern (Code 128 stop)
  widths.push(2, 3, 3, 1, 1, 1, 2);
  return widths;
}
