export type StaffRole = 'super_admin' | 'owner' | 'admin' | 'manager' | 'cashier';

export type PriceTier = 'retail' | 'wholesale' | 'vip';

export type DiscountType = 'percent' | 'fixed';

export type BuiltInPaymentMethod = 'cash' | 'card' | 'mobile' | 'credit' | 'loyalty';
export type PaymentMethod = BuiltInPaymentMethod | (string & {});

export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'demo';

export type ActiveView =
  | 'register'
  | 'management'
  | 'cash-drawer'
  | 'z-report'
  | 'udhar-khata'
  | 'super-admin';

export type CatalogViewMode = 'grid' | 'list';

export type DocumentType = '100' | '120' | '200' | '220' | '230' | '300' | '400';

export type PaidStatus = 'paid' | 'partial' | 'unpaid';

export type ManagementModuleId =
  | 'dashboard'
  | 'documents'
  | 'expenses'
  | 'products'
  | 'ai-bulk-import'
  | 'barcode-labels'
  | 'stock-expiry'
  | 'entities'
  | 'promotions'
  | 'reports'
  | 'branches-cashiers'
  | 'company-users'
  | 'settings';

export interface ClientFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  measurementId?: string;
}

export type LicenseStatus = 'active' | 'suspended' | 'trial' | 'expired';

export interface RegisteredDevice {
  deviceId: string;
  label: string;
  registeredAt: string;
  lastSeenAt: string;
  blocked?: boolean;
}

export interface LicenseAuditLog {
  id: string;
  shopCode: string;
  shopName: string;
  action:
    | 'created'
    | 'updated'
    | 'status_changed'
    | 'device_registered'
    | 'device_removed'
    | 'device_blocked'
    | 'device_unblocked'
    | 'license_verified';
  detail: string;
  actor: string;
  createdAt: string;
}

export type AIModelId = 'gemini-3.5-flash-lite' | 'gemini-3.8-flash';

export interface AIQuotaHistoryEntry {
  addedCredits: number;
  newMonthlyLimit: number;
  note?: string;
  timestamp: string;
  adminEmail: string;
}

export type AIActionType =
  | 'chat_advisor'
  | 'expense_scan'
  | 'catalog_audit'
  | 'reorder_insights'
  | 'bulk_import';

export type AIActionCreditCosts = Partial<Record<AIActionType, number>>;

export interface AIConfig {
  enabled: boolean;
  aiDisplayName: string;
  apiKey: string;
  model: AIModelId;
  allowOwnerOverride: boolean;
  monthlyCredits: number;
  usedCredits: number;
  creditsPerAction: number;
  actionCredits?: AIActionCreditCosts;
  quotaResetMonth: string; // YYYY-MM e.g. "2026-12"
  quotaHistory?: AIQuotaHistoryEntry[];
}

export type AIAgentPaymentMethod = 'cash' | 'bank' | 'mobile';

export type AIAgentAction =
  | {
      type: 'ADD_EXPENSE';
      payload: {
        title: string;
        category: string;
        amount: number;
        paymentMethod: AIAgentPaymentMethod;
        date?: string;
        notes?: string;
      };
    }
  | {
      type: 'UPDATE_PRODUCT_PRICE';
      payload: {
        productId: string;
        productName: string;
        newSalePrice: number;
        reason?: string;
      };
    }
  | {
      type: 'CREATE_DISCOUNT_PROMO';
      payload: {
        name: string;
        discountPercent: number;
        productIds?: string[];
        reason?: string;
      };
    }
  | {
      type: 'SEND_UDHAR_WHATSAPP';
      payload: {
        customerId: string;
        customerName: string;
        phone: string;
        balance: number;
        message: string;
      };
    }
  | {
      type: 'RECEIVE_UDHAR_PAYMENT';
      payload: {
        customerId: string;
        customerName: string;
        amount: number;
        paymentMethod: AIAgentPaymentMethod;
        notes?: string;
      };
    }
  | {
      type: 'SEND_SUPPLIER_WHATSAPP_ORDER';
      payload: {
        supplierId: string;
        supplierName: string;
        phone: string;
        items: Array<{ productName: string; qty: number }>;
        message: string;
      };
    }
  | {
      type: 'ADJUST_PRODUCT_STOCK';
      payload: {
        productId: string;
        productName: string;
        delta: number;
        reason: string;
      };
    }
  | {
      type: 'CREATE_COMBO_PRODUCT';
      payload: {
        name: string;
        salePrice: number;
        items: Array<{ productId: string; productName: string; qty: number }>;
      };
    };

export interface AIAdvisorResponse {
  reply: string;
  proposedAction?: AIAgentAction | null;
}

export interface ShopQuotas {
  planName: string;
  maxOwners: number;
  maxCashiers: number;
  maxDevices: number;
  maxStorageMB: number;
  estimatedStorageMB: number;
  isStorageFull: boolean;
}

export interface StoreTenant {
  id: string;
  name: string;
  code: string;
  shopCode?: string;
  address: string;
  phone: string;
  taxNumber: string;
  ownerName: string;
  ownerEmail: string;
  planName?: string;
  maxBranches: number;
  maxOwners?: number;
  maxCashiers: number;
  maxDevices?: number;
  maxStorageMB?: number;
  status: 'active' | 'suspended';
  licenseStatus?: LicenseStatus;
  trialEndsAt?: string; // ISO timestamp for 7-day auto-trial expiry
  supportWhatsApp?: string; // e.g. +923001234567 for trial renewal contact
  registeredDevices?: RegisteredDevice[];
  clientFirebaseConfig?: ClientFirebaseConfig | null;
  aiConfig?: AIConfig;
  createdAt: string;
  updatedAt?: string;
  registers: RegisterTerminal[];
}

export interface Category {
  id: string;
  name: string;
  parentId?: string | null;
  color: string; // hex color for category accent
  icon: string; // lucide icon key
  sortOrder: number;
}

export interface ProductBarcode {
  code: string;
  packMultiplier: number; // e.g., 1 for single piece, 6 for 6-pack, 12 for carton
  label: string; // e.g., "Single", "6-Pack", "Carton (12)"
}

export interface ComboItem {
  productId: string;
  name: string;
  qty: number;
}

export interface ProductVariant {
  id: string;
  label: string;
  sku?: string;
  barcode?: string;
  salePrice: number;
  costPrice?: number;
  stock: number;
}

export interface Product {
  id: string;
  sku: string;
  plu?: string; // 5-digit PLU for EAN-13 weight-embedded barcodes (20/21)
  name: string;
  categoryId: string;
  mrp: number; // Maximum Retail Price for savings display
  retailPrice: number;
  wholesalePrice: number;
  vipPrice: number;
  costPrice: number;
  taxRate: number; // percentage, e.g., 0, 5, 8.25, 10
  stock: number; // kept in sync with stockQty for backwards compatibility
  stockQty: number;
  minStock: number;
  unit: 'pcs' | 'kg' | 'L' | 'pack';
  isWeighed: boolean;
  trackExpiry: boolean;
  manufactureDate?: string; // YYYY-MM-DD custom manufacture date
  expiryDate?: string; // YYYY-MM-DD custom expiry date
  clearanceDiscountPercent?: number;
  color: string;
  imageUrl?: string;
  barcodes: ProductBarcode[];
  variants?: ProductVariant[];
  isCombo?: boolean;
  comboItems?: ComboItem[];
  active: boolean;
}

export interface ProductBatch {
  id: string;
  productId: string;
  batchNumber: string;
  manufactureDate?: string; // YYYY-MM-DD
  expiryDate: string; // YYYY-MM-DD
  quantity: number;
  costPrice: number;
  receivedAt: string;
  supplierId?: string;
  grnDocumentNumber?: string;
  clearanceDiscountPercent?: number;
  status: 'active' | 'depleted' | 'expired';
}

export interface CreditLedgerEntry {
  id: string;
  date: string;
  type: 'charge' | 'payment' | 'refund';
  amount: number;
  reference: string;
  method?: PaymentMethod;
  note?: string;
}

export interface Entity {
  id: string;
  name: string;
  code: string;
  phone: string;
  email: string;
  address?: string;
  taxId?: string;
  isCustomer: boolean;
  isSupplier: boolean;
  defaultTier: PriceTier;
  creditLimit: number;
  creditBalance: number; // Khata balance owed by customer
  loyaltyPoints: number;
  creditHistory?: CreditLedgerEntry[];
}

// Alias for existing component compatibility
export type Customer = Entity;

export interface StaffPermissions {
  canVoid: boolean;
  canRefund: boolean;
  maxDiscountPercent: number;
  canViewCostPrice: boolean;
  canAccessBackOffice: boolean;
  canManageStaff?: boolean;
  canManageSettings?: boolean;
}

export interface StaffMember {
  id: string;
  storeId: string;
  branchId?: string;
  registerId?: string; // 1 Counter = 1 Cashier binding
  activeDeviceId?: string | null; // 1 Device allowed to login at a time
  activeDeviceLabel?: string | null;
  lastLoginAt?: string | null;
  name: string;
  email?: string;
  password?: string;
  passwordHash?: string;
  role: StaffRole;
  pin?: string; // 4-digit PIN (legacy/input only; hashed into pinHash on save)
  pinHash?: string;
  isDemoAccount?: boolean;
  active: boolean;
  monthlySalary?: number; // Optional PKR base monthly salary
  permissions: StaffPermissions;
}

export type AttendanceStatus = 'present' | 'half_day' | 'absent';

export interface AttendanceRecord {
  id: string;
  staffId: string;
  staffName: string;
  role: StaffRole;
  branchId?: string;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  checkInAt: string; // ISO timestamp
  checkOutAt?: string; // ISO timestamp
  status: AttendanceStatus;
  hoursWorked?: number;
}

export interface Branch {
  id: string;
  storeId?: string;
  code?: string;
  name: string;
  address: string;
  phone: string;
  taxNumber: string;
  registers: RegisterTerminal[];
}

export interface RegisterTerminal {
  id: string;
  name: string;
  code: string;
}

export interface Discount {
  type: DiscountType;
  value: number;
  reason?: string;
}

export interface Promotion {
  id: string;
  name: string;
  type: 'happy_hour' | 'buy_x_get_y';
  active: boolean;
  startTime?: string; // HH:mm e.g. "14:00"
  endTime?: string; // HH:mm e.g. "18:00"
  discountPercent?: number;
  buyQty?: number;
  getQty?: number;
  targetCategoryId?: string | null;
  targetProductId?: string | null;
  minTier?: PriceTier | 'all';
}

export interface CartItem {
  lineId: string;
  productId: string;
  sku: string;
  name: string;
  categoryId?: string;
  unit: Product['unit'];
  isWeighed: boolean;
  quantity: number;
  packMultiplier?: number;
  mrp: number;
  retailPrice: number;
  wholesalePrice: number;
  vipPrice: number;
  costPrice: number;
  taxRate: number;
  discount: Discount | null;
  scannedBarcode?: string;
  packLabel?: string;
  variantId?: string;
  variantLabel?: string;
}

export interface ComputedLineItem extends CartItem {
  unitPrice: number;
  grossSubtotal: number;
  mrpSubtotal: number;
  promoDiscountAmount: number;
  promoLabel?: string;
  discountAmount: number;
  netBeforeTax: number;
  taxAmount: number;
  lineTotal: number;
  lineCost: number;
}

export interface CartTotals {
  lines: ComputedLineItem[];
  mrpTotal: number;
  grossSubtotal: number;
  itemDiscountsTotal: number;
  promoDiscountsTotal: number;
  subtotalAfterItemDiscounts: number;
  cartDiscountAmount: number;
  totalSavings: number;
  taxTotal: number;
  taxExempt: boolean;
  grandTotal: number;
  totalCost: number;
  grossProfit: number;
  itemCount: number;
  lineCount: number;
}

export interface PaymentSplit {
  id: string;
  method: PaymentMethod;
  label?: string;
  amount: number;
  date?: string; // YYYY-MM-DD payment date
  roundingAdjustment?: number;
  reference?: string;
  note?: string;
  pointsRedeemed?: number;
}

export interface HeldOrder {
  id: string;
  referenceName: string;
  note?: string;
  branchId: string;
  registerId: string;
  cashierId: string;
  cashierName: string;
  createdAt: string;
  priceTier: PriceTier;
  customerId: string | null;
  cartDiscount: Discount | null;
  items: CartItem[];
  totalAmount: number;
}

export interface DocumentLineItem {
  lineId: string;
  productId: string;
  sku: string;
  name: string;
  categoryId?: string;
  unit: Product['unit'];
  isWeighed: boolean;
  quantity: number; // total base units (already multiplied by packMultiplier for sales/GRN)
  packMultiplier?: number;
  packLabel?: string;
  scannedBarcode?: string;
  variantId?: string;
  variantLabel?: string;
  mrp: number;
  retailPrice: number;
  wholesalePrice: number;
  vipPrice: number;
  costPrice: number;
  unitPrice: number;
  priceBeforeTax?: number;
  taxRate: number;
  discount: Discount | null;
  grossSubtotal: number;
  mrpSubtotal: number;
  promoDiscountAmount: number;
  promoLabel?: string;
  discountAmount: number;
  netBeforeTax: number;
  taxAmount: number;
  lineTotal: number;
  lineCost: number;
  batchNumber?: string;
  manufactureDate?: string;
  expiryDate?: string;
  restockUndamaged?: boolean;
  expectedQty?: number; // for 300 Inventory Count
  countedQty?: number; // for 300 Inventory Count
}

export type InvoicePaymentSplitMethod =
  | 'cash'
  | 'card'
  | 'easypaisa_jazzcash'
  | 'bank'
  | 'udhar';

export interface InvoicePaymentSplit {
  method: InvoicePaymentSplitMethod;
  amount: number;
}

export interface AroniumDocument {
  id: string;
  documentNumber: string; // e.g. 26-100-000001, 200-00001, 220-00001
  receiptNumber: string; // alias equal to documentNumber
  externalDocument?: string; // Supplier invoice / external ref #
  type: DocumentType;
  status: 'completed' | 'voided' | 'draft';
  paidStatus?: PaidStatus;
  createdAt: string;
  dueDate?: string; // YYYY-MM-DD due date for supplier khata
  stockDate?: string; // ISO timestamp for stock movement posting
  branchId: string;
  branchName: string;
  registerId: string;
  registerName: string;
  cashierId: string;
  cashierName: string;
  customerId: string | null;
  customerName: string | null;
  entityId?: string | null;
  entityName?: string | null;
  relatedDocumentNumber?: string;
  priceTier: PriceTier;
  taxExempt?: boolean;
  items: DocumentLineItem[];
  mrpTotal: number;
  subtotal: number;
  itemDiscountsTotal: number;
  promoDiscountsTotal: number;
  cartDiscount: Discount | null;
  discountTiming?: 'before_tax' | 'after_tax';
  cartDiscountAmount: number;
  totalSavings: number;
  taxTotal: number;
  grandTotal: number;
  totalCost: number;
  grossProfit: number;
  payments: PaymentSplit[];
  paymentSplits?: InvoicePaymentSplit[];
  totalPaid: number;
  changeDue: number;
  voidedBy?: string;
  approvedBy?: string;
  internalNote?: string;
  note?: string;
}

// Backwards-compatible alias
export type SaleTransaction = AroniumDocument;

export interface CashMovement {
  id: string;
  type: 'cash_in' | 'cash_out';
  amount: number;
  reason: string;
  note?: string;
  createdAt: string;
  branchId: string;
  registerId: string;
  cashierId: string;
  cashierName: string;
}

export type ExpenseCategory =
  | 'employee_salary'
  | 'shop_rent'
  | 'godam_rent'
  | 'utilities'
  | 'maintenance'
  | 'transport'
  | 'misc'
  | 'other';

export type ExpensePaymentMethod =
  | 'cash'
  | 'bank_transfer'
  | 'easypaisa_jazzcash'
  | 'cheque';

export interface ExpenseRecord {
  id: string;
  category: ExpenseCategory;
  title: string;
  amount: number;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM, e.g. '2026-12'
  paymentMethod: ExpensePaymentMethod;
  staffId?: string;
  staffName?: string;
  branchId?: string;
  referenceNo?: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ZReportSummary {
  openingFloat: number;
  completedSalesCount: number;
  refundsCount: number;
  refundsTotal: number;
  voidedOrdersCount: number;
  grossSales: number;
  totalDiscounts: number;
  taxCollected: number;
  netSales: number;
  totalCost: number;
  grossProfit: number;
  profitMarginPercent: number;
  cashSales: number;
  cardSales: number;
  mobileSales: number;
  creditSales: number;
  loyaltySales: number;
  otherSales: number;
  cashRefunds: number;
  cashInTotal: number;
  cashOutTotal: number;
  expectedCashInDrawer: number;
  averageBasket: number;
  categoryBreakdown: Array<{
    categoryId: string;
    categoryName: string;
    quantity: number;
    revenue: number;
  }>;
}

export interface ZReportArchive {
  id: string;
  shiftNumber: string;
  branchId: string;
  branchName: string;
  registerId: string;
  registerName: string;
  openedAt: string;
  closedAt: string;
  closedBy: string;
  summary: ZReportSummary;
  expectedCash?: number;
  countedCash: number;
  variance: number;
  cashVariance?: number;
  nextOpeningFloat: number;
}

export interface CustomPaymentMethod {
  id: string;
  code: string;
  name: string;
  enabled: boolean;
  isBuiltIn?: boolean;
  requiresCustomer?: boolean;
}

export type ReceiptPaperSize = '58mm' | '80mm' | 'a4';

export interface ReceiptMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface StoreSettings {
  id: string;
  companyName: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  taxNumber: string;
  currencyCode?: string;
  currencySymbol: string;
  logoDataUrl?: string;
  showLogoOnReceipt?: boolean;
  loyaltyEarnRate: number; // points earned per 1 currency unit spent
  loyaltyPointValue: number; // discount per 1 point redeemed (e.g. 0.05 = 20 pts = 1.00)
  receiptHeader: string;
  receiptFooter: string;
  showMrpSavings: boolean;
  showReceiptBarcode: boolean;
  weightBarcodePrefixWeight: string; // default '20'
  weightBarcodePrefixPrice: string; // default '21'
  customPaymentMethods: CustomPaymentMethod[];
  receiptPrinterId?: string;
  receiptPrinterName?: string;
  receiptPaperSize?: ReceiptPaperSize;
  receiptMargins?: ReceiptMargins;
  barcodePrinterId?: string;
  barcodePrinterName?: string;
  invoicePrinterId?: string;
  invoicePrinterName?: string;
  autoPrintReceipt?: boolean;
  printerBridgeUrl?: string;
  blindCloseEnabled?: boolean;
}

export type AuditLogAction =
  | 'void_sale'
  | 'manual_discount'
  | 'price_change'
  | 'delete_product'
  | 'delete_expense'
  | 'blind_shift_close';

export interface AuditLogEntry {
  id: string;
  action: AuditLogAction;
  detail: string;
  amount?: number;
  staffId: string;
  staffName: string;
  role: string;
  branchId?: string;
  createdAt: string;
}
