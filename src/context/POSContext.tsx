import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  LICENSE_INTERNET_REQUIRED_MESSAGE,
  MASTER_SHOPS_COLLECTION,
  bootstrapShopDataInClientDb,
  checkOfflineLicensePolicy,
  createPOSDataProvider,
  deductShopAICreditsInMaster,
  deleteArchivedDocumentsFromClientDb,
  deleteExpenseFromClientDb,
  disconnectClientFirebase,
  generateUniqueShopCode,
  getActiveClientProjectId,
  getClientDb,
  getSavedClientBinding,
  increaseShopAIQuotaInMaster,
  initClientFirebase,
  isClientFirebaseConnected,
  isMasterFirebaseConfigured,
  isShopTrialExpired,
  logMasterLicenseEvent,
  masterDb,
  masterFirebaseConfig,
  normalizeShopCode,
  removeDeviceFromShop,
  resetShopAIMonthlyQuotaInMaster,
  restoreBackupToClientDb,
  reverifySavedTerminalLicense,
  saveAttendanceToClientDb,
  saveAuditLogToClientDb,
  saveClientBinding,
  saveExpenseToClientDb,
  signInAdminWithEmail,
  signOutAdmin,
  subscribeMasterLicenseLogs,
  subscribeMasterShops,
  subscribeToMasterShop,
  unbindClientTerminal,
  updateShopAIApiKeyOverrideInMaster,
  updateShopAIConfigInMaster,
  upsertMasterShop,
  verifyAndRegisterTerminalDevice,
  type POSDataProvider,
} from '../lib/firebase';
import { SEED_BRANCHES, SEED_SETTINGS, SEED_STORES } from '../data/seedData';
import type {
  AIAgentAction,
  AIConfig,
  ActiveView,
  AroniumDocument,
  AttendanceRecord,
  AuditLogAction,
  AuditLogEntry,
  Branch,
  CartItem,
  CartTotals,
  CashMovement,
  CatalogViewMode,
  Category,
  ClientFirebaseConfig,
  ComboItem,
  CreditLedgerEntry,
  Customer,
  Discount,
  DocumentLineItem,
  Entity,
  ExpenseCategory,
  ExpensePaymentMethod,
  ExpenseRecord,
  HeldOrder,
  InvoicePaymentSplit,
  LicenseAuditLog,
  LicenseStatus,
  ManagementModuleId,
  PaymentMethod,
  PaymentSplit,
  PriceTier,
  Product,
  ProductBatch,
  ProductVariant,
  Promotion,
  RegisterTerminal,
  SaleTransaction,
  ShopQuotas,
  StaffMember,
  StoreSettings,
  StoreTenant,
  SyncStatus,
  ZReportArchive,
} from '../types/pos';
import {
  DEFAULT_CURRENCY_CODE,
  DEFAULT_CURRENCY_SYMBOL,
  SUPER_ADMIN_CREDENTIALS,
  authenticateAccountByEmailPassword,
  authenticateStaffByPin,
  calculateCartTotals,
  calculatePaymentSummary,
  computeComboAvailableStock,
  computeComboEconomics,
  computeZReport,
  deriveTerminalShortCode,
  formatMoney,
  formatQuantity,
  generateInternalEan13,
  generateUniqueDocumentId,
  getDefaultPermissionsForRole,
  getStoreQuotaUsage,
  isAuthorizedSuperAdminUser,
  isUuid,
  prefixDocumentNumber,
  prepareStaffMemberForStorage,
  resolveScannedInput,
  roundMoney,
  roundWeight,
  setActiveCurrencySymbol,
  setActiveTerminalPrefix,
  stripTerminalPrefix,
  validateBranchCreationQuota,
  validateCashierCounterBinding,
  validateCashierCreationQuota,
  validateCashierDeviceLogin,
  validateCounterCreationQuota,
  type StoreQuotaUsage,
} from '../utils/posEngine';
import {
  computeDocumentPaymentStatus,
  computeStockDeltasForDocumentChange,
  formatAroniumDocumentNumber,
  getNextYearlyDocumentSequence,
} from '../utils/documentsEngine';
import {
  applyCustomerUdharPaymentToDocuments,
  computeCustomerSaleUdharStatus,
  getTodayIsoDate,
} from '../utils/udharEngine';
import {
  AI_DISPLAY_NAME,
  getCurrentQuotaMonth,
  normalizeAIConfig,
} from '../utils/aiImportEngine';

const DEVICE_STORAGE_KEY = 'grafino_pos_device_id';

function getCurrentDeviceId(): string {
  if (typeof window === 'undefined') return 'DEV-SERVER';
  try {
    let existing = window.localStorage.getItem(DEVICE_STORAGE_KEY);
    if (!existing) {
      const token = Math.random().toString(36).slice(2, 8).toUpperCase();
      existing = `DEV-${token}`;
      window.localStorage.setItem(DEVICE_STORAGE_KEY, existing);
    }
    return existing;
  } catch {
    return 'DEV-LOCAL1';
  }
}

function getDeviceLabel(deviceId: string): string {
  if (typeof navigator === 'undefined') return `POS Terminal · ${deviceId}`;
  const ua = navigator.userAgent || '';
  const browser = ua.includes('Edg')
    ? 'Edge'
    : ua.includes('Chrome')
      ? 'Chrome'
      : ua.includes('Firefox')
        ? 'Firefox'
        : ua.includes('Safari')
          ? 'Safari'
          : 'Terminal';
  return `${browser} POS · ${deviceId}`;
}

export type AuthStage = 'login' | 'terminal-setup' | 'pin-lock' | 'ready';

export interface ToastNotice {
  id: string;
  tone: 'success' | 'warning' | 'error' | 'info';
  message: string;
}

export interface FullShopBackupData {
  exportedAt: string;
  shopCode: string;
  shopName: string;
  products: Product[];
  productBatches: ProductBatch[];
  categories: Category[];
  entities: Entity[];
  documents: AroniumDocument[];
  expenses: ExpenseRecord[];
  staff: StaffMember[];
  branches: Branch[];
  zReports: ZReportArchive[];
  cashMovements: CashMovement[];
  promotions: Promotion[];
  settings: StoreSettings;
}

export type ParsedBackupType = 'full_backup' | 'archived_invoices';

export interface ParsedBackupCounts {
  products: number;
  productBatches: number;
  categories: number;
  entities: number;
  documents: number;
  expenses: number;
  staff: number;
  branches: number;
  zReports: number;
  cashMovements: number;
  promotions: number;
  settings: number;
}

export interface ParsedBackupResult {
  type: ParsedBackupType;
  exportedAt?: string;
  shopCode?: string;
  shopName?: string;
  counts: ParsedBackupCounts;
  totalRecords: number;
  payload: Record<string, Array<Record<string, unknown>>>;
}

function asObjectArray(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === 'object' && !Array.isArray(item)
  );
}

function createEmptyBackupCounts(overrides: Partial<ParsedBackupCounts> = {}): ParsedBackupCounts {
  return {
    products: 0,
    productBatches: 0,
    categories: 0,
    entities: 0,
    documents: 0,
    expenses: 0,
    staff: 0,
    branches: 0,
    zReports: 0,
    cashMovements: 0,
    promotions: 0,
    settings: 0,
    ...overrides,
  };
}

export function parseBackupJsonFile(rawText: string): ParsedBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON file. Please select a valid Grafino POS backup (.json) file.');
  }

  // 1. Bare array of invoices / documents
  if (Array.isArray(parsed)) {
    const bareDocs = asObjectArray(parsed);
    if (bareDocs.length === 0) {
      throw new Error('This JSON file does not contain any restorable Grafino POS records.');
    }
    const counts = createEmptyBackupCounts({ documents: bareDocs.length });
    return {
      type: 'archived_invoices',
      counts,
      totalRecords: bareDocs.length,
      payload: { documents: bareDocs },
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Unsupported backup format. Expected a Grafino POS JSON backup object.');
  }

  const obj = parsed as Record<string, unknown>;
  const shopCode =
    typeof obj.shopCode === 'string' && obj.shopCode.trim()
      ? obj.shopCode.trim().toUpperCase()
      : undefined;
  const shopName =
    typeof obj.shopName === 'string' && obj.shopName.trim() ? obj.shopName.trim() : undefined;

  // 2. Archived invoice exports shaped like:
  //    { archivedAt, shopCode, shopName, olderThanMonths, archivedCount, invoices: [...] }
  if (Array.isArray(obj.invoices)) {
    const archivedInvoices = asObjectArray(obj.invoices);
    if (archivedInvoices.length === 0) {
      throw new Error('This JSON file does not contain any restorable Grafino POS records.');
    }
    const exportedAt =
      typeof obj.archivedAt === 'string' && obj.archivedAt.trim()
        ? obj.archivedAt.trim()
        : typeof obj.exportedAt === 'string' && obj.exportedAt.trim()
          ? obj.exportedAt.trim()
          : undefined;
    const counts = createEmptyBackupCounts({ documents: archivedInvoices.length });
    return {
      type: 'archived_invoices',
      ...(exportedAt ? { exportedAt } : {}),
      ...(shopCode ? { shopCode } : {}),
      ...(shopName ? { shopName } : {}),
      counts,
      totalRecords: archivedInvoices.length,
      payload: { documents: archivedInvoices },
    };
  }

  const exportedAt =
    typeof obj.exportedAt === 'string' && obj.exportedAt.trim()
      ? obj.exportedAt.trim()
      : typeof obj.archivedAt === 'string' && obj.archivedAt.trim()
        ? obj.archivedAt.trim()
        : undefined;

  const productsArr = asObjectArray(obj.products);
  const batchesArr = asObjectArray(obj.productBatches ?? obj.product_batches);
  const categoriesArr = asObjectArray(obj.categories);
  const entitiesArr = asObjectArray(obj.entities);
  const documentsArr = asObjectArray(obj.documents);
  const expensesArr = asObjectArray(obj.expenses);
  const staffArr = asObjectArray(obj.staff);
  const branchesArr = asObjectArray(obj.branches);
  const zReportsArr = asObjectArray(obj.zReports ?? obj.z_reports);
  const cashMovementsArr = asObjectArray(obj.cashMovements ?? obj.cash_movements);
  const promotionsArr = asObjectArray(obj.promotions);

  let settingsArr: Array<Record<string, unknown>> = [];
  if (Array.isArray(obj.settings)) {
    settingsArr = asObjectArray(obj.settings);
  } else if (obj.settings && typeof obj.settings === 'object') {
    settingsArr = [obj.settings as Record<string, unknown>];
  }

  const hasNonDocumentKeys =
    productsArr.length > 0 ||
    batchesArr.length > 0 ||
    categoriesArr.length > 0 ||
    entitiesArr.length > 0 ||
    expensesArr.length > 0 ||
    staffArr.length > 0 ||
    branchesArr.length > 0 ||
    zReportsArr.length > 0 ||
    cashMovementsArr.length > 0 ||
    promotionsArr.length > 0 ||
    settingsArr.length > 0;

  const isArchivedInvoicesOnly = documentsArr.length > 0 && !hasNonDocumentKeys;

  const payload: Record<string, Array<Record<string, unknown>>> = {};
  if (productsArr.length > 0) payload.products = productsArr;
  if (batchesArr.length > 0) payload.productBatches = batchesArr;
  if (categoriesArr.length > 0) payload.categories = categoriesArr;
  if (entitiesArr.length > 0) payload.entities = entitiesArr;
  if (documentsArr.length > 0) payload.documents = documentsArr;
  if (expensesArr.length > 0) payload.expenses = expensesArr;
  if (staffArr.length > 0) payload.staff = staffArr;
  if (branchesArr.length > 0) payload.branches = branchesArr;
  if (zReportsArr.length > 0) payload.z_reports = zReportsArr;
  if (cashMovementsArr.length > 0) payload.cash_movements = cashMovementsArr;
  if (promotionsArr.length > 0) payload.promotions = promotionsArr;
  if (settingsArr.length > 0) payload.settings = settingsArr;

  const counts = createEmptyBackupCounts({
    products: productsArr.length,
    productBatches: batchesArr.length,
    categories: categoriesArr.length,
    entities: entitiesArr.length,
    documents: documentsArr.length,
    expenses: expensesArr.length,
    staff: staffArr.length,
    branches: branchesArr.length,
    zReports: zReportsArr.length,
    cashMovements: cashMovementsArr.length,
    promotions: promotionsArr.length,
    settings: settingsArr.length,
  });

  const totalRecords =
    counts.products +
    counts.productBatches +
    counts.categories +
    counts.entities +
    counts.documents +
    counts.expenses +
    counts.staff +
    counts.branches +
    counts.zReports +
    counts.cashMovements +
    counts.promotions +
    counts.settings;

  if (totalRecords === 0) {
    throw new Error('This JSON file does not contain any restorable Grafino POS records.');
  }

  return {
    type: isArchivedInvoicesOnly ? 'archived_invoices' : 'full_backup',
    ...(exportedAt ? { exportedAt } : {}),
    ...(shopCode ? { shopCode } : {}),
    ...(shopName ? { shopName } : {}),
    counts,
    totalRecords,
    payload,
  };
}

function resolveShopPlanQuotas(store?: StoreTenant | null): {
  planName: string;
  maxOwners: number;
  maxCashiers: number;
  maxDevices: number;
  maxStorageMB: number;
} {
  const planName =
    typeof store?.planName === 'string' && store.planName.trim()
      ? store.planName.trim()
      : 'Starter';
  const maxOwners =
    typeof store?.maxOwners === 'number' && Number.isFinite(store.maxOwners) && store.maxOwners >= 1
      ? Math.floor(store.maxOwners)
      : 1;
  const maxCashiers =
    typeof store?.maxCashiers === 'number' &&
    Number.isFinite(store.maxCashiers) &&
    store.maxCashiers >= 0
      ? Math.floor(store.maxCashiers)
      : 2;
  const maxDevices =
    typeof store?.maxDevices === 'number' &&
    Number.isFinite(store.maxDevices) &&
    store.maxDevices >= 1
      ? Math.floor(store.maxDevices)
      : 3;
  const maxStorageMB =
    typeof store?.maxStorageMB === 'number' &&
    Number.isFinite(store.maxStorageMB) &&
    store.maxStorageMB >= 1
      ? Math.floor(store.maxStorageMB)
      : 500;
  return { planName, maxOwners, maxCashiers, maxDevices, maxStorageMB };
}

interface POSContextValue {
  // Session & Navigation
  authStage: AuthStage;
  isDemoMode: boolean;
  isSuperAdmin: boolean;
  adminEmail: string | null;
  stores: StoreTenant[];
  activeStore: StoreTenant;
  allBranches: Branch[];
  branches: Branch[];
  activeStoreQuota: StoreQuotaUsage;
  shopQuotas: ShopQuotas;
  currentDeviceId: string;
  currentDeviceLabel: string;
  activeBranch: Branch;
  activeRegister: RegisterTerminal;
  activeCashier: StaffMember | null;
  activeView: ActiveView;
  setActiveView: (view: ActiveView) => void;
  activeManagementModule: ManagementModuleId;
  setActiveManagementModule: (mod: ManagementModuleId) => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  catalogViewMode: CatalogViewMode;
  setCatalogViewMode: (mode: CatalogViewMode) => void;
  syncStatus: SyncStatus;
  isOnline: boolean;
  shiftStartedAt: string;
  openingFloat: number;

  // Dual-Firebase & Licensing State
  masterProjectId: string;
  boundShopCode: string | null;
  boundShop: StoreTenant | null;
  clientProjectId: string | null;
  licenseLockReason: string | null;
  licenseVerifying: boolean;
  licenseLogs: LicenseAuditLog[];

  // Quick Overlay Modals accessible from POS menu
  quickReturnModalOpen: boolean;
  setQuickReturnModalOpen: (open: boolean) => void;
  cashInOutModalOpen: boolean;
  setCashInOutModalOpen: (open: boolean) => void;
  zReportModalOpen: boolean;
  setZReportModalOpen: (open: boolean) => void;

  // Auth, Terminal Shop Binding & Super Admin Actions
  loginWithFirebase: (email: string, password: string) => Promise<void>;
  loginWithCredentials: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  bindTerminalWithShopCode: (
    shopCode: string
  ) => Promise<{ ok: boolean; error?: string; shop?: StoreTenant; trialExpired?: boolean }>;
  unbindTerminalShop: () => Promise<void>;
  recheckTerminalLicense: () => Promise<{ ok: boolean; locked?: boolean; reason?: string }>;
  openShopCodeSetup: () => void;
  enterDemoMode: () => void;
  enterSuperAdminDemo: () => void;
  createStoreWithOwner: (params: {
    name: string;
    code: string;
    address: string;
    phone: string;
    taxNumber: string;
    ownerName: string;
    ownerEmail: string;
    ownerPassword: string;
    ownerPin?: string;
    planName?: string;
    maxBranches: number;
    maxOwners?: number;
    maxCashiers: number;
    maxDevices?: number;
    maxStorageMB?: number;
    licenseStatus?: LicenseStatus;
    trialEndsAt?: string;
    supportWhatsApp?: string;
    clientFirebaseConfig?: ClientFirebaseConfig | null;
  }) => Promise<{ ok: boolean; error?: string; store?: StoreTenant; owner?: StaffMember }>;
  toggleStoreStatus: (storeId: string) => Promise<void>;
  updateStoreOwnerCredentials: (
    storeId: string,
    ownerName: string,
    ownerEmail: string,
    ownerPassword: string
  ) => Promise<void>;
  updateStoreQuotas: (
    storeId: string,
    maxBranches: number,
    maxCashiers: number
  ) => Promise<void>;
  updateStoreLicenseAndFirebase: (
    storeId: string,
    updates: {
      ownerName?: string;
      ownerEmail?: string;
      ownerPassword?: string;
      planName?: string;
      maxBranches?: number;
      maxOwners?: number;
      maxCashiers?: number;
      maxDevices?: number;
      maxStorageMB?: number;
      licenseStatus?: LicenseStatus;
      trialEndsAt?: string | null;
      supportWhatsApp?: string;
      clientFirebaseConfig?: ClientFirebaseConfig | null;
      aiConfig?: AIConfig;
    }
  ) => Promise<void>;
  aiConfig: AIConfig;
  updateStoreAIConfig: (storeId: string, nextConfig: AIConfig) => Promise<void>;
  resetStoreAIMonthlyUsage: (storeId: string) => Promise<void>;
  increaseStoreAIQuota: (
    storeId: string,
    params: { creditsToAdd: number; resetUsedCredits: boolean; note?: string }
  ) => Promise<{ ok: boolean; newMonthlyLimit?: number; error?: string }>;
  deductActiveShopAICredits: () => Promise<void>;
  updateTerminalAIApiKey: (newApiKey: string) => Promise<{ ok: boolean; error?: string }>;
  manageShopDevice: (
    storeId: string,
    deviceId: string,
    action: 'block' | 'unblock' | 'remove'
  ) => Promise<void>;
  createStoreBranch: (params: {
    name: string;
    code?: string;
    address: string;
    phone: string;
    taxNumber: string;
    registerCount?: number;
  }) => Promise<{ ok: boolean; error?: string; branch?: Branch }>;
  deleteStoreBranch: (branchId: string) => Promise<{ ok: boolean; error?: string }>;
  addCounterToBranch: (
    branchId: string,
    name?: string,
    code?: string
  ) => Promise<{ ok: boolean; error?: string; register?: RegisterTerminal }>;
  removeCounterFromBranch: (
    branchId: string,
    registerId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  resetCashierDeviceLock: (staffId: string) => Promise<void>;
  enterStoreAsSuperAdmin: (storeId: string) => Promise<void>;
  selectTerminal: (branchId: string, registerId: string, openingFloatAmount: number) => void;
  unlockWithPin: (pin: string) => Promise<{ ok: boolean; error?: string; staff?: StaffMember }>;
  lockTerminal: () => void;
  logoutCompletely: () => Promise<void>;

  // Core Data Collections
  products: Product[];
  productBatches: ProductBatch[];
  categories: Category[];
  entities: Entity[];
  customers: Customer[]; // derived entities where isCustomer === true
  suppliers: Entity[]; // derived entities where isSupplier === true
  staff: StaffMember[]; // store-scoped staff for active store
  allStaff: StaffMember[]; // platform-wide staff registry for Super Admin
  heldOrders: HeldOrder[];
  documents: AroniumDocument[];
  sales: SaleTransaction[]; // derived documents where type === '200'
  cashMovements: CashMovement[];
  expenses: ExpenseRecord[];
  auditLogs: AuditLogEntry[];
  attendanceRecords: AttendanceRecord[];
  promotions: Promotion[];
  zReportHistory: ZReportArchive[];
  settings: StoreSettings;
  markStaffCheckIn: (member: StaffMember) => Promise<AttendanceRecord | null>;
  markStaffCheckOut: (staffId: string) => Promise<AttendanceRecord | null>;
  postStaffSalaryToExpense: (
    staffId: string,
    monthKey: string,
    amount: number,
    paymentMethod: ExpensePaymentMethod
  ) => Promise<{ ok: boolean; message: string; expense?: ExpenseRecord }>;
  logAuditEvent: (entry: {
    action: AuditLogAction;
    detail: string;
    amount?: number;
    staffId?: string;
    staffName?: string;
    role?: string;
    branchId?: string;
  }) => Promise<AuditLogEntry>;

  // Cart State
  cartItems: CartItem[];
  selectedLineId: string | null;
  setSelectedLineId: (lineId: string | null) => void;
  cartDiscount: Discount | null;
  priceTier: PriceTier;
  setPriceTier: (tier: PriceTier) => void;
  taxExempt: boolean;
  setTaxExempt: (exempt: boolean) => void;
  attachedCustomerId: string | null;
  attachedCustomer: Customer | null;
  cartTotals: CartTotals;

  // Cart & Atomic Document Actions
  pendingVariantProduct: Product | null;
  setPendingVariantProduct: (product: Product | null) => void;
  addProductToCart: (
    product: Product,
    quantity?: number,
    scannedBarcode?: string,
    packLabel?: string,
    packMultiplier?: number,
    variant?: ProductVariant
  ) => void;
  scanBarcode: (rawInput: string) => { ok: boolean; message: string; product?: Product };
  updateLineQuantity: (lineId: string, quantity: number) => void;
  incrementLine: (lineId: string, delta: number) => void;
  removeLine: (lineId: string) => void;
  applyItemDiscount: (lineId: string, discount: Discount | null) => void;
  applyCartDiscount: (discount: Discount | null) => void;
  attachCustomer: (customerId: string | null) => void;
  holdCurrentOrder: (referenceName: string, note?: string) => Promise<void>;
  resumeHeldOrder: (heldOrderId: string) => Promise<void>;
  deleteHeldOrder: (heldOrderId: string) => Promise<void>;
  voidCurrentOrder: (supervisor: StaffMember, reason?: string) => Promise<void>;
  completeSale: (
    payments: PaymentSplit[],
    overrideTaxExempt?: boolean,
    options?: {
      dueDate?: string;
      promiseNote?: string;
      customerOverride?: Entity | null;
      paymentSplits?: InvoicePaymentSplit[];
    }
  ) => Promise<AroniumDocument>;
  createRefundDocument: (params: {
    originalSale: AroniumDocument;
    returnedLines: Array<{
      line: DocumentLineItem;
      returnQty: number;
      restockUndamaged: boolean;
    }>;
    refundMethod: PaymentMethod;
    supervisor: StaffMember;
    reason?: string;
  }) => Promise<AroniumDocument>;
  createPurchaseGRN: (params: {
    supplierId: string | null;
    supplierName: string | null;
    note?: string;
    lines: Array<{
      product: Product;
      quantity: number;
      costPrice: number;
      batchNumber: string;
      expiryDate: string;
    }>;
  }) => Promise<AroniumDocument>;
  createInventoryCount: (params: {
    note?: string;
    counts: Array<{ product: Product; countedQty: number }>;
  }) => Promise<AroniumDocument>;
  createLossDamage: (params: {
    note?: string;
    entries: Array<{ product: Product; quantity: number }>;
  }) => Promise<AroniumDocument>;
  saveManagedDocument: (
    doc: AroniumDocument,
    previousDoc?: AroniumDocument | null
  ) => Promise<AroniumDocument>;
  deleteManagedDocument: (doc: AroniumDocument) => Promise<void>;
  clearCart: () => void;

  // Cash Drawer & Shift
  recordCashMovement: (
    type: 'cash_in' | 'cash_out',
    amount: number,
    reason: string,
    note?: string
  ) => Promise<void>;
  addExpense: (
    data: Omit<ExpenseRecord, 'id' | 'monthKey' | 'createdBy' | 'createdAt' | 'updatedAt'> & {
      monthKey?: string;
      createdBy?: string;
    }
  ) => Promise<ExpenseRecord | null>;
  updateExpense: (
    id: string,
    data: Partial<Omit<ExpenseRecord, 'id' | 'createdAt'>>
  ) => Promise<ExpenseRecord | null>;
  deleteExpense: (id: string) => Promise<void>;
  triggerOpenCashDrawer: () => void;
  zReport: ReturnType<typeof computeZReport>;
  closeShiftAndStartNew: (nextFloat: number, countedCash?: number) => Promise<ZReportArchive>;

  // Back-Office CRUD
  saveProduct: (product: Product) => Promise<void>;
  bulkImportProducts: (items: Product[]) => Promise<number>;
  deleteProduct: (id: string) => Promise<void>;
  saveBatch: (batch: ProductBatch) => Promise<void>;
  applyBatchClearance: (batch: ProductBatch, discountPercent: number) => Promise<void>;
  saveCategory: (category: Category) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  saveEntity: (entity: Entity) => Promise<void>;
  bulkImportEntities: (items: Entity[]) => Promise<number>;
  deleteEntity: (id: string) => Promise<void>;
  receiveCreditPayment: (
    entityId: string,
    amount: number,
    method: PaymentMethod,
    note?: string,
    options?: {
      targetDocumentId?: string | null;
      nextPromiseDate?: string | null;
      reference?: string;
    }
  ) => Promise<void>;
  saveCustomer: (customer: Customer) => Promise<void>;
  deleteCustomer: (id: string) => Promise<void>;
  savePromotion: (promo: Promotion) => Promise<void>;
  deletePromotion: (id: string) => Promise<void>;
  executeAIAgentAction: (action: AIAgentAction) => Promise<{ ok: boolean; message: string }>;
  saveStaffMember: (member: StaffMember) => Promise<{ ok: boolean; error?: string }>;
  resetStaffPassword: (
    staffId: string,
    newPassword: string,
    newPin?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteStaffMember: (id: string) => Promise<void>;
  saveBranch: (branch: Branch) => Promise<void>;
  saveSettings: (settings: StoreSettings) => Promise<void>;
  exportFullShopBackup: () => FullShopBackupData;
  getArchivablePaidInvoices: (olderThanMonths: number) => AroniumDocument[];
  archiveOldPaidInvoices: (
    olderThanMonths: number
  ) => Promise<{ archivedCount: number; archivedDocs: AroniumDocument[] }>;
  restoreShopBackup: (
    parsedBackup: ParsedBackupResult,
    onProgress?: (done: number, total: number) => void
  ) => Promise<{ restoredCount: number }>;
  seedDemoToFirestore: () => Promise<void>;
  resetDemoCatalog: () => void;

  // Notifications
  toast: ToastNotice | null;
  showToast: (tone: ToastNotice['tone'], message: string) => void;
  dismissToast: () => void;
}

const POSContext = createContext<POSContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}-${generateUniqueDocumentId()}`;
}

function getAutostartFlag(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

export const POSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const autostart = useMemo(() => getAutostartFlag(), []);
  const [currentDeviceId, setCurrentDeviceId] = useState<string>(() => getCurrentDeviceId());
  const currentDeviceLabel = useMemo(() => getDeviceLabel(currentDeviceId), [currentDeviceId]);

  const [authStage, setAuthStage] = useState<AuthStage>(autostart ? 'ready' : 'login');
  const [isDemoMode, setIsDemoMode] = useState<boolean>(true);
  const [isSuperAdmin, setIsSuperAdmin] = useState<boolean>(false);
  const [adminEmail, setAdminEmail] = useState<string | null>(
    autostart ? 'owner@grafinopos.com' : null
  );

  // Dual-Firebase Binding & Licensing state
  const masterProjectId = masterFirebaseConfig.projectId || 'grafinopos';
  const [boundShopCode, setBoundShopCode] = useState<string | null>(() => {
    const saved = getSavedClientBinding();
    return saved?.shopCode ?? null;
  });
  const [boundShop, setBoundShop] = useState<StoreTenant | null>(() => {
    const saved = getSavedClientBinding();
    return saved?.shopMeta ?? null;
  });
  const [clientProjectId, setClientProjectId] = useState<string | null>(
    () => getActiveClientProjectId() ?? getSavedClientBinding()?.clientConfig?.projectId ?? null
  );
  const [clientDbVersion, setClientDbVersion] = useState<number>(0);
  const [licenseLockReason, setLicenseLockReason] = useState<string | null>(null);
  const [licenseVerifying, setLicenseVerifying] = useState<boolean>(false);
  const [licenseLogs, setLicenseLogs] = useState<LicenseAuditLog[]>([]);

  const [stores, setStores] = useState<StoreTenant[]>(SEED_STORES);
  const [activeStoreId, setActiveStoreId] = useState<string>(
    () => getSavedClientBinding()?.shopMeta?.id ?? SEED_STORES[0].id
  );
  const [activeBranchId, setActiveBranchId] = useState<string>(SEED_BRANCHES[0].id);
  const [activeRegisterId, setActiveRegisterId] = useState<string>(
    SEED_BRANCHES[0].registers[0].id
  );
  const [openingFloat, setOpeningFloat] = useState<number>(250);
  const [shiftStartedAt, setShiftStartedAt] = useState<string>(() => {
    const start = new Date();
    start.setHours(8, 0, 0, 0);
    return start.toISOString();
  });

  const [activeCashier, setActiveCashier] = useState<StaffMember | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>('register');
  const [activeManagementModule, setActiveManagementModule] =
    useState<ManagementModuleId>('dashboard');
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [catalogViewMode, setCatalogViewMode] = useState<CatalogViewMode>('grid');

  // POS Quick Modals
  const [quickReturnModalOpen, setQuickReturnModalOpen] = useState(false);
  const [cashInOutModalOpen, setCashInOutModalOpen] = useState(false);
  const [zReportModalOpen, setZReportModalOpen] = useState(false);

  // Connectivity & Sync state
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [hasPendingWrites, setHasPendingWrites] = useState<boolean>(false);

  // Collections
  const [products, setProducts] = useState<Product[]>([]);
  const [productBatches, setProductBatches] = useState<ProductBatch[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [allStaff, setAllStaff] = useState<StaffMember[]>([]);
  const [heldOrders, setHeldOrders] = useState<HeldOrder[]>([]);
  const [documents, setDocuments] = useState<AroniumDocument[]>([]);
  const [cashMovements, setCashMovements] = useState<CashMovement[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [zReportHistory, setZReportHistory] = useState<ZReportArchive[]>([]);
  const [allBranches, setAllBranches] = useState<Branch[]>(SEED_BRANCHES);
  const [settings, setSettings] = useState<StoreSettings>(SEED_SETTINGS);
  // Keep global money formatters synced synchronously with active store settings
  setActiveCurrencySymbol(settings.currencySymbol || DEFAULT_CURRENCY_SYMBOL);

  // Active Cart State
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [cartDiscount, setCartDiscount] = useState<Discount | null>(null);
  const [priceTier, setPriceTier] = useState<PriceTier>('retail');
  const [taxExempt, setTaxExempt] = useState<boolean>(false);
  const [attachedCustomerId, setAttachedCustomerId] = useState<string | null>(null);
  const [pendingVariantProduct, setPendingVariantProduct] = useState<Product | null>(null);

  // Toast
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const showToast = useCallback((tone: ToastNotice['tone'], message: string) => {
    setToast({ id: makeId('toast'), tone, message });
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const duration = toast.tone === 'error' ? 8000 : 4000;
    const timer = window.setTimeout(() => setToast(null), duration);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Browser online/offline tracking
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Startup Hydration: Reconnect saved Client Firebase & enforce license / offline-grace / clock-rollback check
  useEffect(() => {
    let cancelled = false;
    const saved = getSavedClientBinding();
    if (!saved?.shopCode) return;

    const hydrateSavedTerminal = async () => {
      setLicenseVerifying(true);
      try {
        if (saved.clientConfig) {
          await initClientFirebase(saved.clientConfig, saved.shopCode, saved.shopMeta);
          if (cancelled) return;
          setIsDemoMode(false);
          setClientProjectId(saved.clientConfig.projectId);
          setClientDbVersion((v) => v + 1);
        }
        if (saved.shopMeta) {
          const meta = saved.shopMeta;
          setBoundShop(meta);
          setActiveStoreId(meta.id);
          setStores((prev) =>
            prev.some((s) => s.id === meta.id)
              ? prev.map((s) => (s.id === meta.id ? meta : s))
              : [meta, ...prev]
          );
        }
        if (!autostart) {
          setAuthStage((prev) => (prev === 'login' ? 'terminal-setup' : prev));
        }

        // Immediate local check for >3 days offline or system clock rollback before awaiting network
        const immediatePolicy = checkOfflineLicensePolicy();
        if (immediatePolicy.locked) {
          setLicenseLockReason(immediatePolicy.reason || LICENSE_INTERNET_REQUIRED_MESSAGE);
        } else if (saved.shopMeta && isShopTrialExpired(saved.shopMeta)) {
          setLicenseLockReason(
            `Your 7-Day Free Trial for "${saved.shopMeta.name}" (${saved.shopCode}) has ended. Contact Admin on WhatsApp to activate your full license.`
          );
        }

        // Re-verify license status & device lock live against Master Firebase
        const verify = await reverifySavedTerminalLicense(saved.shopCode, currentDeviceId);
        if (cancelled || !getSavedClientBinding()) return;

        if (verify.locked) {
          if (verify.shop) {
            setBoundShop(verify.shop);
            setActiveStoreId(verify.shop.id);
          }
          setLicenseLockReason(
            verify.reason || LICENSE_INTERNET_REQUIRED_MESSAGE
          );
          return;
        }

        if (verify.ok && !verify.offline && verify.shop) {
          const verifiedShop = verify.shop;
          setLicenseLockReason(null);
          setBoundShop(verifiedShop);
          setActiveStoreId(verifiedShop.id);
          setStores((prev) =>
            prev.some((s) => s.id === verifiedShop.id)
              ? prev.map((s) => (s.id === verifiedShop.id ? verifiedShop : s))
              : [verifiedShop, ...prev]
          );
          const remoteCfg = verify.shop.clientFirebaseConfig ?? null;
          if (
            remoteCfg &&
            (!saved.clientConfig ||
              remoteCfg.projectId !== saved.clientConfig.projectId ||
              remoteCfg.apiKey !== saved.clientConfig.apiKey)
          ) {
            await initClientFirebase(remoteCfg, saved.shopCode, verify.shop);
            if (cancelled) return;
            setIsDemoMode(false);
            setClientProjectId(remoteCfg.projectId);
            setClientDbVersion((v) => v + 1);
          } else {
            saveClientBinding(saved.shopCode, remoteCfg, verify.shop);
          }
        } else if (verify.ok && verify.offline) {
          if (saved.shopMeta && isShopTrialExpired(saved.shopMeta)) {
            setLicenseLockReason(
              `Your 7-Day Free Trial for "${saved.shopMeta.name}" (${saved.shopCode}) has ended. Contact Admin on WhatsApp to activate your full license.`
            );
          } else {
            setLicenseLockReason(null);
          }
        }
      } catch (err) {
        console.warn('Terminal startup hydration warning:', err);
        const fallbackPolicy = checkOfflineLicensePolicy();
        if (!cancelled && fallbackPolicy.locked) {
          setLicenseLockReason(fallbackPolicy.reason || LICENSE_INTERNET_REQUIRED_MESSAGE);
        }
      } finally {
        if (!cancelled) setLicenseVerifying(false);
      }
    };

    void hydrateSavedTerminal();
    return () => {
      cancelled = true;
    };
  }, [autostart, currentDeviceId]);

  // Periodic License Guard: every 30 minutes (and on network reconnect), enforce 3-day offline limit
  // and backwards clock detection, locking the POS until re-verified online against masterDb.
  useEffect(() => {
    if (!boundShopCode || isSuperAdmin) return;
    let cancelled = false;
    const THIRTY_MINUTES_MS = 30 * 60 * 1000;

    const runLicenseGuardCheck = async () => {
      const localPolicy = checkOfflineLicensePolicy();
      if (localPolicy.locked && !cancelled) {
        setLicenseLockReason(localPolicy.reason || LICENSE_INTERNET_REQUIRED_MESSAGE);
      }

      try {
        const verify = await reverifySavedTerminalLicense(boundShopCode, currentDeviceId);
        if (cancelled) return;

        if (verify.locked) {
          if (verify.shop) {
            setBoundShop(verify.shop);
          }
          setLicenseLockReason(verify.reason || LICENSE_INTERNET_REQUIRED_MESSAGE);
          return;
        }

        if (verify.ok && !verify.offline && verify.shop) {
          const verifiedShop = verify.shop;
          setLicenseLockReason(null);
          setBoundShop(verifiedShop);
          setStores((prev) =>
            prev.some((s) => s.id === verifiedShop.id)
              ? prev.map((s) => (s.id === verifiedShop.id ? verifiedShop : s))
              : [verifiedShop, ...prev]
          );
          const saved = getSavedClientBinding();
          if (saved && normalizeShopCode(saved.shopCode) === normalizeShopCode(boundShopCode)) {
            saveClientBinding(
              saved.shopCode,
              verifiedShop.clientFirebaseConfig ?? saved.clientConfig,
              verifiedShop
            );
          }
        } else if (verify.ok && verify.offline) {
          const postPolicy = checkOfflineLicensePolicy();
          if (postPolicy.locked) {
            setLicenseLockReason(postPolicy.reason || LICENSE_INTERNET_REQUIRED_MESSAGE);
          }
        }
      } catch {
        const postPolicy = checkOfflineLicensePolicy();
        if (!cancelled && postPolicy.locked) {
          setLicenseLockReason(postPolicy.reason || LICENSE_INTERNET_REQUIRED_MESSAGE);
        }
      }
    };

    const intervalId = window.setInterval(() => {
      void runLicenseGuardCheck();
    }, THIRTY_MINUTES_MS);

    const handleOnlineReconnect = () => {
      void runLicenseGuardCheck();
    };
    window.addEventListener('online', handleOnlineReconnect);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('online', handleOnlineReconnect);
    };
  }, [boundShopCode, currentDeviceId, isSuperAdmin]);

  // Master Firebase Subscriptions (ONLY shops/tenants & global licensing logs — NEVER operational POS data)
  useEffect(() => {
    const unsub = subscribeMasterShops((items) => {
      setStores(items);
    }, isMasterFirebaseConfigured && isSuperAdmin);
    return () => unsub();
  }, [isSuperAdmin]);

  useEffect(() => {
    const unsub = subscribeMasterLicenseLogs((items) => {
      setLicenseLogs(items);
    }, isMasterFirebaseConfigured && isSuperAdmin);
    return () => unsub();
  }, [isSuperAdmin]);

  // Real-time single-shop listener on Master DB (`shops/{boundShopCode}`) for bound terminals:
  // 1. Immediately unbinds & resets POS if the shop is deleted (`null`) or this device is removed from `registeredDevices`.
  // 2. Keeps shop metadata & Grafino AI 2.0 quota/config synced in real time without re-login.
  useEffect(() => {
    if (!boundShopCode || isSuperAdmin) return;
    let handledRemoval = false;

    const unsub = subscribeToMasterShop(boundShopCode, (shopData) => {
      const registeredDevices: unknown[] = Array.isArray(shopData?.registeredDevices)
        ? shopData.registeredDevices
        : [];
      const isDeviceStillRegistered = registeredDevices.some((entry) => {
        if (typeof entry === 'string') return entry === currentDeviceId;
        if (entry && typeof entry === 'object') {
          const rec = entry as { deviceId?: unknown; id?: unknown };
          return rec.deviceId === currentDeviceId || rec.id === currentDeviceId;
        }
        return false;
      });

      if (!shopData || !isDeviceStillRegistered) {
        if (handledRemoval) return;
        handledRemoval = true;
        const removalMessage = !shopData
          ? 'This shop or device was removed by the administrator.'
          : 'This device was removed by the administrator.';

        void (async () => {
          await unbindClientTerminal();
          setBoundShopCode(null);
          setBoundShop(null);
          setClientProjectId(null);
          setLicenseLockReason(null);
          setIsDemoMode(true);
          setClientDbVersion((v) => v + 1);
          setActiveCashier(null);
          setActiveView('register');
          setDrawerOpen(false);
          setQuickReturnModalOpen(false);
          setCashInOutModalOpen(false);
          setZReportModalOpen(false);
          setCartItems([]);
          setSelectedLineId(null);
          setCartDiscount(null);
          setAttachedCustomerId(null);
          setTaxExempt(false);
          setPriceTier('retail');
          setProducts([]);
          setProductBatches([]);
          setCategories([]);
          setEntities([]);
          setAllStaff([]);
          setHeldOrders([]);
          setDocuments([]);
          setCashMovements([]);
          setExpenses([]);
          setPromotions([]);
          setZReportHistory([]);
          setAuthStage('terminal-setup');
          showToast('error', removalMessage);
        })();
        return;
      }

      const liveCode = normalizeShopCode(shopData.shopCode || shopData.code);
      const liveQuotas = resolveShopPlanQuotas(shopData);
      const syncedShop: StoreTenant = {
        ...shopData,
        planName: liveQuotas.planName,
        maxOwners: liveQuotas.maxOwners,
        maxCashiers: liveQuotas.maxCashiers,
        maxDevices: liveQuotas.maxDevices,
        maxStorageMB: liveQuotas.maxStorageMB,
      };
      setBoundShop(syncedShop);
      setStores((prev) => {
        const matches = (s: StoreTenant) =>
          s.id === syncedShop.id || normalizeShopCode(s.shopCode || s.code) === liveCode;
        return prev.some(matches)
          ? prev.map((s) => (matches(s) ? syncedShop : s))
          : [syncedShop, ...prev];
      });
      const saved = getSavedClientBinding();
      if (saved && normalizeShopCode(saved.shopCode) === normalizeShopCode(boundShopCode)) {
        saveClientBinding(
          saved.shopCode,
          syncedShop.clientFirebaseConfig ?? saved.clientConfig,
          syncedShop
        );
      }
    });

    return () => unsub();
  }, [boundShopCode, currentDeviceId, isSuperAdmin, showToast]);

  // Client POS Data Provider (100% of operational POS collections route strictly to Client Firebase or local cache)
  const provider: POSDataProvider = useMemo(
    () =>
      createPOSDataProvider(
        !isDemoMode && isClientFirebaseConnected(),
        getClientDb(),
        boundShopCode || 'DEMO'
      ),
    [isDemoMode, clientDbVersion, boundShopCode]
  );

  // Subscribe to all operational shop collections on the active Client DB
  useEffect(() => {
    const unsubs = [
      provider.subscribe<Product>('products', (items, pending) => {
        setProducts(
          items.map((p) => ({
            ...p,
            stockQty: typeof p.stockQty === 'number' ? p.stockQty : p.stock,
            stock: typeof p.stockQty === 'number' ? p.stockQty : p.stock,
            mrp: typeof p.mrp === 'number' ? p.mrp : roundMoney(p.retailPrice * 1.1),
            vipPrice: typeof p.vipPrice === 'number' ? p.vipPrice : p.wholesalePrice,
          }))
        );
        if (pending) setHasPendingWrites(true);
      }),
      provider.subscribe<ProductBatch>('productBatches', (items) => {
        setProductBatches(
          [...items].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
        );
      }),
      provider.subscribe<Category>('categories', (items) => {
        setCategories([...items].sort((a, b) => a.sortOrder - b.sortOrder));
      }),
      provider.subscribe<Entity>('entities', (items) => {
        setEntities(items);
      }),
      provider.subscribe<StaffMember>('staff', (items) => {
        setAllStaff(items);
        if (autostart) {
          setActiveCashier(
            (prev) =>
              prev ??
              items.find((s) => s.storeId === SEED_STORES[0].id && s.role === 'owner') ??
              items[0] ??
              null
          );
        }
      }),
      provider.subscribe<HeldOrder>('held_orders', (items, pending) => {
        setHeldOrders(
          [...items].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )
        );
        setHasPendingWrites(pending);
      }),
      provider.subscribe<AroniumDocument>('documents', (items, pending) => {
        setDocuments(
          [...items].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )
        );
        setHasPendingWrites(pending);
      }),
      provider.subscribe<CashMovement>('cash_movements', (items) => {
        setCashMovements(
          [...items].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )
        );
      }),
      provider.subscribe<ExpenseRecord>('expenses', (items, pending) => {
        setExpenses(
          [...items].sort((a, b) => {
            const dateDiff = (b.date || '').localeCompare(a.date || '');
            if (dateDiff !== 0) return dateDiff;
            return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
          })
        );
        if (pending) setHasPendingWrites(true);
      }),
      provider.subscribe<AuditLogEntry>('audit_logs', (items) => {
        setAuditLogs(
          [...items].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )
        );
      }),
      provider.subscribe<AttendanceRecord>('attendance', (items) => {
        setAttendanceRecords(
          [...items].sort(
            (a, b) => new Date(b.checkInAt).getTime() - new Date(a.checkInAt).getTime()
          )
        );
      }),
      provider.subscribe<Promotion>('promotions', (items) => {
        setPromotions(items);
      }),
      provider.subscribe<ZReportArchive>('z_reports', (items) => {
        setZReportHistory(
          [...items].sort(
            (a, b) => new Date(b.closedAt).getTime() - new Date(a.closedAt).getTime()
          )
        );
      }),
      provider.subscribe<Branch>('branches', (items) => {
        if (items.length > 0) setAllBranches(items);
      }),
      provider.subscribe<StoreSettings>('settings', (items) => {
        const loaded = items[0];
        if (!loaded) return;
        const migrationKey = 'grafino_pos_pkr_migrated_v1';
        let alreadyMigrated = false;
        try {
          alreadyMigrated = window.localStorage.getItem(migrationKey) === '1';
        } catch {
          alreadyMigrated = false;
        }
        const isLegacyUsd =
          loaded.currencyCode === 'USD' ||
          loaded.currencySymbol === '$' ||
          !loaded.currencySymbol?.trim();
        if (!alreadyMigrated && isLegacyUsd) {
          const upgraded: StoreSettings = {
            ...loaded,
            currencyCode: DEFAULT_CURRENCY_CODE,
            currencySymbol: DEFAULT_CURRENCY_SYMBOL,
          };
          try {
            window.localStorage.setItem(migrationKey, '1');
          } catch {
            // ignore storage errors
          }
          setActiveCurrencySymbol(DEFAULT_CURRENCY_SYMBOL);
          setSettings(upgraded);
          void provider.upsert('settings', upgraded).catch((err) => {
            console.warn('Settings currency migration cloud sync skipped:', err);
          });
          return;
        }
        setActiveCurrencySymbol(loaded.currencySymbol || DEFAULT_CURRENCY_SYMBOL);
        setSettings(loaded);
      }),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [provider, autostart]);

  const activeStore = useMemo(
    () =>
      (boundShop && boundShop.id === activeStoreId ? boundShop : undefined) ??
      stores.find((s) => s.id === activeStoreId) ??
      boundShop ??
      stores[0] ??
      SEED_STORES[0],
    [boundShop, stores, activeStoreId]
  );

  const aiConfig = useMemo<AIConfig>(
    () => normalizeAIConfig(activeStore?.aiConfig),
    [activeStore?.aiConfig]
  );

  // Automatic monthly quota reset helper: when a new YYYY-MM calendar month begins,
  // reset usedCredits to 0 and update quotaResetMonth in Master DB.
  const monthlyResetAttemptedRef = useRef<string>('');
  useEffect(() => {
    const shopCode = normalizeShopCode(boundShopCode || activeStore?.shopCode || activeStore?.code || '');
    const rawAI = activeStore?.aiConfig;
    if (!shopCode || !rawAI) return;
    const currentMonth = getCurrentQuotaMonth();
    const existingMonth = rawAI.quotaResetMonth || '';
    if (existingMonth === currentMonth) return;
    // Only reset forward into a newer month (avoid regressing if device clock is misconfigured)
    if (existingMonth && /^\d{4}-\d{2}$/.test(existingMonth) && currentMonth <= existingMonth) {
      return;
    }
    const guardKey = `${shopCode}:${currentMonth}`;
    if (monthlyResetAttemptedRef.current === guardKey) return;
    monthlyResetAttemptedRef.current = guardKey;
    void resetShopAIMonthlyQuotaInMaster(shopCode, currentMonth);
  }, [boundShopCode, activeStore?.shopCode, activeStore?.code, activeStore?.aiConfig]);

  // Staff list scoped to the active store tenant (with isolated client-DB fallback for bound shops)
  const staff = useMemo(() => {
    const isIsolatedClientDb = Boolean(boundShop) || isClientFirebaseConnected();
    const rawList = isIsolatedClientDb
      ? allStaff
      : allStaff.filter((s) => !s.storeId || s.storeId === activeStore.id);

    const deduped = new Map<string, StaffMember>();
    for (const member of rawList) {
      if (!member?.id) continue;
      const rawRole = String(member.role || 'cashier').trim().toLowerCase();
      const normalizedRole: StaffMember['role'] =
        rawRole === 'super_admin' ||
        rawRole === 'owner' ||
        rawRole === 'admin' ||
        rawRole === 'manager' ||
        rawRole === 'cashier'
          ? (rawRole as StaffMember['role'])
          : 'cashier';
      deduped.set(member.id, {
        ...member,
        role: normalizedRole,
      });
    }
    return Array.from(deduped.values());
  }, [allStaff, activeStore.id, boundShop]);

  const customers = useMemo(() => entities.filter((e) => e.isCustomer), [entities]);
  const suppliers = useMemo(() => entities.filter((e) => e.isSupplier), [entities]);
  const sales = useMemo(() => documents.filter((d) => d.type === '200'), [documents]);

  // Branches scoped to the active store tenant
  const branches = useMemo<Branch[]>(() => {
    const scoped = allBranches.filter((b) => b.storeId === activeStore.id);
    if (scoped.length > 0) return scoped;
    return [
      {
        id: `${activeStore.id}-branch-main`,
        storeId: activeStore.id,
        code: `${activeStore.code}-B1`,
        name: `${activeStore.name} — Main Branch`,
        address: activeStore.address,
        phone: activeStore.phone,
        taxNumber: activeStore.taxNumber,
        registers:
          activeStore.registers && activeStore.registers.length > 0
            ? activeStore.registers
            : SEED_BRANCHES[0].registers,
      },
    ];
  }, [allBranches, activeStore]);

  const activeStoreQuota = useMemo<StoreQuotaUsage>(() => {
    const isIsolatedClientDb = Boolean(boundShop) || isClientFirebaseConnected();
    const normalizedStaff = allStaff.map((s) => ({
      ...s,
      storeId: isIsolatedClientDb ? activeStore.id : s.storeId || activeStore.id,
      role: (String(s.role || 'cashier').trim().toLowerCase() as StaffMember['role']),
    }));
    return getStoreQuotaUsage(activeStore, allBranches, normalizedStaff);
  }, [activeStore, allBranches, allStaff, boundShop]);

  // Lightweight clientDb storage footprint estimator (UTF-8 JSON bytes * 1.25 Firestore index overhead)
  const estimatedStorageMB = useMemo<number>(() => {
    try {
      const json = JSON.stringify({
        products,
        productBatches,
        entities,
        documents,
        staff,
        cashMovements,
        expenses,
        zReportHistory,
      });
      const byteLength =
        typeof TextEncoder !== 'undefined'
          ? new TextEncoder().encode(json).length
          : json.length;
      const estimatedBytes = byteLength * 1.25;
      return Math.round((estimatedBytes / (1024 * 1024)) * 100) / 100;
    } catch {
      return 0;
    }
  }, [
    products,
    productBatches,
    entities,
    documents,
    staff,
    cashMovements,
    expenses,
    zReportHistory,
  ]);

  const shopQuotas = useMemo<ShopQuotas>(() => {
    const resolved = resolveShopPlanQuotas(activeStore);
    return {
      ...resolved,
      estimatedStorageMB,
      isStorageFull: estimatedStorageMB >= resolved.maxStorageMB,
    };
  }, [activeStore, estimatedStorageMB]);

  const assertStorageQuotaAvailable = useCallback((): boolean => {
    if (!shopQuotas.isStorageFull) return true;
    showToast(
      'error',
      `Storage limit reached (${shopQuotas.maxStorageMB} MB). Please contact your POS Administrator to upgrade your storage plan.`
    );
    return false;
  }, [shopQuotas.isStorageFull, shopQuotas.maxStorageMB, showToast]);

  const activeBranch = useMemo<Branch>(() => {
    return branches.find((b) => b.id === activeBranchId) ?? branches[0];
  }, [branches, activeBranchId]);

  const logAuditEvent: POSContextValue['logAuditEvent'] = useCallback(
    async (entry) => {
      const fullEntry: AuditLogEntry = {
        id: makeId('audit'),
        action: entry.action,
        detail: entry.detail.trim().slice(0, 500),
        ...(typeof entry.amount === 'number' && Number.isFinite(entry.amount)
          ? { amount: roundMoney(entry.amount) }
          : {}),
        staffId: entry.staffId || activeCashier?.id || 'system',
        staffName: entry.staffName || activeCashier?.name || 'System',
        role: entry.role || activeCashier?.role || 'cashier',
        branchId: entry.branchId || activeBranch?.id,
        createdAt: new Date().toISOString(),
      };
      setAuditLogs((prev) =>
        [fullEntry, ...prev.filter((item) => item.id !== fullEntry.id)].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )
      );
      try {
        await saveAuditLogToClientDb(
          fullEntry,
          provider.namespace,
          provider.mode === 'firebase' || isClientFirebaseConnected()
        );
      } catch (err) {
        console.warn('Audit log cloud sync warning:', err);
      }
      return fullEntry;
    },
    [activeCashier, activeBranch, provider.namespace, provider.mode]
  );

  const markStaffCheckIn: POSContextValue['markStaffCheckIn'] = useCallback(
    async (member: StaffMember): Promise<AttendanceRecord | null> => {
      if (!member?.id || member.role === 'super_admin') return null;
      const dateStr = getTodayIsoDate();
      const monthKey = dateStr.slice(0, 7);
      const recordId = `att_${member.id}_${dateStr}`;
      const existing = attendanceRecords.find(
        (r) => r.id === recordId || (r.staffId === member.id && r.date === dateStr)
      );
      if (existing) {
        return existing;
      }
      const record: AttendanceRecord = {
        id: recordId,
        staffId: member.id,
        staffName: member.name,
        role: member.role,
        branchId: member.branchId || activeBranch?.id,
        date: dateStr,
        monthKey,
        checkInAt: new Date().toISOString(),
        status: 'present',
      };
      setAttendanceRecords((prev) =>
        [record, ...prev.filter((r) => r.id !== record.id)].sort(
          (a, b) => new Date(b.checkInAt).getTime() - new Date(a.checkInAt).getTime()
        )
      );
      try {
        await saveAttendanceToClientDb(
          record,
          provider.namespace,
          provider.mode === 'firebase' || isClientFirebaseConnected()
        );
      } catch (err) {
        console.warn('Attendance check-in sync warning:', err);
      }
      return record;
    },
    [attendanceRecords, activeBranch?.id, provider.namespace, provider.mode]
  );

  const markStaffCheckOut: POSContextValue['markStaffCheckOut'] = useCallback(
    async (staffId: string): Promise<AttendanceRecord | null> => {
      if (!staffId) return null;
      const dateStr = getTodayIsoDate();
      const existing = attendanceRecords.find(
        (r) => r.staffId === staffId && r.date === dateStr
      );
      if (!existing) return null;
      const checkOutIso = new Date().toISOString();
      const checkInMs = new Date(existing.checkInAt).getTime();
      const checkOutMs = new Date(checkOutIso).getTime();
      const hoursWorked =
        Number.isFinite(checkInMs) && Number.isFinite(checkOutMs) && checkOutMs >= checkInMs
          ? Math.round(((checkOutMs - checkInMs) / (1000 * 60 * 60)) * 100) / 100
          : 0;
      const updated: AttendanceRecord = {
        ...existing,
        checkOutAt: checkOutIso,
        hoursWorked,
      };
      setAttendanceRecords((prev) =>
        [updated, ...prev.filter((r) => r.id !== updated.id)].sort(
          (a, b) => new Date(b.checkInAt).getTime() - new Date(a.checkInAt).getTime()
        )
      );
      try {
        await saveAttendanceToClientDb(
          updated,
          provider.namespace,
          provider.mode === 'firebase' || isClientFirebaseConnected()
        );
      } catch (err) {
        console.warn('Attendance check-out sync warning:', err);
      }
      return updated;
    },
    [attendanceRecords, provider.namespace, provider.mode]
  );

  const activeRegister = useMemo(
    () =>
      activeBranch.registers.find((r) => r.id === activeRegisterId) ??
      activeBranch.registers[0] ??
      SEED_BRANCHES[0].registers[0],
    [activeBranch, activeRegisterId]
  );

  const terminalShortCode = useMemo(
    () => deriveTerminalShortCode(activeRegister.code, currentDeviceId),
    [activeRegister.code, currentDeviceId]
  );

  // Keep module-level terminal prefix synced immediately for all receipt/invoice formatters
  setActiveTerminalPrefix(terminalShortCode);

  useEffect(() => {
    setActiveTerminalPrefix(terminalShortCode);
  }, [terminalShortCode]);

  const syncStatus: SyncStatus = useMemo(() => {
    if (!isOnline) return 'offline';
    if (provider.mode === 'demo') return 'demo';
    if (hasPendingWrites) return 'syncing';
    return 'synced';
  }, [isOnline, provider.mode, hasPendingWrites]);

  const attachedCustomer = useMemo(
    () => customers.find((c) => c.id === attachedCustomerId) ?? null,
    [customers, attachedCustomerId]
  );

  const cartTotals = useMemo(
    () => calculateCartTotals(cartItems, cartDiscount, priceTier, taxExempt, promotions),
    [cartItems, cartDiscount, priceTier, taxExempt, promotions]
  );

  // --- Auth, Terminal Shop Binding, Super Admin & Terminal Flow ---
  const loginWithFirebase = useCallback(
    async (email: string, password: string) => {
      const user = await signInAdminWithEmail(email, password);
      if (!isAuthorizedSuperAdminUser(user.uid, user.email)) {
        await signOutAdmin();
        throw new Error('This account is not authorized as Platform Super Admin.');
      }
      setIsSuperAdmin(true);
      setAdminEmail(user.email ?? SUPER_ADMIN_CREDENTIALS.email);
      setActiveCashier({
        id: user.uid || SUPER_ADMIN_CREDENTIALS.uid,
        storeId: activeStore.id,
        name: user.displayName || SUPER_ADMIN_CREDENTIALS.name,
        email: user.email ?? SUPER_ADMIN_CREDENTIALS.email,
        role: 'super_admin',
        pin: '0000',
        active: true,
        permissions: getDefaultPermissionsForRole('super_admin'),
      });
      setAuthStage('ready');
      setActiveView('super-admin');
      showToast('success', 'Signed in to Master Firebase Super Admin Console');
    },
    [activeStore.id, showToast]
  );

  const bindTerminalWithShopCode: POSContextValue['bindTerminalWithShopCode'] = useCallback(
    async (rawShopCode: string) => {
      setLicenseVerifying(true);
      try {
        const res = await verifyAndRegisterTerminalDevice(
          rawShopCode,
          currentDeviceId,
          currentDeviceLabel
        );
        if (!res.ok || !res.shop) {
          if (res.trialExpired && res.shop) {
            setBoundShop(res.shop);
          }
          return {
            ok: false,
            error: res.error || 'Could not verify Shop Code.',
            trialExpired: res.trialExpired,
            shop: res.shop,
          };
        }

        const shop = res.shop;
        const code = normalizeShopCode(shop.shopCode || shop.code);

        if (shop.clientFirebaseConfig) {
          await initClientFirebase(shop.clientFirebaseConfig, code, shop);
          setIsDemoMode(false);
          setClientProjectId(shop.clientFirebaseConfig.projectId);
        } else {
          await disconnectClientFirebase(false);
          saveClientBinding(code, null, shop);
          setIsDemoMode(true);
          setClientProjectId(null);
        }

        setBoundShopCode(code);
        setBoundShop(shop);
        setStores((prev) =>
          prev.some((s) => s.id === shop.id)
            ? prev.map((s) => (s.id === shop.id ? shop : s))
            : [shop, ...prev]
        );
        setActiveStoreId(shop.id);
        setLicenseLockReason(null);
        setClientDbVersion((v) => v + 1);
        setIsSuperAdmin(false);
        setAdminEmail(shop.ownerEmail);
        showToast(
          'success',
          shop.clientFirebaseConfig
            ? `Connected "${shop.name}" (${code}) to Client Firebase (${shop.clientFirebaseConfig.projectId})`
            : `Connected "${shop.name}" (${code}) in Local Offline Mode`
        );
        return { ok: true, shop };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to connect terminal.',
        };
      } finally {
        setLicenseVerifying(false);
      }
    },
    [currentDeviceId, currentDeviceLabel, showToast]
  );

  const unbindTerminalShop = useCallback(async () => {
    await unbindClientTerminal();
    setBoundShopCode(null);
    setBoundShop(null);
    setClientProjectId(null);
    setLicenseLockReason(null);
    setIsDemoMode(true);
    setClientDbVersion((v) => v + 1);
    setActiveCashier(null);
    setAuthStage('terminal-setup');
    showToast('info', 'Terminal disconnected. Enter a Shop Code to connect a store.');
  }, [showToast]);

  const recheckTerminalLicense = useCallback(async () => {
    const code = boundShopCode || getSavedClientBinding()?.shopCode;
    if (!code) {
      setLicenseLockReason(null);
      return { ok: true };
    }
    setLicenseVerifying(true);
    try {
      const verify = await reverifySavedTerminalLicense(code, currentDeviceId);
      if (verify.locked) {
        const reason = verify.reason || LICENSE_INTERNET_REQUIRED_MESSAGE;
        setLicenseLockReason(reason);
        showToast('error', reason);
        return { ok: false, locked: true, reason };
      }
      if (verify.offline && licenseLockReason) {
        const reason = `${LICENSE_INTERNET_REQUIRED_MESSAGE}. Connect to the internet to unlock this terminal.`;
        setLicenseLockReason(reason);
        showToast('error', reason);
        return { ok: false, locked: true, reason };
      }
      setLicenseLockReason(null);
      if (verify.shop) {
        setBoundShop(verify.shop);
        setActiveStoreId(verify.shop.id);
        if (verify.shop.clientFirebaseConfig) {
          await initClientFirebase(verify.shop.clientFirebaseConfig, code, verify.shop);
          setIsDemoMode(false);
          setClientProjectId(verify.shop.clientFirebaseConfig.projectId);
          setClientDbVersion((v) => v + 1);
        }
      }
      showToast('success', 'License verified online against Master server.');
      return { ok: true };
    } finally {
      setLicenseVerifying(false);
    }
  }, [boundShopCode, currentDeviceId, licenseLockReason, showToast]);

  const openShopCodeSetup = useCallback(() => {
    setIsSuperAdmin(false);
    setAuthStage('terminal-setup');
  }, []);

  const loginWithCredentials = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      const candidateStores =
        boundShop && !stores.some((s) => s.id === boundShop.id)
          ? [boundShop, ...stores]
          : stores;
      const localAuth = await authenticateAccountByEmailPassword(
        email,
        password,
        allStaff,
        candidateStores
      );
      if (localAuth.ok) {
        if (localAuth.kind === 'super_admin') {
          let resolvedUid = localAuth.uid;
          if (isMasterFirebaseConfigured) {
            try {
              const fbUser = await signInAdminWithEmail(email, password);
              if (fbUser?.uid) resolvedUid = fbUser.uid;
            } catch {
              // Allow local Super Admin session if Firebase Auth user is not yet created or offline
            }
          }
          setIsSuperAdmin(true);
          setAdminEmail(localAuth.email);
          setActiveCashier({
            id: resolvedUid,
            storeId: activeStore.id,
            name: localAuth.name,
            email: localAuth.email,
            role: 'super_admin',
            pin: '0000',
            active: true,
            permissions: getDefaultPermissionsForRole('super_admin'),
          });
          setAuthStage('ready');
          setActiveView('super-admin');
          showToast('success', 'Signed in to Grafino POS Super Admin Console');
          return { ok: true };
        }

        // Store Owner / Admin / Manager / Cashier login
        const liveDeviceId = getCurrentDeviceId();
        setCurrentDeviceId(liveDeviceId);
        const liveDeviceLabel = getDeviceLabel(liveDeviceId);

        if (localAuth.user.role === 'cashier') {
          const deviceCheck = validateCashierDeviceLogin(localAuth.user, liveDeviceId);
          if (!deviceCheck.ok) {
            return { ok: false, error: deviceCheck.error };
          }
        }

        const lockedUser: StaffMember =
          localAuth.user.role === 'cashier'
            ? {
                ...localAuth.user,
                activeDeviceId: liveDeviceId,
                activeDeviceLabel: liveDeviceLabel,
                lastLoginAt: new Date().toISOString(),
              }
            : localAuth.user;

        if (localAuth.user.role === 'cashier') {
          await provider.upsert('staff', lockedUser);
        }

        if (boundShopCode) {
          const policy = checkOfflineLicensePolicy();
          if (policy.locked) {
            setLicenseLockReason(policy.reason || LICENSE_INTERNET_REQUIRED_MESSAGE);
          }
        }

        setIsSuperAdmin(false);
        setActiveStoreId(localAuth.store.id);
        const storeBranches = allBranches.filter((b) => b.storeId === localAuth.store.id);
        const branchByRegister = localAuth.user.registerId
          ? storeBranches.find((b) =>
              b.registers.some((r) => r.id === localAuth.user.registerId)
            )
          : undefined;
        const assignedBranch =
          branchByRegister ??
          storeBranches.find((b) => b.id === localAuth.user.branchId) ??
          storeBranches[0];
        const assignedRegisterId =
          (localAuth.user.registerId &&
            assignedBranch?.registers.some((r) => r.id === localAuth.user.registerId) &&
            localAuth.user.registerId) ||
          assignedBranch?.registers[0]?.id ||
          localAuth.store.registers[0]?.id ||
          'reg-c1';
        setActiveBranchId(assignedBranch?.id ?? `${localAuth.store.id}-branch-main`);
        setActiveRegisterId(assignedRegisterId);
        setAdminEmail(lockedUser.email ?? email);
        setActiveCashier(lockedUser);
        void markStaffCheckIn(lockedUser);
        setAuthStage('ready');
        setActiveView('register');
        showToast(
          'success',
          lockedUser.role === 'cashier'
            ? `Signed in as ${lockedUser.name} on ${liveDeviceLabel} (1 Device Lock Active)`
            : `Signed in to ${localAuth.store.name} as ${lockedUser.name} (${lockedUser.role.toUpperCase()})`
        );
        return { ok: true };
      }

      if (isMasterFirebaseConfigured) {
        try {
          await loginWithFirebase(email, password);
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : localAuth.error,
          };
        }
      }

      return { ok: false, error: localAuth.error };
    },
    [allStaff, stores, boundShop, boundShopCode, allBranches, activeStore.id, loginWithFirebase, markStaffCheckIn, provider, showToast]
  );

  const enterDemoMode = useCallback(() => {
    setIsDemoMode(true);
    setIsSuperAdmin(false);
    setActiveStoreId(SEED_STORES[0].id);
    setAdminEmail('owner@grafinopos.com');
    setAuthStage('terminal-setup');
  }, []);

  const enterSuperAdminDemo = useCallback(() => {
    setIsDemoMode(true);
    setIsSuperAdmin(true);
    setAdminEmail(SUPER_ADMIN_CREDENTIALS.email);
    setActiveCashier({
      id: SUPER_ADMIN_CREDENTIALS.uid,
      storeId: activeStore.id,
      name: SUPER_ADMIN_CREDENTIALS.name,
      email: SUPER_ADMIN_CREDENTIALS.email,
      role: 'super_admin',
      pin: '0000',
      active: true,
      permissions: getDefaultPermissionsForRole('super_admin'),
    });
    setAuthStage('ready');
    setActiveView('super-admin');
    showToast('success', 'Opened Super Admin Store Provisioning Console');
  }, [activeStore.id, showToast]);

  const createStoreWithOwner: POSContextValue['createStoreWithOwner'] = useCallback(
    async ({
      name,
      code,
      address,
      phone,
      taxNumber,
      ownerName,
      ownerEmail,
      ownerPassword,
      ownerPin,
      planName,
      maxBranches,
      maxOwners,
      maxCashiers,
      maxDevices,
      maxStorageMB,
      licenseStatus = 'active',
      trialEndsAt,
      supportWhatsApp,
      clientFirebaseConfig = null,
    }) => {
      const cleanEmail = ownerEmail.trim().toLowerCase();
      if (!name.trim() || !ownerName.trim() || !cleanEmail || !ownerPassword.trim()) {
        return { ok: false, error: 'Store name, owner name, email, and password are all required.' };
      }

      const storeCode = normalizeShopCode(code) || generateUniqueShopCode(stores);
      const duplicateCode = stores.find(
        (s) => normalizeShopCode(s.shopCode || s.code) === storeCode
      );
      if (duplicateCode) {
        return {
          ok: false,
          error: `Shop Code "${storeCode}" is already assigned to "${duplicateCode.name}".`,
        };
      }

      const duplicateOwner = stores.find(
        (s) => s.ownerEmail && s.ownerEmail.trim().toLowerCase() === cleanEmail
      );
      if (duplicateOwner) {
        return {
          ok: false,
          error: `An owner with email "${cleanEmail}" already exists for "${duplicateOwner.name}".`,
        };
      }

      const safePlanName =
        typeof planName === 'string' && planName.trim() ? planName.trim() : 'Starter';
      const safeMaxBranches = Math.max(1, Math.floor(Number(maxBranches) || 1));
      const safeMaxOwners = Math.max(1, Math.floor(Number(maxOwners) || 1));
      const safeMaxCashiers =
        typeof maxCashiers === 'number' && Number.isFinite(maxCashiers)
          ? Math.max(0, Math.floor(maxCashiers))
          : 2;
      const safeMaxDevices = Math.max(
        1,
        Math.floor(Number(maxDevices) || 3)
      );
      const safeMaxStorageMB = Math.max(1, Math.floor(Number(maxStorageMB) || 500));

      const storeId = makeId('store');
      // 1 Counter = 1 Cashier: seed 1 initial counter if quota >= 1
      const defaultRegisters: RegisterTerminal[] =
        safeMaxCashiers > 0
          ? [{ id: `${storeId}-reg-1`, name: 'Counter 1', code: `${storeCode}-01` }]
          : [];

      const status: StoreTenant['status'] =
        licenseStatus === 'active' || licenseStatus === 'trial' ? 'active' : 'suspended';

      const newStore: StoreTenant = {
        id: storeId,
        name: name.trim(),
        code: storeCode,
        shopCode: storeCode,
        address: address.trim() || 'Main Street Retail Plaza',
        phone: phone.trim() || '(555) 000-0100',
        taxNumber: taxNumber.trim() || `TAX-${storeCode}`,
        ownerName: ownerName.trim(),
        ownerEmail: cleanEmail,
        planName: safePlanName,
        status,
        licenseStatus,
        ...(licenseStatus === 'trial' && trialEndsAt ? { trialEndsAt } : {}),
        ...(supportWhatsApp?.trim() ? { supportWhatsApp: supportWhatsApp.trim() } : {}),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        maxBranches: safeMaxBranches,
        maxOwners: safeMaxOwners,
        maxCashiers: safeMaxCashiers,
        maxDevices: safeMaxDevices,
        maxStorageMB: safeMaxStorageMB,
        registeredDevices: [],
        clientFirebaseConfig: clientFirebaseConfig ?? null,
        registers: defaultRegisters,
      };

      const primaryBranch: Branch = {
        id: `${storeId}-branch-1`,
        storeId,
        code: `${storeCode}-B1`,
        name: `${name.trim()} — Main Branch`,
        address: newStore.address,
        phone: newStore.phone,
        taxNumber: newStore.taxNumber,
        registers: defaultRegisters,
      };

      const ownerAccount: StaffMember = await prepareStaffMemberForStorage({
        id: makeId('owner'),
        storeId,
        branchId: primaryBranch.id,
        name: ownerName.trim(),
        email: cleanEmail,
        password: ownerPassword.trim(),
        role: 'owner',
        pin: ownerPin && /^\d{4}$/.test(ownerPin) ? ownerPin : '1234',
        active: true,
        permissions: getDefaultPermissionsForRole('owner'),
      });

      // 1. Save Shop Tenant & Licensing strictly to MASTER Firebase (`shops/{shopCode}`)
      await upsertMasterShop(newStore);
      if (masterDb) {
        try {
          await setDoc(
            doc(masterDb, MASTER_SHOPS_COLLECTION, storeCode),
            {
              planName: safePlanName,
              maxOwners: safeMaxOwners,
              maxCashiers: safeMaxCashiers,
              maxDevices: safeMaxDevices,
              maxStorageMB: safeMaxStorageMB,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          );
        } catch (err) {
          console.warn('Could not persist extended plan quotas to Master DB:', err);
        }
      }
      setStores((prev) =>
        prev.some((s) => s.id === newStore.id || normalizeShopCode(s.shopCode || s.code) === storeCode)
          ? prev.map((s) =>
              s.id === newStore.id || normalizeShopCode(s.shopCode || s.code) === storeCode
                ? newStore
                : s
            )
          : [newStore, ...prev]
      );
      await logMasterLicenseEvent({
        shopCode: storeCode,
        shopName: newStore.name,
        action: 'created',
        detail: `Provisioned ${storeCode} (${licenseStatus}, ${safePlanName}: ${safeMaxOwners}O/${safeMaxCashiers}C/${safeMaxDevices}D/${safeMaxStorageMB}MB, ${
          clientFirebaseConfig ? `Client Firebase: ${clientFirebaseConfig.projectId}` : 'Local Demo'
        })`,
        actor: adminEmail || 'SuperAdmin',
      });

      // 2. Bootstrap operational Branch, Owner Staff & Settings strictly in the SHOP's own Client Firebase
      if (clientFirebaseConfig) {
        const boot = await bootstrapShopDataInClientDb(
          clientFirebaseConfig,
          newStore,
          primaryBranch,
          ownerAccount
        );
        if (!boot.ok) {
          showToast(
            'warning',
            `Shop "${newStore.name}" (${storeCode}) saved in Master DB, but Client DB bootstrap needs rules/auth: ${boot.error}`
          );
          return { ok: true, store: newStore, owner: ownerAccount };
        }
      } else {
        await provider.upsert('branches', primaryBranch);
        await provider.upsert('staff', ownerAccount);
      }

      showToast(
        'success',
        `Provisioned "${newStore.name}" (Code: ${storeCode}) — ${
          clientFirebaseConfig
            ? `Linked to Client Firebase "${clientFirebaseConfig.projectId}"`
            : 'Local Demo Mode'
        }`
      );
      return { ok: true, store: newStore, owner: ownerAccount };
    },
    [stores, adminEmail, provider, showToast]
  );

  const toggleStoreStatus = useCallback(
    async (storeId: string) => {
      const target = stores.find((s) => s.id === storeId);
      if (!target) return;
      const isCurrentlyActive =
        target.licenseStatus === 'active' ||
        target.licenseStatus === 'trial' ||
        (!target.licenseStatus && target.status === 'active');
      const nextLicenseStatus: LicenseStatus = isCurrentlyActive ? 'suspended' : 'active';
      const nextStatus: StoreTenant['status'] =
        nextLicenseStatus === 'active' ? 'active' : 'suspended';
      await upsertMasterShop({
        ...target,
        status: nextStatus,
        licenseStatus: nextLicenseStatus,
      });
      await logMasterLicenseEvent({
        shopCode: target.shopCode || target.code,
        shopName: target.name,
        action: 'status_changed',
        detail: `License status changed to ${nextLicenseStatus.toUpperCase()}`,
        actor: adminEmail || 'SuperAdmin',
      });
      showToast(
        nextStatus === 'active' ? 'success' : 'warning',
        `Store "${target.name}" is now ${nextLicenseStatus.toUpperCase()}`
      );
    },
    [stores, adminEmail, showToast]
  );

  const updateStoreOwnerCredentials = useCallback(
    async (storeId: string, ownerName: string, ownerEmail: string, ownerPassword: string) => {
      const targetStore = stores.find((s) => s.id === storeId);
      if (!targetStore) return;
      const cleanEmail = ownerEmail.trim().toLowerCase();
      await upsertMasterShop({
        ...targetStore,
        ownerName: ownerName.trim(),
        ownerEmail: cleanEmail,
      });

      const ownerRecord = allStaff.find((s) => s.storeId === storeId && s.role === 'owner');
      if (ownerRecord && !targetStore.clientFirebaseConfig) {
        const preparedOwner = await prepareStaffMemberForStorage(
          {
            ...ownerRecord,
            name: ownerName.trim(),
            email: cleanEmail,
            ...(ownerPassword.trim() ? { password: ownerPassword.trim() } : {}),
          },
          ownerRecord
        );
        await provider.upsert('staff', preparedOwner);
      }
      showToast('success', `Updated owner credentials for "${targetStore.name}"`);
    },
    [stores, allStaff, provider, showToast]
  );

  const updateStoreQuotas = useCallback(
    async (storeId: string, maxBranches: number, maxCashiers: number) => {
      const targetStore = stores.find((s) => s.id === storeId);
      if (!targetStore) return;
      const safeMaxBranches = Math.max(1, Math.floor(Number(maxBranches) || 1));
      const safeMaxCashiers = Math.max(0, Math.floor(Number(maxCashiers) || 0));
      await upsertMasterShop({
        ...targetStore,
        maxBranches: safeMaxBranches,
        maxCashiers: safeMaxCashiers,
      });
      await logMasterLicenseEvent({
        shopCode: targetStore.shopCode || targetStore.code,
        shopName: targetStore.name,
        action: 'updated',
        detail: `Updated quotas: ${safeMaxBranches} branches, ${safeMaxCashiers} cashiers`,
        actor: adminEmail || 'SuperAdmin',
      });
      showToast(
        'success',
        `Updated "${targetStore.name}" quota to ${safeMaxBranches} branches & ${safeMaxCashiers} cashiers`
      );
    },
    [stores, adminEmail, showToast]
  );

  const updateStoreLicenseAndFirebase: POSContextValue['updateStoreLicenseAndFirebase'] =
    useCallback(
      async (storeId, updates) => {
        const targetStore = stores.find((s) => s.id === storeId);
        if (!targetStore) return;

        const nextLicenseStatus: LicenseStatus =
          updates.licenseStatus ??
          targetStore.licenseStatus ??
          (targetStore.status === 'active' ? 'active' : 'suspended');
        const nextStatus: StoreTenant['status'] =
          nextLicenseStatus === 'active' || nextLicenseStatus === 'trial' ? 'active' : 'suspended';

        const existingQuotas = resolveShopPlanQuotas(targetStore);
        const nextPlanName =
          updates.planName !== undefined && updates.planName.trim()
            ? updates.planName.trim()
            : existingQuotas.planName;
        const nextMaxOwners =
          updates.maxOwners !== undefined
            ? Math.max(1, Math.floor(Number(updates.maxOwners) || 1))
            : existingQuotas.maxOwners;
        const nextMaxCashiers =
          updates.maxCashiers !== undefined
            ? Math.max(0, Math.floor(Number(updates.maxCashiers) || 0))
            : existingQuotas.maxCashiers;
        const nextMaxDevices =
          updates.maxDevices !== undefined
            ? Math.max(1, Math.floor(Number(updates.maxDevices) || 1))
            : existingQuotas.maxDevices;
        const nextMaxStorageMB =
          updates.maxStorageMB !== undefined
            ? Math.max(1, Math.floor(Number(updates.maxStorageMB) || 500))
            : existingQuotas.maxStorageMB;

        const nextStore: StoreTenant = {
          ...targetStore,
          ownerName: updates.ownerName !== undefined ? updates.ownerName.trim() : targetStore.ownerName,
          ownerEmail:
            updates.ownerEmail !== undefined
              ? updates.ownerEmail.trim().toLowerCase()
              : targetStore.ownerEmail,
          planName: nextPlanName,
          maxBranches:
            updates.maxBranches !== undefined
              ? Math.max(1, Math.floor(Number(updates.maxBranches) || 1))
              : targetStore.maxBranches,
          maxOwners: nextMaxOwners,
          maxCashiers: nextMaxCashiers,
          maxDevices: nextMaxDevices,
          maxStorageMB: nextMaxStorageMB,
          licenseStatus: nextLicenseStatus,
          status: nextStatus,
          trialEndsAt:
            updates.trialEndsAt === null
              ? undefined
              : updates.trialEndsAt !== undefined
              ? updates.trialEndsAt
              : nextLicenseStatus === 'active'
              ? undefined
              : targetStore.trialEndsAt,
          supportWhatsApp:
            updates.supportWhatsApp !== undefined
              ? updates.supportWhatsApp.trim() || undefined
              : targetStore.supportWhatsApp,
          clientFirebaseConfig:
            updates.clientFirebaseConfig !== undefined
              ? updates.clientFirebaseConfig
              : targetStore.clientFirebaseConfig,
          aiConfig:
            updates.aiConfig !== undefined
              ? normalizeAIConfig(updates.aiConfig)
              : targetStore.aiConfig,
        };

        await upsertMasterShop(nextStore);
        const masterDocId = normalizeShopCode(nextStore.shopCode || nextStore.code);
        if (masterDb && masterDocId) {
          try {
            await setDoc(
              doc(masterDb, MASTER_SHOPS_COLLECTION, masterDocId),
              {
                planName: nextPlanName,
                maxOwners: nextMaxOwners,
                maxCashiers: nextMaxCashiers,
                maxDevices: nextMaxDevices,
                maxStorageMB: nextMaxStorageMB,
                updatedAt: new Date().toISOString(),
              },
              { merge: true }
            );
          } catch (err) {
            console.warn('Could not persist extended plan quotas to Master DB:', err);
          }
        }

        setStores((prev) => prev.map((s) => (s.id === storeId ? nextStore : s)));
        if (boundShop && boundShop.id === storeId) {
          setBoundShop(nextStore);
        }

        if (updates.ownerPassword !== undefined && !nextStore.clientFirebaseConfig) {
          const ownerRecord = allStaff.find((s) => s.storeId === storeId && s.role === 'owner');
          if (ownerRecord) {
            await provider.upsert('staff', {
              ...ownerRecord,
              name: nextStore.ownerName,
              email: nextStore.ownerEmail,
              password: updates.ownerPassword.trim() || ownerRecord.password,
            });
          }
        }

        await logMasterLicenseEvent({
          shopCode: nextStore.shopCode || nextStore.code,
          shopName: nextStore.name,
          action:
            updates.licenseStatus && updates.licenseStatus !== targetStore.licenseStatus
              ? 'status_changed'
              : 'updated',
          detail: `Updated license (${nextLicenseStatus.toUpperCase()}), plan=${nextPlanName} (${nextMaxOwners}O/${nextMaxCashiers}C/${nextMaxDevices}D/${nextMaxStorageMB}MB)${
            nextStore.clientFirebaseConfig
              ? `, Client Firebase=${nextStore.clientFirebaseConfig.projectId}`
              : ', Local Demo'
          }`,
          actor: adminEmail || 'SuperAdmin',
        });

        showToast('success', `Saved licensing, plan quotas & Firebase config for "${nextStore.name}"`);
      },
      [stores, boundShop, allStaff, provider, adminEmail, showToast]
    );

  const updateStoreAIConfig: POSContextValue['updateStoreAIConfig'] = useCallback(
    async (storeId, nextConfig) => {
      const targetStore = stores.find((s) => s.id === storeId);
      if (!targetStore) return;
      const code = targetStore.shopCode || targetStore.code;
      const saved = await updateShopAIConfigInMaster(code, nextConfig);
      setStores((prev) =>
        prev.map((s) => (s.id === storeId ? { ...s, aiConfig: saved } : s))
      );
      if (boundShop && boundShop.id === storeId) {
        setBoundShop({ ...boundShop, aiConfig: saved });
      }
      showToast('success', `Saved ${AI_DISPLAY_NAME} configuration for ${targetStore.name}`);
    },
    [stores, boundShop, showToast]
  );

  const resetStoreAIMonthlyUsage: POSContextValue['resetStoreAIMonthlyUsage'] = useCallback(
    async (storeId) => {
      const targetStore = stores.find((s) => s.id === storeId);
      if (!targetStore) return;
      const code = targetStore.shopCode || targetStore.code;
      const current = normalizeAIConfig(targetStore.aiConfig);
      const next: AIConfig = {
        ...current,
        usedCredits: 0,
        quotaResetMonth: getCurrentQuotaMonth(),
      };
      const saved = await updateShopAIConfigInMaster(code, next);
      setStores((prev) =>
        prev.map((s) => (s.id === storeId ? { ...s, aiConfig: saved } : s))
      );
      if (boundShop && boundShop.id === storeId) {
        setBoundShop({ ...boundShop, aiConfig: saved });
      }
      showToast('success', `Reset ${AI_DISPLAY_NAME} monthly usage to 0 for ${targetStore.name}`);
    },
    [stores, boundShop, showToast]
  );

  const increaseStoreAIQuota: POSContextValue['increaseStoreAIQuota'] = useCallback(
    async (storeId, params) => {
      const targetStore = stores.find((s) => s.id === storeId);
      if (!targetStore) {
        return { ok: false, error: 'Shop not found.' };
      }
      const creditsToAdd = Math.floor(Number(params.creditsToAdd) || 0);
      if (creditsToAdd <= 0) {
        return { ok: false, error: 'Enter a positive integer credit amount.' };
      }
      const code = targetStore.shopCode || targetStore.code;
      const updated = await increaseShopAIQuotaInMaster(code, {
        creditsToAdd,
        resetUsedCredits: Boolean(params.resetUsedCredits),
        note: params.note,
        adminEmail: adminEmail || SUPER_ADMIN_CREDENTIALS.email,
        currentConfig: targetStore.aiConfig,
      });
      setStores((prev) =>
        prev.map((s) => (s.id === storeId ? { ...s, aiConfig: updated } : s))
      );
      if (boundShop && boundShop.id === storeId) {
        setBoundShop({ ...boundShop, aiConfig: updated });
      }
      showToast('success', `Added +${creditsToAdd} ${AI_DISPLAY_NAME} credits to ${targetStore.name}`);
      return { ok: true, newMonthlyLimit: updated.monthlyCredits };
    },
    [stores, boundShop, adminEmail, showToast]
  );

  const deductActiveShopAICredits: POSContextValue['deductActiveShopAICredits'] = useCallback(
    async () => {
      const code = normalizeShopCode(boundShopCode || activeStore?.shopCode || activeStore?.code || '');
      if (!code) return;
      const delta = Math.max(1, aiConfig.creditsPerAction || 5);
      const nextUsed = await deductShopAICreditsInMaster(
        code,
        delta,
        aiConfig,
        boundShop ?? activeStore
      );
      const applyDeduction = (existing?: AIConfig): AIConfig => {
        const base = normalizeAIConfig(existing ?? aiConfig);
        return {
          ...base,
          usedCredits: Math.min(base.monthlyCredits, Math.max(base.usedCredits + delta, nextUsed)),
        };
      };
      setBoundShop((prev) => {
        if (!prev) return prev;
        const updatedShop: StoreTenant = { ...prev, aiConfig: applyDeduction(prev.aiConfig) };
        const saved = getSavedClientBinding();
        if (saved && normalizeShopCode(saved.shopCode) === code) {
          saveClientBinding(
            saved.shopCode,
            updatedShop.clientFirebaseConfig ?? saved.clientConfig,
            updatedShop
          );
        }
        return updatedShop;
      });
      setStores((prev) =>
        prev.map((s) =>
          normalizeShopCode(s.shopCode || s.code) === code
            ? { ...s, aiConfig: applyDeduction(s.aiConfig) }
            : s
        )
      );
    },
    [boundShopCode, boundShop, activeStore, aiConfig]
  );

  const updateTerminalAIApiKey: POSContextValue['updateTerminalAIApiKey'] = useCallback(
    async (newApiKey) => {
      if (!aiConfig.allowOwnerOverride) {
        return {
          ok: false,
          error: 'API key override is disabled by your POS Administrator.',
        };
      }
      const cleanKey = newApiKey.trim();
      if (!cleanKey) {
        return { ok: false, error: 'Please enter a valid API key.' };
      }
      const code = normalizeShopCode(boundShopCode || activeStore?.shopCode || activeStore?.code || '');
      if (!code) {
        return { ok: false, error: 'Terminal is not bound to a shop.' };
      }
      try {
        await updateShopAIApiKeyOverrideInMaster(code, cleanKey);
        const nextConfig: AIConfig = { ...aiConfig, apiKey: cleanKey };
        setBoundShop((prev) => (prev ? { ...prev, aiConfig: nextConfig } : prev));
        setStores((prev) =>
          prev.map((s) =>
            normalizeShopCode(s.shopCode || s.code) === code ? { ...s, aiConfig: nextConfig } : s
          )
        );
        showToast('success', `${AI_DISPLAY_NAME} API key updated`);
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to update API key.';
        return { ok: false, error: msg };
      }
    },
    [aiConfig, boundShopCode, activeStore?.shopCode, activeStore?.code, showToast]
  );

  const manageShopDevice: POSContextValue['manageShopDevice'] = useCallback(
    async (storeId, deviceId, action) => {
      const targetStore = stores.find((s) => s.id === storeId);
      if (!targetStore) return;

      if (action === 'remove') {
        await removeDeviceFromShop(
          targetStore.shopCode || targetStore.code,
          deviceId,
          adminEmail || 'SuperAdmin'
        );
        showToast('success', 'Device removed and logged out');
        return;
      }

      const existing = Array.isArray(targetStore.registeredDevices)
        ? targetStore.registeredDevices
        : [];
      const nextDevices = existing.map((d) =>
        d.deviceId === deviceId ? { ...d, blocked: action === 'block' } : d
      );

      await upsertMasterShop({
        ...targetStore,
        registeredDevices: nextDevices,
      });

      await logMasterLicenseEvent({
        shopCode: targetStore.shopCode || targetStore.code,
        shopName: targetStore.name,
        action: action === 'block' ? 'device_blocked' : 'device_unblocked',
        detail: `Terminal ${deviceId} ${action}ed by Super Admin`,
        actor: adminEmail || 'SuperAdmin',
      });

      showToast(
        action === 'block' ? 'warning' : 'success',
        `Terminal ${deviceId} ${action === 'block' ? 'blocked' : 'unblocked'}`
      );
    },
    [stores, adminEmail, showToast]
  );

  const createStoreBranch: POSContextValue['createStoreBranch'] = useCallback(
    async ({ name, code, address, phone, taxNumber, registerCount = 1 }) => {
      if (!name.trim() || !address.trim()) {
        const error = 'Branch name and street address are required.';
        showToast('warning', error);
        return { ok: false, error };
      }

      const check = validateBranchCreationQuota(activeStore, allBranches);
      if (!check.ok) {
        showToast('warning', check.error);
        return { ok: false, error: check.error };
      }

      const requestedCounters = Math.min(10, Math.max(0, Math.floor(registerCount ?? 0)));
      if (requestedCounters > 0) {
        const counterCheck = validateCounterCreationQuota(
          activeStore,
          allBranches,
          requestedCounters
        );
        if (!counterCheck.ok) {
          showToast('warning', counterCheck.error);
          return { ok: false, error: counterCheck.error };
        }
      }

      const branchId = makeId('branch');
      const existingCount = allBranches.filter((b) => b.storeId === activeStore.id).length;
      const branchCode =
        code?.trim().toUpperCase() || `${activeStore.code}-B${existingCount + 1}`;
      const registers: RegisterTerminal[] = Array.from({ length: requestedCounters }, (_, idx) => ({
        id: `${branchId}-reg-${idx + 1}`,
        name: `Counter ${idx + 1}`,
        code: `${branchCode}-0${idx + 1}`,
      }));

      const newBranch: Branch = {
        id: branchId,
        storeId: activeStore.id,
        code: branchCode,
        name: name.trim(),
        address: address.trim(),
        phone: phone.trim() || activeStore.phone,
        taxNumber: taxNumber.trim() || activeStore.taxNumber,
        registers,
      };

      await provider.upsert('branches', newBranch);
      showToast(
        'success',
        `Created branch "${newBranch.name}" (${registers.length} ${registers.length === 1 ? 'counter' : 'counters'})`
      );
      return { ok: true, branch: newBranch };
    },
    [activeStore, allBranches, provider, showToast]
  );

  const deleteStoreBranch: POSContextValue['deleteStoreBranch'] = useCallback(
    async (branchId: string) => {
      const storeBranches = allBranches.filter((b) => b.storeId === activeStore.id);
      if (storeBranches.length <= 1) {
        const error = 'A store must keep at least 1 active branch.';
        showToast('warning', error);
        return { ok: false, error };
      }
      const assignedCashier = allStaff.find(
        (s) => s.storeId === activeStore.id && s.role === 'cashier' && s.branchId === branchId
      );
      if (assignedCashier) {
        const error = `Reassign or remove cashier "${assignedCashier.name}" before deleting this branch.`;
        showToast('warning', error);
        return { ok: false, error };
      }
      await provider.remove('branches', branchId);
      if (activeBranchId === branchId) {
        const fallback = storeBranches.find((b) => b.id !== branchId);
        if (fallback) {
          setActiveBranchId(fallback.id);
          setActiveRegisterId(fallback.registers[0]?.id ?? 'reg-c1');
        }
      }
      showToast('info', 'Branch removed from store');
      return { ok: true };
    },
    [allBranches, allStaff, activeStore.id, activeBranchId, provider, showToast]
  );

  const addCounterToBranch: POSContextValue['addCounterToBranch'] = useCallback(
    async (branchId: string, name?: string, code?: string) => {
      const branch =
        allBranches.find((b) => b.id === branchId && b.storeId === activeStore.id) ??
        branches.find((b) => b.id === branchId);
      if (!branch) {
        return { ok: false, error: 'Branch not found.' };
      }
      const counterCheck = validateCounterCreationQuota(activeStore, allBranches, 1);
      if (!counterCheck.ok) {
        showToast('warning', counterCheck.error);
        return { ok: false, error: counterCheck.error };
      }
      const nextIdx = branch.registers.length + 1;
      const prefix = branch.code || activeStore.code;
      const newReg: RegisterTerminal = {
        id: `${branch.id}-reg-${Date.now().toString(36)}`,
        name: name?.trim() || `Counter ${nextIdx}`,
        code: code?.trim().toUpperCase() || `${prefix}-0${nextIdx}`,
      };
      await provider.upsert('branches', {
        ...branch,
        registers: [...branch.registers, newReg],
      });
      showToast('success', `Added ${newReg.name} to ${branch.name}`);
      return { ok: true, register: newReg };
    },
    [allBranches, branches, activeStore, provider, showToast]
  );

  const removeCounterFromBranch: POSContextValue['removeCounterFromBranch'] = useCallback(
    async (branchId: string, registerId: string) => {
      const branch = allBranches.find((b) => b.id === branchId && b.storeId === activeStore.id);
      if (!branch) return { ok: false, error: 'Branch not found.' };

      const assignedCashier = allStaff.find(
        (s) =>
          s.storeId === activeStore.id &&
          s.role === 'cashier' &&
          s.registerId === registerId
      );
      if (assignedCashier) {
        const error = `Cannot remove counter while assigned to cashier "${assignedCashier.name}". Reassign or remove that cashier first.`;
        showToast('warning', error);
        return { ok: false, error };
      }

      await provider.upsert('branches', {
        ...branch,
        registers: branch.registers.filter((r) => r.id !== registerId),
      });
      showToast('info', 'Counter removed — slot freed for another branch');
      return { ok: true };
    },
    [allBranches, allStaff, activeStore.id, provider, showToast]
  );

  const resetCashierDeviceLock: POSContextValue['resetCashierDeviceLock'] = useCallback(
    async (staffId: string) => {
      const target = allStaff.find((s) => s.id === staffId);
      if (!target) return;
      await provider.upsert('staff', {
        ...target,
        activeDeviceId: null,
        activeDeviceLabel: null,
      });
      if (activeCashier?.id === staffId) {
        setActiveCashier({
          ...target,
          activeDeviceId: null,
          activeDeviceLabel: null,
        });
      }
      showToast(
        'success',
        `Device lock reset for "${target.name}" — ready for 1 device login`
      );
    },
    [allStaff, activeCashier?.id, provider, showToast]
  );

  const enterStoreAsSuperAdmin = useCallback(
    async (storeId: string) => {
      const target = stores.find((s) => s.id === storeId);
      if (!target) return;

      const code = normalizeShopCode(target.shopCode || target.code);
      if (target.clientFirebaseConfig) {
        try {
          await initClientFirebase(target.clientFirebaseConfig, code, target);
          setIsDemoMode(false);
          setClientProjectId(target.clientFirebaseConfig.projectId);
          setBoundShopCode(code);
          setBoundShop(target);
          setClientDbVersion((v) => v + 1);
        } catch (err) {
          showToast(
            'error',
            `Could not connect to "${target.name}" Client Firebase: ${
              err instanceof Error ? err.message : String(err)
            }`
          );
          return;
        }
      } else {
        await disconnectClientFirebase(false);
        setIsDemoMode(true);
        setClientProjectId(null);
        setBoundShopCode(code);
        setBoundShop(target);
        setClientDbVersion((v) => v + 1);
      }

      const storeBranches = allBranches.filter((b) => b.storeId === target.id);
      const primary = storeBranches[0];
      setActiveStoreId(target.id);
      setActiveBranchId(primary?.id ?? `${target.id}-branch-main`);
      setActiveRegisterId(primary?.registers[0]?.id ?? target.registers[0]?.id ?? 'reg-c1');
      setActiveView('register');
      showToast(
        'info',
        target.clientFirebaseConfig
          ? `Entered "${target.name}" on Client Firebase (${target.clientFirebaseConfig.projectId})`
          : `Entered "${target.name}" (Local Demo)`
      );
    },
    [stores, allBranches, showToast]
  );

  const selectTerminal = useCallback(
    (branchId: string, registerId: string, openingFloatAmount: number) => {
      setActiveBranchId(branchId);
      setActiveRegisterId(registerId);
      setOpeningFloat(roundMoney(Math.max(0, openingFloatAmount)));
      setAuthStage('pin-lock');
    },
    []
  );

  const unlockWithPin = useCallback(
    async (pin: string) => {
      const matched = await authenticateStaffByPin(pin, staff);
      if (!matched) {
        return {
          ok: false,
          error: 'Invalid 4-digit staff PIN for this store. Please try again.',
        };
      }
      if (matched.role === 'cashier') {
        const liveDeviceId = getCurrentDeviceId();
        setCurrentDeviceId(liveDeviceId);
        const deviceCheck = validateCashierDeviceLogin(matched, liveDeviceId);
        if (!deviceCheck.ok) {
          return { ok: false, error: deviceCheck.error };
        }
        const liveDeviceLabel = getDeviceLabel(liveDeviceId);
        const lockedCashier: StaffMember = {
          ...matched,
          activeDeviceId: liveDeviceId,
          activeDeviceLabel: liveDeviceLabel,
          lastLoginAt: new Date().toISOString(),
        };
        void provider.upsert('staff', lockedCashier);
        if (lockedCashier.branchId) setActiveBranchId(lockedCashier.branchId);
        if (lockedCashier.registerId) setActiveRegisterId(lockedCashier.registerId);
        setActiveCashier(lockedCashier);
        void markStaffCheckIn(lockedCashier);
        setAuthStage('ready');
        setActiveView('register');
        showToast('success', `Signed in as ${lockedCashier.name} (${liveDeviceLabel})`);
        return { ok: true, staff: lockedCashier };
      }
      setActiveCashier(matched);
      void markStaffCheckIn(matched);
      setAuthStage('ready');
      setActiveView('register');
      showToast('success', `Signed in as ${matched.name} (${matched.role.toUpperCase()})`);
      return { ok: true, staff: matched };
    },
    [staff, provider, markStaffCheckIn, showToast]
  );

  const lockTerminal = useCallback(() => {
    setDrawerOpen(false);
    setAuthStage('pin-lock');
  }, []);

  const logoutCompletely = useCallback(async () => {
    setDrawerOpen(false);
    if (activeCashier?.id && activeCashier.role !== 'super_admin') {
      await markStaffCheckOut(activeCashier.id);
    }
    if (activeCashier?.role === 'cashier') {
      const latest = allStaff.find((s) => s.id === activeCashier.id) ?? activeCashier;
      if (latest.activeDeviceId === getCurrentDeviceId()) {
        await provider.upsert('staff', {
          ...latest,
          activeDeviceId: null,
          activeDeviceLabel: null,
        });
      }
    }
    await signOutAdmin();
    setIsSuperAdmin(false);
    setActiveCashier(null);
    setAdminEmail(null);
    setAuthStage('login');
  }, [activeCashier, allStaff, markStaffCheckOut, provider]);

  // --- Cart Operations ---
  const addProductToCart = useCallback(
    (
      product: Product,
      quantity = 1,
      scannedBarcode?: string,
      packLabel?: string,
      packMultiplier = 1,
      variant?: ProductVariant
    ) => {
      let resolvedVariant = variant;
      if (!resolvedVariant && Array.isArray(product.variants) && product.variants.length > 0) {
        const cleanScan = scannedBarcode?.trim().toLowerCase();
        if (cleanScan) {
          resolvedVariant = product.variants.find(
            (v) =>
              (v.barcode && v.barcode.trim().toLowerCase() === cleanScan) ||
              (v.sku && v.sku.trim().toLowerCase() === cleanScan)
          );
        }
        if (!resolvedVariant) {
          setPendingVariantProduct(product);
          return;
        }
      }

      const safeQty = product.isWeighed ? roundWeight(quantity) : Math.max(1, quantity);
      const clearanceDiscount: Discount | null =
        product.clearanceDiscountPercent && product.clearanceDiscountPercent > 0
          ? {
              type: 'percent',
              value: product.clearanceDiscountPercent,
              reason: 'Expiry Clearance',
            }
          : null;

      const variantId = resolvedVariant?.id;
      const variantLabel = resolvedVariant?.label;
      const lineName = resolvedVariant ? `${product.name} (${resolvedVariant.label})` : product.name;
      const lineSku = resolvedVariant?.sku?.trim() || product.sku;
      const lineRetail = resolvedVariant ? resolvedVariant.salePrice : product.retailPrice;
      const lineWholesale = resolvedVariant ? resolvedVariant.salePrice : product.wholesalePrice;
      const lineVip = resolvedVariant ? resolvedVariant.salePrice : product.vipPrice;
      const lineMrp = resolvedVariant
        ? Math.max(product.mrp || 0, resolvedVariant.salePrice)
        : product.mrp;
      const lineCost =
        resolvedVariant && typeof resolvedVariant.costPrice === 'number'
          ? resolvedVariant.costPrice
          : product.costPrice;
      const lineBarcode = resolvedVariant?.barcode?.trim() || scannedBarcode;

      setCartItems((prev) => {
        if (!product.isWeighed && !clearanceDiscount) {
          const existingIndex = prev.findIndex(
            (item) =>
              item.productId === product.id &&
              (item.variantId ?? '') === (variantId ?? '') &&
              item.discount === null &&
              (item.packLabel ?? '') === (packLabel ?? '')
          );
          if (existingIndex >= 0) {
            const updated = prev.map((item, idx) =>
              idx === existingIndex
                ? { ...item, quantity: item.quantity + safeQty }
                : item
            );
            setSelectedLineId(updated[existingIndex].lineId);
            return updated;
          }
        }

        const newLine: CartItem = {
          lineId: makeId('line'),
          productId: product.id,
          sku: lineSku,
          name: lineName,
          categoryId: product.categoryId,
          unit: product.unit,
          isWeighed: product.isWeighed,
          quantity: safeQty,
          packMultiplier,
          mrp: lineMrp,
          retailPrice: lineRetail,
          wholesalePrice: lineWholesale,
          vipPrice: lineVip,
          costPrice: lineCost,
          taxRate: product.taxRate,
          discount: clearanceDiscount,
          scannedBarcode: lineBarcode,
          packLabel,
          ...(variantId ? { variantId, variantLabel } : {}),
        };
        setSelectedLineId(newLine.lineId);
        return [newLine, ...prev];
      });
    },
    []
  );

  const scanBarcode = useCallback(
    (rawInput: string) => {
      const trimmed = rawInput.trim();
      const normalized = trimmed.toLowerCase();
      if (normalized) {
        for (const prod of products) {
          if (!prod.active || !Array.isArray(prod.variants) || prod.variants.length === 0) continue;
          const matchedVariant = prod.variants.find(
            (v) =>
              (v.barcode && v.barcode.trim().toLowerCase() === normalized) ||
              (v.sku && v.sku.trim().toLowerCase() === normalized)
          );
          if (matchedVariant) {
            addProductToCart(
              prod,
              1,
              matchedVariant.barcode || trimmed,
              undefined,
              1,
              matchedVariant
            );
            const msg = `Added ${prod.name} (${matchedVariant.label})`;
            showToast('success', msg);
            return { ok: true, message: msg, product: prod };
          }
        }
      }

      const resolution = resolveScannedInput(
        rawInput,
        products,
        priceTier,
        settings.weightBarcodePrefixWeight || '20',
        settings.weightBarcodePrefixPrice || '21'
      );
      if (!resolution) {
        return {
          ok: false,
          message: `No matching barcode, SKU, or scale PLU found for "${trimmed}"`,
        };
      }
      if (Array.isArray(resolution.product.variants) && resolution.product.variants.length > 0) {
        setPendingVariantProduct(resolution.product);
        return {
          ok: true,
          message: `Select a variant for ${resolution.product.name}`,
          product: resolution.product,
        };
      }

      addProductToCart(
        resolution.product,
        resolution.quantity,
        resolution.scannedBarcode,
        resolution.packLabel,
        resolution.packMultiplier
      );

      const qtyDisplay = formatQuantity(
        resolution.quantity,
        resolution.product.isWeighed,
        resolution.product.unit
      );
      const suffix = resolution.packLabel ? ` · ${resolution.packLabel}` : '';
      const msg = `Added ${resolution.product.name} (${qtyDisplay}${suffix})`;
      showToast('success', msg);
      return { ok: true, message: msg, product: resolution.product };
    },
    [
      products,
      priceTier,
      settings.weightBarcodePrefixWeight,
      settings.weightBarcodePrefixPrice,
      addProductToCart,
      showToast,
    ]
  );

  const updateLineQuantity = useCallback((lineId: string, quantity: number) => {
    if (quantity <= 0) {
      setCartItems((prev) => prev.filter((item) => item.lineId !== lineId));
      setSelectedLineId((curr) => (curr === lineId ? null : curr));
      return;
    }
    setCartItems((prev) =>
      prev.map((item) =>
        item.lineId === lineId ? { ...item, quantity: roundWeight(quantity) } : item
      )
    );
  }, []);

  const incrementLine = useCallback((lineId: string, delta: number) => {
    setCartItems((prev) => {
      const target = prev.find((i) => i.lineId === lineId);
      if (!target) return prev;
      const step = target.isWeighed ? delta * 0.25 : delta;
      const nextQty = target.isWeighed
        ? roundWeight(target.quantity + step)
        : Math.round((target.quantity + step) * 100) / 100;
      if (nextQty <= 0) {
        return prev.filter((i) => i.lineId !== lineId);
      }
      return prev.map((i) => (i.lineId === lineId ? { ...i, quantity: nextQty } : i));
    });
  }, []);

  const removeLine = useCallback((lineId: string) => {
    setCartItems((prev) => prev.filter((item) => item.lineId !== lineId));
    setSelectedLineId((curr) => (curr === lineId ? null : curr));
  }, []);

  const applyItemDiscount = useCallback(
    (lineId: string, discount: Discount | null) => {
      if (
        discount &&
        discount.type === 'percent' &&
        activeCashier &&
        discount.value > (activeCashier.permissions?.maxDiscountPercent ?? 100)
      ) {
        showToast(
          'warning',
          `Max allowed discount for ${activeCashier.name} is ${activeCashier.permissions.maxDiscountPercent}%`
        );
        return;
      }
      const targetLine = cartItems.find((item) => item.lineId === lineId);
      setCartItems((prev) =>
        prev.map((item) => (item.lineId === lineId ? { ...item, discount } : item))
      );
      if (discount && discount.value > 0 && targetLine) {
        const computedLine = cartTotals.lines.find((item) => item.lineId === lineId);
        const unitPrice = computedLine?.unitPrice ?? targetLine.retailPrice;
        const lineGross = roundMoney(unitPrice * targetLine.quantity);
        const discAmount =
          discount.type === 'percent'
            ? roundMoney((lineGross * discount.value) / 100)
            : roundMoney(discount.value);
        const discLabel =
          discount.type === 'percent' ? `${discount.value}%` : formatMoney(discount.value);
        void logAuditEvent({
          action: 'manual_discount',
          detail: `Item discount (${discLabel}) applied to "${targetLine.name}" × ${targetLine.quantity}${discount.reason ? ` — ${discount.reason}` : ''}`,
          amount: discAmount,
        });
      }
    },
    [activeCashier, cartItems, cartTotals.lines, logAuditEvent, showToast]
  );

  const applyCartDiscount = useCallback(
    (discount: Discount | null) => {
      if (
        discount &&
        discount.type === 'percent' &&
        activeCashier &&
        discount.value > (activeCashier.permissions?.maxDiscountPercent ?? 100)
      ) {
        showToast(
          'warning',
          `Max allowed discount for ${activeCashier.name} is ${activeCashier.permissions.maxDiscountPercent}%`
        );
        return;
      }
      setCartDiscount(discount);
      if (discount && discount.value > 0) {
        const discAmount =
          discount.type === 'percent'
            ? roundMoney((cartTotals.grossSubtotal * discount.value) / 100)
            : roundMoney(discount.value);
        const discLabel =
          discount.type === 'percent' ? `${discount.value}%` : formatMoney(discount.value);
        void logAuditEvent({
          action: 'manual_discount',
          detail: `Cart discount (${discLabel}) applied to ${cartItems.length} item(s)${discount.reason ? ` — ${discount.reason}` : ''}`,
          amount: discAmount,
        });
      }
    },
    [activeCashier, cartItems.length, cartTotals.grossSubtotal, logAuditEvent, showToast]
  );

  const attachCustomer = useCallback(
    (customerId: string | null) => {
      setAttachedCustomerId(customerId);
      if (customerId) {
        const cust = customers.find((c) => c.id === customerId);
        if (cust) {
          setPriceTier(cust.defaultTier);
          const tierLabel =
            cust.defaultTier === 'wholesale'
              ? 'Wholesale'
              : cust.defaultTier === 'vip'
                ? 'VIP'
                : 'Retail';
          showToast('info', `Attached ${cust.name} · ${tierLabel} pricing active`);
        }
      }
    },
    [customers, showToast]
  );

  const clearCart = useCallback(() => {
    setCartItems([]);
    setSelectedLineId(null);
    setCartDiscount(null);
    setAttachedCustomerId(null);
    setPriceTier('retail');
    setTaxExempt(false);
  }, []);

  const holdCurrentOrder = useCallback(
    async (referenceName: string, note?: string) => {
      if (cartItems.length === 0) return;
      const order: HeldOrder = {
        id: generateUniqueDocumentId(),
        referenceName:
          referenceName.trim() ||
          `Order ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        note: note?.trim() || undefined,
        branchId: activeBranch.id,
        registerId: activeRegister.id,
        cashierId: activeCashier?.id ?? 'unknown',
        cashierName: activeCashier?.name ?? 'Cashier',
        createdAt: new Date().toISOString(),
        priceTier,
        customerId: attachedCustomerId,
        cartDiscount,
        items: cartItems,
        totalAmount: cartTotals.grandTotal,
      };
      await provider.upsert('held_orders', order);
      clearCart();
      showToast('warning', `Order parked as "${order.referenceName}"`);
    },
    [
      cartItems,
      activeBranch.id,
      activeRegister.id,
      activeCashier,
      priceTier,
      attachedCustomerId,
      cartDiscount,
      cartTotals.grandTotal,
      provider,
      clearCart,
      showToast,
    ]
  );

  const resumeHeldOrder = useCallback(
    async (heldOrderId: string) => {
      const target = heldOrders.find((h) => h.id === heldOrderId);
      if (!target) return;
      setCartItems(target.items);
      setSelectedLineId(target.items[0]?.lineId ?? null);
      setPriceTier(target.priceTier);
      setAttachedCustomerId(target.customerId);
      setCartDiscount(target.cartDiscount);
      await provider.remove('held_orders', heldOrderId);
      showToast('info', `Resumed parked order "${target.referenceName}"`);
    },
    [heldOrders, provider, showToast]
  );

  const deleteHeldOrder = useCallback(
    async (heldOrderId: string) => {
      await provider.remove('held_orders', heldOrderId);
      showToast('info', 'Removed parked order');
    },
    [provider, showToast]
  );

  const voidCurrentOrder = useCallback(
    async (supervisor: StaffMember, reason?: string) => {
      if (cartItems.length > 0) {
        const voidSeq =
          documents.filter(
            (d) =>
              d.status === 'voided' &&
              (!terminalShortCode ||
                (d.documentNumber || '').trim().toUpperCase().startsWith(`${terminalShortCode}-`))
          ).length + 1;
        const voidNum = prefixDocumentNumber(
          `VOID-${String(voidSeq).padStart(5, '0')}`,
          terminalShortCode
        );
        const voidedRecord: AroniumDocument = {
          id: generateUniqueDocumentId(),
          documentNumber: voidNum,
          receiptNumber: voidNum,
          type: '200',
          status: 'voided',
          createdAt: new Date().toISOString(),
          branchId: activeBranch.id,
          branchName: activeBranch.name,
          registerId: activeRegister.id,
          registerName: activeRegister.name,
          cashierId: activeCashier?.id ?? supervisor.id,
          cashierName: activeCashier?.name ?? supervisor.name,
          customerId: attachedCustomerId,
          customerName: attachedCustomer?.name ?? null,
          entityId: attachedCustomerId,
          entityName: attachedCustomer?.name ?? null,
          priceTier,
          taxExempt,
          items: cartTotals.lines,
          mrpTotal: cartTotals.mrpTotal,
          subtotal: cartTotals.grossSubtotal,
          itemDiscountsTotal: cartTotals.itemDiscountsTotal,
          promoDiscountsTotal: cartTotals.promoDiscountsTotal,
          cartDiscount,
          cartDiscountAmount: cartTotals.cartDiscountAmount,
          totalSavings: cartTotals.totalSavings,
          taxTotal: cartTotals.taxTotal,
          grandTotal: cartTotals.grandTotal,
          totalCost: cartTotals.totalCost,
          grossProfit: 0,
          payments: [],
          totalPaid: 0,
          changeDue: 0,
          voidedBy: `${supervisor.name}${reason ? ` (${reason})` : ''}`,
        };
        await provider.upsert('documents', voidedRecord);
        void logAuditEvent({
          action: 'void_sale',
          detail: `Voided order ${voidNum} (${cartItems.length} item(s)) — Authorized by ${supervisor.name}${reason?.trim() ? ` · Reason: ${reason.trim()}` : ''}`,
          amount: cartTotals.grandTotal,
          staffId: activeCashier?.id ?? supervisor.id,
          staffName: activeCashier?.name ?? supervisor.name,
          role: activeCashier?.role ?? supervisor.role,
          branchId: activeBranch.id,
        });
      }
      clearCart();
      showToast('error', `Order voided — Authorized by ${supervisor.name}`);
    },
    [
      cartItems.length,
      documents,
      terminalShortCode,
      activeBranch,
      activeRegister,
      activeCashier,
      attachedCustomerId,
      attachedCustomer,
      priceTier,
      taxExempt,
      cartTotals,
      cartDiscount,
      provider,
      logAuditEvent,
      clearCart,
      showToast,
    ]
  );

  // --- Atomic Firestore runTransaction Sale (`200-XXXXX`) ---
  const completeSale = useCallback(
    async (
      payments: PaymentSplit[],
      overrideTaxExempt?: boolean,
      options?: {
        dueDate?: string;
        promiseNote?: string;
        customerOverride?: Entity | null;
        paymentSplits?: InvoicePaymentSplit[];
      }
    ): Promise<AroniumDocument> => {
      if (!assertStorageQuotaAvailable()) {
        throw new Error(
          `Storage limit reached (${shopQuotas.maxStorageMB} MB). Please contact your POS Administrator to upgrade your storage plan.`
        );
      }
      const effectiveExempt = overrideTaxExempt ?? taxExempt;
      const finalTotals =
        effectiveExempt === taxExempt
          ? cartTotals
          : calculateCartTotals(cartItems, cartDiscount, priceTier, effectiveExempt, promotions);

      const effectiveCustomer = options?.customerOverride ?? attachedCustomer;
      const effectiveCustomerId = effectiveCustomer?.id ?? attachedCustomerId;

      const todayIso = getTodayIsoDate();
      const cleanedInvoiceSplits: InvoicePaymentSplit[] | undefined =
        options?.paymentSplits && options.paymentSplits.length > 0
          ? options.paymentSplits
              .map((s) => ({ method: s.method, amount: roundMoney(s.amount) }))
              .filter((s) => s.amount > 0.005)
          : undefined;

      // Ensure payments array reflects split breakdown accurately so:
      // - Cash drawer / Z-report only counts the `cash` portion
      // - Customer Udhar ledger only receives the `udhar` portion
      const resolvedInputPayments: PaymentSplit[] =
        payments.length > 0
          ? payments
          : (cleanedInvoiceSplits ?? []).map((s, idx) => {
              const mappedMethod: PaymentMethod =
                s.method === 'cash'
                  ? 'cash'
                  : s.method === 'card'
                    ? 'card'
                    : s.method === 'easypaisa_jazzcash'
                      ? 'mobile'
                      : s.method === 'bank'
                        ? 'bank_transfer'
                        : 'credit';
              const mappedLabel =
                s.method === 'cash'
                  ? 'Cash'
                  : s.method === 'card'
                    ? 'Card'
                    : s.method === 'easypaisa_jazzcash'
                      ? 'EasyPaisa / JazzCash'
                      : s.method === 'bank'
                        ? 'Bank Transfer'
                        : 'Credit / Udhar';
              return {
                id: `split-${Date.now()}-${idx}`,
                method: mappedMethod,
                label: mappedLabel,
                amount: s.amount,
                date: todayIso,
              };
            });

      const paymentSummary = calculatePaymentSummary(finalTotals.grandTotal, resolvedInputPayments);

      const stampedPayments: PaymentSplit[] = resolvedInputPayments.map((p) => ({
        ...p,
        date: p.date || todayIso,
      }));

      const creditCharged = cleanedInvoiceSplits
        ? roundMoney(
            cleanedInvoiceSplits
              .filter((s) => s.method === 'udhar')
              .reduce((sum, s) => sum + s.amount, 0)
          )
        : roundMoney(
            stampedPayments
              .filter((p) => p.method === 'credit')
              .reduce((sum, p) => sum + p.amount, 0)
          );
      const nonCreditCollected = roundMoney(
        stampedPayments.filter((p) => p.method !== 'credit').reduce((sum, p) => sum + p.amount, 0)
      );
      const paidStatus =
        creditCharged <= 0.005
          ? 'paid'
          : nonCreditCollected > 0.005
            ? 'partial'
            : 'unpaid';

      const loyaltyRedeemed = stampedPayments
        .filter((p) => p.method === 'loyalty')
        .reduce(
          (sum, p) =>
            sum +
            (p.pointsRedeemed ??
              Math.ceil(p.amount / Math.max(0.01, settings.loyaltyPointValue || 0.05))),
          0
        );
      const loyaltyEarned = effectiveCustomer
        ? Math.floor(finalTotals.grandTotal * (settings.loyaltyEarnRate || 1))
        : 0;

      setActiveTerminalPrefix(terminalShortCode);

      const draftDocument: Omit<AroniumDocument, 'documentNumber' | 'receiptNumber'> = {
        id: generateUniqueDocumentId(),
        type: '200',
        status: 'completed',
        paidStatus,
        createdAt: new Date().toISOString(),
        dueDate: creditCharged > 0.005 && options?.dueDate ? options.dueDate : undefined,
        branchId: activeBranch.id,
        branchName: activeBranch.name,
        registerId: activeRegister.id,
        registerName: activeRegister.name,
        cashierId: activeCashier?.id ?? 'staff-cashier',
        cashierName: activeCashier?.name ?? 'Cashier',
        customerId: effectiveCustomerId,
        customerName: effectiveCustomer?.name ?? null,
        entityId: effectiveCustomerId,
        entityName: effectiveCustomer?.name ?? null,
        priceTier,
        taxExempt: effectiveExempt,
        items: finalTotals.lines,
        mrpTotal: finalTotals.mrpTotal,
        subtotal: finalTotals.grossSubtotal,
        itemDiscountsTotal: finalTotals.itemDiscountsTotal,
        promoDiscountsTotal: finalTotals.promoDiscountsTotal,
        cartDiscount,
        cartDiscountAmount: finalTotals.cartDiscountAmount,
        totalSavings: finalTotals.totalSavings,
        taxTotal: finalTotals.taxTotal,
        grandTotal: finalTotals.grandTotal,
        totalCost: finalTotals.totalCost,
        grossProfit: finalTotals.grossProfit,
        payments: stampedPayments,
        ...(cleanedInvoiceSplits ? { paymentSplits: cleanedInvoiceSplits } : {}),
        totalPaid:
          creditCharged > 0.005
            ? roundMoney(Math.min(finalTotals.grandTotal, nonCreditCollected))
            : paymentSummary.totalPaid,
        changeDue: creditCharged > 0.005 ? 0 : paymentSummary.changeDue,
        note: options?.promiseNote?.trim() || undefined,
      };

      const finalizedDoc = await provider.executeSaleTransaction({
        draftDocument,
        loyaltyEarned,
        loyaltyRedeemed,
        creditCharged,
      });

      clearCart();
      showToast(
        'success',
        creditCharged > 0.005
          ? `Udhar Sale ${finalizedDoc.documentNumber} saved · ${formatMoney(creditCharged)} on ${
              effectiveCustomer?.name ?? 'Customer'
            }'s Khata`
          : `Document ${finalizedDoc.documentNumber} settled (${formatMoney(finalizedDoc.grandTotal)})`
      );
      return finalizedDoc;
    },
    [
      taxExempt,
      cartTotals,
      cartItems,
      cartDiscount,
      priceTier,
      promotions,
      settings.loyaltyPointValue,
      settings.loyaltyEarnRate,
      attachedCustomer,
      attachedCustomerId,
      activeBranch,
      activeRegister,
      terminalShortCode,
      activeCashier,
      provider,
      clearCart,
      showToast,
      assertStorageQuotaAvailable,
      shopQuotas.maxStorageMB,
    ]
  );

  // --- Atomic Refund (`220-XXXXX`) ---
  const createRefundDocument: POSContextValue['createRefundDocument'] = useCallback(
    async ({ originalSale, returnedLines, refundMethod, supervisor, reason }) => {
      if (!assertStorageQuotaAvailable()) {
        throw new Error(
          `Storage limit reached (${shopQuotas.maxStorageMB} MB). Please contact your POS Administrator to upgrade your storage plan.`
        );
      }
      const validLines = returnedLines.filter((r) => r.returnQty > 0);
      const refundDocLines: DocumentLineItem[] = validLines.map(({ line, returnQty, restockUndamaged }) => {
        const ratio = line.quantity > 0 ? returnQty / line.quantity : 0;
        const gross = roundMoney(line.unitPrice * returnQty);
        const tax = roundMoney(line.taxAmount * ratio);
        const total = roundMoney(line.lineTotal * ratio);
        const cost = roundMoney(line.costPrice * returnQty);
        return {
          ...line,
          lineId: makeId('ref-line'),
          quantity: line.isWeighed ? roundWeight(returnQty) : returnQty,
          grossSubtotal: gross,
          mrpSubtotal: roundMoney(line.mrp * returnQty),
          promoDiscountAmount: roundMoney((line.promoDiscountAmount || 0) * ratio),
          discountAmount: roundMoney(line.discountAmount * ratio),
          netBeforeTax: roundMoney(total - tax),
          taxAmount: tax,
          lineTotal: total,
          lineCost: cost,
          restockUndamaged,
        };
      });

      const subtotal = roundMoney(refundDocLines.reduce((s, l) => s + l.grossSubtotal, 0));
      const taxTotal = roundMoney(refundDocLines.reduce((s, l) => s + l.taxAmount, 0));
      const grandTotal = roundMoney(refundDocLines.reduce((s, l) => s + l.lineTotal, 0));
      const totalCost = roundMoney(refundDocLines.reduce((s, l) => s + l.lineCost, 0));

      const restockItems = validLines
        .filter((r) => r.restockUndamaged)
        .map((r) => ({
          productId: r.line.productId,
          quantity: r.returnQty,
          isWeighed: r.line.isWeighed,
          ...(r.line.variantId ? { variantId: r.line.variantId } : {}),
        }));

      setActiveTerminalPrefix(terminalShortCode);

      const docItem = await provider.executeRefundTransaction({
        draftDocument: {
          id: generateUniqueDocumentId(),
          type: '220',
          status: 'completed',
          createdAt: new Date().toISOString(),
          branchId: activeBranch.id,
          branchName: activeBranch.name,
          registerId: activeRegister.id,
          registerName: activeRegister.name,
          cashierId: activeCashier?.id ?? supervisor.id,
          cashierName: activeCashier?.name ?? supervisor.name,
          customerId: originalSale.customerId,
          customerName: originalSale.customerName,
          entityId: originalSale.entityId ?? originalSale.customerId,
          entityName: originalSale.entityName ?? originalSale.customerName,
          relatedDocumentNumber: originalSale.documentNumber,
          priceTier: originalSale.priceTier,
          taxExempt: originalSale.taxExempt,
          items: refundDocLines,
          mrpTotal: roundMoney(refundDocLines.reduce((s, l) => s + l.mrpSubtotal, 0)),
          subtotal,
          itemDiscountsTotal: roundMoney(refundDocLines.reduce((s, l) => s + l.discountAmount, 0)),
          promoDiscountsTotal: 0,
          cartDiscount: null,
          cartDiscountAmount: 0,
          totalSavings: 0,
          taxTotal,
          grandTotal,
          totalCost,
          grossProfit: roundMoney(grandTotal - taxTotal - totalCost),
          payments: [
            {
              id: makeId('ref-pay'),
              method: refundMethod,
              amount: grandTotal,
              reference: `Refund of ${originalSale.documentNumber}`,
            },
          ],
          totalPaid: grandTotal,
          changeDue: 0,
          approvedBy: supervisor.name,
          note: reason?.trim() || `Return from ${originalSale.documentNumber}`,
        },
        restockItems,
        creditReversed: refundMethod === 'credit' ? grandTotal : 0,
      });

      void logAuditEvent({
        action: 'void_sale',
        detail: `Issued refund ${docItem.documentNumber} for ${originalSale.documentNumber} (${refundMethod}) — Approved by ${supervisor.name}${reason?.trim() ? ` · Reason: ${reason.trim()}` : ''}`,
        amount: docItem.grandTotal,
        staffId: activeCashier?.id ?? supervisor.id,
        staffName: activeCashier?.name ?? supervisor.name,
        role: activeCashier?.role ?? supervisor.role,
        branchId: activeBranch.id,
      });

      showToast(
        'warning',
        `Refund ${docItem.documentNumber} issued (${formatMoney(docItem.grandTotal)}) · ${restockItems.length} item(s) restocked`
      );
      return docItem;
    },
    [
      activeBranch,
      activeRegister,
      terminalShortCode,
      activeCashier,
      provider,
      logAuditEvent,
      showToast,
      assertStorageQuotaAvailable,
      shopQuotas.maxStorageMB,
    ]
  );

  // --- Atomic Supplier Purchase / GRN (`100-XXXXX`) ---
  const createPurchaseGRN: POSContextValue['createPurchaseGRN'] = useCallback(
    async ({ supplierId, supplierName, note, lines }) => {
      if (!assertStorageQuotaAvailable()) {
        throw new Error(
          `Storage limit reached (${shopQuotas.maxStorageMB} MB). Please contact your POS Administrator to upgrade your storage plan.`
        );
      }
      const docLines: DocumentLineItem[] = lines.map((l) => {
        const lineTotal = roundMoney(l.costPrice * l.quantity);
        return {
          lineId: makeId('grn-line'),
          productId: l.product.id,
          sku: l.product.sku,
          name: l.product.name,
          categoryId: l.product.categoryId,
          unit: l.product.unit,
          isWeighed: l.product.isWeighed,
          quantity: l.quantity,
          packMultiplier: 1,
          mrp: l.product.mrp,
          retailPrice: l.product.retailPrice,
          wholesalePrice: l.product.wholesalePrice,
          vipPrice: l.product.vipPrice,
          costPrice: roundMoney(l.costPrice),
          unitPrice: roundMoney(l.costPrice),
          taxRate: 0,
          discount: null,
          grossSubtotal: lineTotal,
          mrpSubtotal: roundMoney(l.product.mrp * l.quantity),
          promoDiscountAmount: 0,
          discountAmount: 0,
          netBeforeTax: lineTotal,
          taxAmount: 0,
          lineTotal,
          lineCost: lineTotal,
          batchNumber: l.batchNumber,
          expiryDate: l.expiryDate,
        };
      });

      const grandTotal = roundMoney(docLines.reduce((s, l) => s + l.lineTotal, 0));

      setActiveTerminalPrefix(terminalShortCode);

      const docItem = await provider.executePurchaseGRNTransaction({
        draftDocument: {
          id: generateUniqueDocumentId(),
          type: '100',
          status: 'completed',
          createdAt: new Date().toISOString(),
          branchId: activeBranch.id,
          branchName: activeBranch.name,
          registerId: activeRegister.id,
          registerName: activeRegister.name,
          cashierId: activeCashier?.id ?? 'staff-admin',
          cashierName: activeCashier?.name ?? 'Admin',
          customerId: null,
          customerName: null,
          entityId: supplierId,
          entityName: supplierName,
          priceTier: 'wholesale',
          items: docLines,
          mrpTotal: roundMoney(docLines.reduce((s, l) => s + l.mrpSubtotal, 0)),
          subtotal: grandTotal,
          itemDiscountsTotal: 0,
          promoDiscountsTotal: 0,
          cartDiscount: null,
          cartDiscountAmount: 0,
          totalSavings: 0,
          taxTotal: 0,
          grandTotal,
          totalCost: grandTotal,
          grossProfit: 0,
          payments: [],
          totalPaid: grandTotal,
          changeDue: 0,
          note: note?.trim() || undefined,
        },
        receivedLines: lines.map((l) => ({
          productId: l.product.id,
          quantity: l.quantity,
          costPrice: l.costPrice,
          batchNumber: l.batchNumber,
          expiryDate: l.expiryDate,
          supplierId: supplierId ?? undefined,
        })),
      });

      showToast('success', `GRN ${docItem.documentNumber} posted · Stock & batches updated`);
      return docItem;
    },
    [
      activeBranch,
      activeRegister,
      terminalShortCode,
      activeCashier,
      provider,
      showToast,
      assertStorageQuotaAvailable,
      shopQuotas.maxStorageMB,
    ]
  );

  // --- Atomic Inventory Count (`300-XXXXX`) ---
  const createInventoryCount: POSContextValue['createInventoryCount'] = useCallback(
    async ({ note, counts }) => {
      if (!assertStorageQuotaAvailable()) {
        throw new Error(
          `Storage limit reached (${shopQuotas.maxStorageMB} MB). Please contact your POS Administrator to upgrade your storage plan.`
        );
      }
      const docLines: DocumentLineItem[] = counts.map(({ product, countedQty }) => {
        const variance = roundWeight(countedQty - product.stockQty);
        const varianceCost = roundMoney(variance * product.costPrice);
        return {
          lineId: makeId('cnt-line'),
          productId: product.id,
          sku: product.sku,
          name: product.name,
          categoryId: product.categoryId,
          unit: product.unit,
          isWeighed: product.isWeighed,
          quantity: variance,
          expectedQty: product.stockQty,
          countedQty,
          mrp: product.mrp,
          retailPrice: product.retailPrice,
          wholesalePrice: product.wholesalePrice,
          vipPrice: product.vipPrice,
          costPrice: product.costPrice,
          unitPrice: product.costPrice,
          taxRate: 0,
          discount: null,
          grossSubtotal: varianceCost,
          mrpSubtotal: roundMoney(variance * product.mrp),
          promoDiscountAmount: 0,
          discountAmount: 0,
          netBeforeTax: varianceCost,
          taxAmount: 0,
          lineTotal: varianceCost,
          lineCost: varianceCost,
        };
      });

      const grandTotal = roundMoney(docLines.reduce((s, l) => s + l.lineTotal, 0));

      setActiveTerminalPrefix(terminalShortCode);

      const docItem = await provider.executeInventoryCountTransaction({
        draftDocument: {
          id: generateUniqueDocumentId(),
          type: '300',
          status: 'completed',
          createdAt: new Date().toISOString(),
          branchId: activeBranch.id,
          branchName: activeBranch.name,
          registerId: activeRegister.id,
          registerName: activeRegister.name,
          cashierId: activeCashier?.id ?? 'staff-admin',
          cashierName: activeCashier?.name ?? 'Admin',
          customerId: null,
          customerName: null,
          entityId: null,
          entityName: null,
          priceTier: 'retail',
          items: docLines,
          mrpTotal: 0,
          subtotal: grandTotal,
          itemDiscountsTotal: 0,
          promoDiscountsTotal: 0,
          cartDiscount: null,
          cartDiscountAmount: 0,
          totalSavings: 0,
          taxTotal: 0,
          grandTotal,
          totalCost: grandTotal,
          grossProfit: 0,
          payments: [],
          totalPaid: 0,
          changeDue: 0,
          note: note?.trim() || 'Physical inventory count reconciliation',
        },
        adjustments: counts.map((c) => ({
          productId: c.product.id,
          countedQty: c.countedQty,
          isWeighed: c.product.isWeighed,
        })),
      });

      showToast('success', `Inventory Count ${docItem.documentNumber} reconciled`);
      return docItem;
    },
    [
      activeBranch,
      activeRegister,
      terminalShortCode,
      activeCashier,
      provider,
      showToast,
      assertStorageQuotaAvailable,
      shopQuotas.maxStorageMB,
    ]
  );

  // --- Atomic Loss & Damage (`400-XXXXX`) ---
  const createLossDamage: POSContextValue['createLossDamage'] = useCallback(
    async ({ note, entries }) => {
      if (!assertStorageQuotaAvailable()) {
        throw new Error(
          `Storage limit reached (${shopQuotas.maxStorageMB} MB). Please contact your POS Administrator to upgrade your storage plan.`
        );
      }
      const docLines: DocumentLineItem[] = entries.map(({ product, quantity }) => {
        const lineCost = roundMoney(quantity * product.costPrice);
        return {
          lineId: makeId('loss-line'),
          productId: product.id,
          sku: product.sku,
          name: product.name,
          categoryId: product.categoryId,
          unit: product.unit,
          isWeighed: product.isWeighed,
          quantity,
          mrp: product.mrp,
          retailPrice: product.retailPrice,
          wholesalePrice: product.wholesalePrice,
          vipPrice: product.vipPrice,
          costPrice: product.costPrice,
          unitPrice: product.costPrice,
          taxRate: 0,
          discount: null,
          grossSubtotal: lineCost,
          mrpSubtotal: roundMoney(quantity * product.mrp),
          promoDiscountAmount: 0,
          discountAmount: 0,
          netBeforeTax: lineCost,
          taxAmount: 0,
          lineTotal: lineCost,
          lineCost,
        };
      });

      const grandTotal = roundMoney(docLines.reduce((s, l) => s + l.lineTotal, 0));

      setActiveTerminalPrefix(terminalShortCode);

      const docItem = await provider.executeLossDamageTransaction({
        draftDocument: {
          id: generateUniqueDocumentId(),
          type: '400',
          status: 'completed',
          createdAt: new Date().toISOString(),
          branchId: activeBranch.id,
          branchName: activeBranch.name,
          registerId: activeRegister.id,
          registerName: activeRegister.name,
          cashierId: activeCashier?.id ?? 'staff-admin',
          cashierName: activeCashier?.name ?? 'Admin',
          customerId: null,
          customerName: null,
          entityId: null,
          entityName: null,
          priceTier: 'retail',
          items: docLines,
          mrpTotal: roundMoney(docLines.reduce((s, l) => s + l.mrpSubtotal, 0)),
          subtotal: grandTotal,
          itemDiscountsTotal: 0,
          promoDiscountsTotal: 0,
          cartDiscount: null,
          cartDiscountAmount: 0,
          totalSavings: 0,
          taxTotal: 0,
          grandTotal,
          totalCost: grandTotal,
          grossProfit: -grandTotal,
          payments: [],
          totalPaid: 0,
          changeDue: 0,
          note: note?.trim() || 'Shrinkage / damaged stock write-off',
        },
        deductions: entries.map((e) => ({
          productId: e.product.id,
          quantity: e.quantity,
          isWeighed: e.product.isWeighed,
        })),
      });

      showToast('warning', `Loss & Damage ${docItem.documentNumber} recorded`);
      return docItem;
    },
    [
      activeBranch,
      activeRegister,
      terminalShortCode,
      activeCashier,
      provider,
      showToast,
      assertStorageQuotaAvailable,
      shopQuotas.maxStorageMB,
    ]
  );

  // --- Cash Drawer & Shift ---
  const recordCashMovement = useCallback(
    async (type: 'cash_in' | 'cash_out', amount: number, reason: string, note?: string) => {
      const movement: CashMovement = {
        id: generateUniqueDocumentId(),
        type,
        amount: roundMoney(amount),
        reason: reason.trim(),
        note: note?.trim() || undefined,
        createdAt: new Date().toISOString(),
        branchId: activeBranch.id,
        registerId: activeRegister.id,
        cashierId: activeCashier?.id ?? 'staff-admin',
        cashierName: activeCashier?.name ?? 'Cashier',
      };
      await provider.upsert('cash_movements', movement);
      showToast(
        type === 'cash_in' ? 'success' : 'warning',
        `${type === 'cash_in' ? 'Cash In' : 'Cash Out'} ${formatMoney(amount)} recorded (${reason})`
      );
    },
    [activeBranch.id, activeRegister.id, activeCashier, provider, showToast]
  );

  // --- Operating Expenses (Client DB only) ---
  const addExpense = useCallback(
    async (
      data: Omit<ExpenseRecord, 'id' | 'monthKey' | 'createdBy' | 'createdAt' | 'updatedAt'> & {
        monthKey?: string;
        createdBy?: string;
      }
    ): Promise<ExpenseRecord | null> => {
      if (!assertStorageQuotaAvailable()) {
        return null;
      }
      const safeDate = data.date?.trim() || getTodayIsoDate();
      const safeMonthKey = data.monthKey?.trim() || safeDate.slice(0, 7);
      const record: ExpenseRecord = {
        id: generateUniqueDocumentId(),
        category: data.category,
        title: data.title.trim(),
        amount: roundMoney(Math.max(0, Number(data.amount) || 0)),
        date: safeDate,
        monthKey: safeMonthKey,
        paymentMethod: data.paymentMethod,
        staffId: data.staffId?.trim() || undefined,
        staffName: data.staffName?.trim() || undefined,
        branchId: data.branchId?.trim() || activeBranch.id,
        referenceNo: data.referenceNo?.trim() || undefined,
        notes: data.notes?.trim() || undefined,
        createdBy: data.createdBy?.trim() || activeCashier?.name || 'Admin',
        createdAt: new Date().toISOString(),
      };
      await saveExpenseToClientDb(record, provider.namespace, provider.mode === 'firebase');
      showToast('success', `Expense recorded: ${record.title} (${formatMoney(record.amount)})`);
      return record;
    },
    [assertStorageQuotaAvailable, activeBranch.id, activeCashier, provider, showToast]
  );

  const postStaffSalaryToExpense: POSContextValue['postStaffSalaryToExpense'] = useCallback(
    async (staffId, monthKey, amount, paymentMethod) => {
      const member = allStaff.find((s) => s.id === staffId) ?? staff.find((s) => s.id === staffId);
      if (!member) {
        const message = 'Staff member not found.';
        showToast('error', message);
        return { ok: false, message };
      }
      const cleanMonth = (monthKey || getTodayIsoDate().slice(0, 7)).trim();
      const duplicate = expenses.find(
        (exp) =>
          exp.category === 'employee_salary' &&
          exp.staffId === member.id &&
          exp.monthKey === cleanMonth
      );
      if (duplicate) {
        const message = `Salary already posted for ${member.name} in ${cleanMonth} (${formatMoney(duplicate.amount)}).`;
        showToast('warning', message);
        return { ok: false, message };
      }
      const cleanAmount = roundMoney(Math.max(0, Number(amount) || 0));
      if (cleanAmount <= 0) {
        const message = 'Please enter a salary amount greater than 0.';
        showToast('error', message);
        return { ok: false, message };
      }
      const created = await addExpense({
        category: 'employee_salary',
        title: `Salary — ${member.name} (${cleanMonth})`,
        amount: cleanAmount,
        date: getTodayIsoDate(),
        monthKey: cleanMonth,
        paymentMethod,
        staffId: member.id,
        staffName: member.name,
        branchId: member.branchId || activeBranch.id,
        notes: `Auto-posted payroll for ${cleanMonth}`,
      });
      if (!created) {
        const message = 'Could not post salary expense (check storage quota).';
        return { ok: false, message };
      }
      void logAuditEvent({
        action: 'blind_shift_close',
        detail: `Posted salary for "${member.name}" (${cleanMonth}, ${paymentMethod}) to Expenses`,
        amount: cleanAmount,
        branchId: member.branchId || activeBranch.id,
      });
      return {
        ok: true,
        message: `Posted ${formatMoney(cleanAmount)} salary for ${member.name} (${cleanMonth}).`,
        expense: created,
      };
    },
    [allStaff, staff, expenses, addExpense, activeBranch.id, logAuditEvent, showToast]
  );

  const updateExpense = useCallback(
    async (
      id: string,
      data: Partial<Omit<ExpenseRecord, 'id' | 'createdAt'>>
    ): Promise<ExpenseRecord | null> => {
      const existing = expenses.find((e) => e.id === id);
      if (!existing) {
        showToast('error', 'Expense record not found.');
        return null;
      }
      const nextDate = data.date !== undefined ? data.date.trim() || existing.date : existing.date;
      const nextMonthKey =
        data.monthKey !== undefined
          ? data.monthKey.trim() || nextDate.slice(0, 7)
          : data.date !== undefined
            ? nextDate.slice(0, 7)
            : existing.monthKey;
      const updated: ExpenseRecord = {
        ...existing,
        ...data,
        id: existing.id,
        title: data.title !== undefined ? data.title.trim() : existing.title,
        amount:
          data.amount !== undefined
            ? roundMoney(Math.max(0, Number(data.amount) || 0))
            : existing.amount,
        date: nextDate,
        monthKey: nextMonthKey,
        staffId:
          data.staffId !== undefined ? data.staffId?.trim() || undefined : existing.staffId,
        staffName:
          data.staffName !== undefined ? data.staffName?.trim() || undefined : existing.staffName,
        branchId:
          data.branchId !== undefined ? data.branchId?.trim() || undefined : existing.branchId,
        referenceNo:
          data.referenceNo !== undefined
            ? data.referenceNo?.trim() || undefined
            : existing.referenceNo,
        notes: data.notes !== undefined ? data.notes?.trim() || undefined : existing.notes,
        createdAt: existing.createdAt,
        updatedAt: new Date().toISOString(),
      };
      await saveExpenseToClientDb(updated, provider.namespace, provider.mode === 'firebase');
      showToast('success', `Expense updated: ${updated.title}`);
      return updated;
    },
    [expenses, provider, showToast]
  );

  const deleteExpense = useCallback(
    async (id: string): Promise<void> => {
      const target = expenses.find((item) => item.id === id);
      await deleteExpenseFromClientDb(id, provider.namespace, provider.mode === 'firebase');
      if (target) {
        void logAuditEvent({
          action: 'delete_expense',
          detail: `Deleted expense "${target.title}" (${target.category.replace(/_/g, ' ')}, ${target.date})`,
          amount: target.amount,
          branchId: target.branchId || activeBranch.id,
        });
      } else {
        void logAuditEvent({
          action: 'delete_expense',
          detail: `Deleted expense record (ID: ${id})`,
        });
      }
      showToast('warning', 'Expense deleted.');
    },
    [expenses, activeBranch.id, provider, logAuditEvent, showToast]
  );

  const triggerOpenCashDrawer = useCallback(() => {
    showToast(
      'info',
      `Cash Drawer kick pulse sent to ${activeRegister.name} (${activeRegister.code})`
    );
  }, [activeRegister, showToast]);

  const zReport = useMemo(
    () => computeZReport(documents, cashMovements, openingFloat, categories, products),
    [documents, cashMovements, openingFloat, categories, products]
  );

  const closeShiftAndStartNew = useCallback(
    async (nextFloat: number, countedCash?: number): Promise<ZReportArchive> => {
      const expectedCash = roundMoney(zReport.expectedCashInDrawer);
      const actualCount =
        typeof countedCash === 'number' && Number.isFinite(countedCash)
          ? roundMoney(countedCash)
          : expectedCash;
      const variance = roundMoney(actualCount - expectedCash);
      const archive: ZReportArchive = {
        id: generateUniqueDocumentId(),
        shiftNumber: prefixDocumentNumber(
          `Z-${new Date().getFullYear()}-${String(zReportHistory.length + 143).padStart(4, '0')}`,
          terminalShortCode
        ),
        branchId: activeBranch.id,
        branchName: activeBranch.name,
        registerId: activeRegister.id,
        registerName: activeRegister.name,
        openedAt: shiftStartedAt,
        closedAt: new Date().toISOString(),
        closedBy: activeCashier?.name ?? 'Supervisor',
        summary: zReport,
        expectedCash,
        countedCash: actualCount,
        variance,
        cashVariance: variance,
        nextOpeningFloat: roundMoney(Math.max(0, nextFloat)),
      };
      await provider.upsert('z_reports', archive);
      void logAuditEvent({
        action: 'blind_shift_close',
        detail: `Shift ${archive.shiftNumber} closed on ${activeRegister.name}${settings.blindCloseEnabled ? ' (Blind Close)' : ''} — Counted: ${formatMoney(actualCount)}, Expected: ${formatMoney(expectedCash)}, Variance: ${variance >= 0 ? '+' : ''}${formatMoney(variance)}`,
        amount: variance,
        branchId: activeBranch.id,
      });
      if (activeCashier?.id && activeCashier.role !== 'super_admin') {
        await markStaffCheckOut(activeCashier.id);
      }
      setOpeningFloat(roundMoney(Math.max(0, nextFloat)));
      setShiftStartedAt(new Date().toISOString());
      showToast(
        'success',
        `Shift ${archive.shiftNumber} archived. New shift opened with ${formatMoney(nextFloat)} float.`
      );
      return archive;
    },
    [
      zReport,
      zReportHistory.length,
      terminalShortCode,
      activeBranch,
      activeRegister,
      shiftStartedAt,
      activeCashier,
      settings.blindCloseEnabled,
      markStaffCheckOut,
      provider,
      logAuditEvent,
      showToast,
    ]
  );

  // --- Managed Documents CRUD with Automatic Stock Delta & Payment Sync ---
  const saveManagedDocument: POSContextValue['saveManagedDocument'] = useCallback(
    async (draftDoc, previousDoc = null) => {
      if (!previousDoc && !assertStorageQuotaAvailable()) {
        throw new Error(
          `Storage limit reached (${shopQuotas.maxStorageMB} MB). Please contact your POS Administrator to upgrade your storage plan.`
        );
      }
      const docDate = new Date(draftDoc.createdAt || new Date().toISOString());
      let finalNumber = draftDoc.documentNumber?.trim() || '';
      if (!finalNumber || finalNumber.includes('?')) {
        const docsForTerminal = documents
          .filter((d) => {
            if (!terminalShortCode) return true;
            return (d.documentNumber || '')
              .trim()
              .toUpperCase()
              .startsWith(`${terminalShortCode}-`);
          })
          .map((d) => ({
            ...d,
            documentNumber: stripTerminalPrefix(d.documentNumber, terminalShortCode),
          }));
        const nextSeq = getNextYearlyDocumentSequence(docsForTerminal, draftDoc.type, docDate);
        finalNumber = prefixDocumentNumber(
          formatAroniumDocumentNumber(draftDoc.type, nextSeq, docDate),
          terminalShortCode
        );
      } else if (!previousDoc) {
        finalNumber = prefixDocumentNumber(finalNumber, terminalShortCode);
      }

      const resolvedDocId = previousDoc
        ? draftDoc.id
        : isUuid(draftDoc.id)
          ? draftDoc.id
          : generateUniqueDocumentId();

      const paySummary = computeDocumentPaymentStatus(draftDoc.grandTotal, draftDoc.payments);
      const savedDoc: AroniumDocument = {
        ...draftDoc,
        id: resolvedDocId,
        documentNumber: finalNumber,
        receiptNumber: finalNumber,
        status: draftDoc.status === 'draft' ? 'completed' : draftDoc.status,
        totalPaid: paySummary.totalPaid,
        paidStatus: paySummary.paidStatus,
        changeDue: roundMoney(Math.max(0, paySummary.totalPaid - draftDoc.grandTotal)),
      };

      await provider.upsert('documents', savedDoc);

      // Apply exact stock difference (Create -> full delta, Edit -> next - prev)
      const deltas = computeStockDeltasForDocumentChange(previousDoc ?? null, savedDoc);
      for (const [productId, delta] of deltas.entries()) {
        const prod = products.find((p) => p.id === productId);
        if (!prod) continue;
        const nextQty = roundWeight(Math.max(0, prod.stockQty + delta));
        const matchedLine = savedDoc.items.find((l) => l.productId === productId);
        const nextCost =
          savedDoc.type === '100' && matchedLine && (matchedLine.priceBeforeTax ?? matchedLine.costPrice) > 0
            ? roundMoney(matchedLine.priceBeforeTax ?? matchedLine.costPrice)
            : prod.costPrice;
        await provider.upsert('products', {
          ...prod,
          stockQty: nextQty,
          stock: nextQty,
          costPrice: nextCost,
          ...(savedDoc.type === '100' && matchedLine?.manufactureDate
            ? { manufactureDate: matchedLine.manufactureDate }
            : {}),
          ...(savedDoc.type === '100' && matchedLine?.expiryDate
            ? { expiryDate: matchedLine.expiryDate }
            : {}),
        });
      }

      // Log FEFO batches on Purchase 100 items with batchNumber or expiryDate
      if (savedDoc.type === '100') {
        const existingLineIds = new Set((previousDoc?.items ?? []).map((l) => l.lineId));
        for (const line of savedDoc.items) {
          if (previousDoc && existingLineIds.has(line.lineId)) continue;
          if (!line.expiryDate && !line.batchNumber) continue;
          const fallbackExpiry = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
          const batch: ProductBatch = {
            id: makeId('batch'),
            productId: line.productId,
            batchNumber:
              line.batchNumber || `${line.sku}-${finalNumber.slice(-4)}`,
            manufactureDate: line.manufactureDate,
            expiryDate: line.expiryDate || fallbackExpiry,
            quantity: line.quantity,
            costPrice: roundMoney(line.priceBeforeTax ?? line.costPrice),
            receivedAt: savedDoc.stockDate || savedDoc.createdAt,
            supplierId: savedDoc.entityId ?? undefined,
            grnDocumentNumber: finalNumber,
            status: 'active',
          };
          await provider.upsert('productBatches', batch);
        }
      }

      showToast(
        'success',
        `Saved document ${savedDoc.documentNumber} (${paySummary.paidStatus === 'paid' ? 'Paid' : paySummary.paidStatus === 'partial' ? 'Partially Paid' : 'Unpaid'})`
      );
      return savedDoc;
    },
    [
      documents,
      products,
      provider,
      showToast,
      terminalShortCode,
      assertStorageQuotaAvailable,
      shopQuotas.maxStorageMB,
    ]
  );

  const deleteManagedDocument: POSContextValue['deleteManagedDocument'] = useCallback(
    async (doc) => {
      const deltas = computeStockDeltasForDocumentChange(doc, null);
      await provider.remove('documents', doc.id);
      for (const [productId, delta] of deltas.entries()) {
        const prod = products.find((p) => p.id === productId);
        if (!prod) continue;
        const nextQty = roundWeight(Math.max(0, prod.stockQty + delta));
        await provider.upsert('products', {
          ...prod,
          stockQty: nextQty,
          stock: nextQty,
        });
      }
      showToast('info', `Deleted document ${doc.documentNumber} and reversed stock impact`);
    },
    [products, provider, showToast]
  );

  // --- Back-Office CRUD ---
  const saveProduct = useCallback(
    async (product: Product) => {
      const existingProduct = products.find((p) => p.id === product.id);
      const isNewProduct = !existingProduct;
      if (isNewProduct && !assertStorageQuotaAvailable()) return;
      const normalized: Product = {
        ...product,
        stock: product.stockQty,
        stockQty: product.stockQty,
      };
      await provider.upsert('products', normalized);
      if (existingProduct) {
        const changes: string[] = [];
        if (roundMoney(existingProduct.retailPrice) !== roundMoney(normalized.retailPrice)) {
          changes.push(
            `Retail ${formatMoney(existingProduct.retailPrice)} → ${formatMoney(normalized.retailPrice)}`
          );
        }
        if (roundMoney(existingProduct.wholesalePrice) !== roundMoney(normalized.wholesalePrice)) {
          changes.push(
            `Wholesale ${formatMoney(existingProduct.wholesalePrice)} → ${formatMoney(normalized.wholesalePrice)}`
          );
        }
        if (roundMoney(existingProduct.costPrice) !== roundMoney(normalized.costPrice)) {
          changes.push(
            `Cost ${formatMoney(existingProduct.costPrice)} → ${formatMoney(normalized.costPrice)}`
          );
        }
        if (roundMoney(existingProduct.mrp) !== roundMoney(normalized.mrp)) {
          changes.push(
            `MRP ${formatMoney(existingProduct.mrp)} → ${formatMoney(normalized.mrp)}`
          );
        }
        if (changes.length > 0) {
          void logAuditEvent({
            action: 'price_change',
            detail: `Updated price for "${normalized.name}" (${changes.join(', ')})`,
            amount: normalized.retailPrice,
          });
        }
      }
      showToast('success', `Saved product "${normalized.name}"`);
    },
    [products, provider, logAuditEvent, showToast, assertStorageQuotaAvailable]
  );

  const deleteProduct = useCallback(
    async (id: string) => {
      const target = products.find((p) => p.id === id);
      await provider.remove('products', id);
      void logAuditEvent({
        action: 'delete_product',
        detail: target
          ? `Deleted product "${target.name}" (SKU: ${target.sku || '—'})`
          : `Deleted product (ID: ${id})`,
        amount: target?.retailPrice,
      });
      showToast('info', 'Product removed from catalog');
    },
    [products, provider, logAuditEvent, showToast]
  );

  const saveBatch = useCallback(
    async (batch: ProductBatch) => {
      await provider.upsert('productBatches', batch);
      showToast('success', `Updated batch ${batch.batchNumber}`);
    },
    [provider, showToast]
  );

  const applyBatchClearance = useCallback(
    async (batch: ProductBatch, discountPercent: number) => {
      await provider.upsert('productBatches', {
        ...batch,
        clearanceDiscountPercent: discountPercent,
      });
      const prod = products.find((p) => p.id === batch.productId);
      if (prod) {
        await provider.upsert('products', {
          ...prod,
          clearanceDiscountPercent: discountPercent,
        });
      }
      showToast(
        'warning',
        `Applied ${discountPercent}% clearance discount on batch ${batch.batchNumber}`
      );
    },
    [products, provider, showToast]
  );

  const saveCategory = useCallback(
    async (category: Category) => {
      await provider.upsert('categories', category);
      showToast('success', `Saved category "${category.name}"`);
    },
    [provider, showToast]
  );

  const deleteCategory = useCallback(
    async (id: string) => {
      await provider.remove('categories', id);
      showToast('info', 'Category deleted');
    },
    [provider, showToast]
  );

  const bulkImportProducts = useCallback(
    async (items: Product[]): Promise<number> => {
      if (items.length === 0) return 0;
      if (!assertStorageQuotaAvailable()) return 0;
      const dedupById = new Map<string, Product>();
      for (const p of items) {
        const safeStock = p.isWeighed
          ? roundWeight(Math.max(0, p.stockQty))
          : Math.max(0, Math.round(p.stockQty * 100) / 100);
        const safeName = (p.name ?? '').trim().slice(0, 195) || 'Imported Product';
        dedupById.set(p.id, {
          ...p,
          name: safeName,
          stock: safeStock,
          stockQty: safeStock,
        });
      }
      const normalized = Array.from(dedupById.values());
      const count = await provider.bulkUpsert('products', normalized);
      // Immediately reflect committed products in UI state so switching to Products shows them right away
      setProducts((prev) => {
        const merged = new Map<string, Product>();
        for (const existing of prev) merged.set(existing.id, existing);
        for (const added of normalized) merged.set(added.id, added);
        return Array.from(merged.values());
      });
      showToast('success', `${AI_DISPLAY_NAME} imported ${count} product(s)`);
      return count;
    },
    [provider, showToast, assertStorageQuotaAvailable]
  );

  const saveEntity = useCallback(
    async (entity: Entity) => {
      await provider.upsert('entities', entity);
      showToast('success', `Saved "${entity.name}"`);
    },
    [provider, showToast]
  );

  const bulkImportEntities = useCallback(
    async (items: Entity[]): Promise<number> => {
      if (items.length === 0) return 0;
      if (!assertStorageQuotaAvailable()) return 0;
      const count = await provider.bulkUpsert('entities', items);
      showToast('success', `${AI_DISPLAY_NAME} imported ${count} entity record(s)`);
      return count;
    },
    [provider, showToast, assertStorageQuotaAvailable]
  );

  const deleteEntity = useCallback(
    async (id: string) => {
      await provider.remove('entities', id);
      showToast('info', 'Entity removed');
    },
    [provider, showToast]
  );

  const receiveCreditPayment = useCallback(
    async (
      entityId: string,
      amount: number,
      method: PaymentMethod,
      note?: string,
      options?: {
        targetDocumentId?: string | null;
        nextPromiseDate?: string | null;
        reference?: string;
      }
    ) => {
      const entity = entities.find((e) => e.id === entityId);
      if (!entity || amount <= 0) return;

      const todayIso = getTodayIsoDate();
      // Compute open invoice due so customer can always pay full open Udhar even if creditBalance lags
      const openInvoiceDue = roundMoney(
        documents
          .filter(
            (d) =>
              d.type === '200' &&
              d.status === 'completed' &&
              (d.customerId === entityId || d.entityId === entityId)
          )
          .reduce((sum, d) => sum + computeCustomerSaleUdharStatus(d, todayIso).remainingDue, 0)
      );
      const maxPayable = Math.max(entity.creditBalance, openInvoiceDue);
      const cleanAmt = roundMoney(Math.min(maxPayable > 0 ? maxPayable : amount, amount));
      if (cleanAmt <= 0) return;

      // Sync linked unpaid / partial 200 Sale documents (target first, then FIFO)
      const allocResult = applyCustomerUdharPaymentToDocuments({
        customerId: entityId,
        amount: cleanAmt,
        method,
        date: todayIso,
        reference: options?.reference,
        note,
        targetDocumentId: options?.targetDocumentId ?? null,
        nextPromiseDate: options?.nextPromiseDate ?? null,
        documents,
      });

      for (const touchedDoc of allocResult.touchedDocuments) {
        await provider.upsert('documents', touchedDoc);
      }

      const invoiceRefList = allocResult.appliedAllocations
        .map((a) => a.documentNumber)
        .join(', ');
      const refCode =
        options?.reference?.trim() ||
        (invoiceRefList ? `UDHAR · ${invoiceRefList}` : `KHATA-${Date.now().toString().slice(-5)}`);
      const nextPromiseSuffix = options?.nextPromiseDate?.trim()
        ? ` · Next promise ${options.nextPromiseDate.trim()}`
        : '';

      const entry: CreditLedgerEntry = {
        id: makeId('cl'),
        date: new Date().toISOString(),
        type: 'payment',
        amount: cleanAmt,
        reference: refCode,
        method,
        note:
          (note?.trim() ||
            `Udhar installment received by ${activeCashier?.name ?? 'Staff'}${
              invoiceRefList ? ` (${invoiceRefList})` : ''
            }`) + nextPromiseSuffix,
      };

      const nextBalance = roundMoney(Math.max(0, maxPayable - cleanAmt));

      await provider.upsert('entities', {
        ...entity,
        creditBalance: Math.max(0, nextBalance),
        creditHistory: [entry, ...(entity.creditHistory ?? [])],
      });

      if (method === 'cash') {
        await recordCashMovement(
          'cash_in',
          cleanAmt,
          `Udhar Payment — ${entity.name}`,
          entry.note
        );
      } else {
        showToast('success', `Received ${formatMoney(cleanAmt)} Udhar payment from ${entity.name}`);
      }
    },
    [entities, documents, activeCashier, provider, recordCashMovement, showToast]
  );

  const saveCustomer = useCallback(
    async (customer: Customer) => {
      await saveEntity({
        ...customer,
        isCustomer: true,
        isSupplier: customer.isSupplier ?? false,
        creditLimit: customer.creditLimit ?? 500,
        creditBalance: customer.creditBalance ?? 0,
      });
    },
    [saveEntity]
  );

  const deleteCustomer = useCallback(
    async (id: string) => {
      await deleteEntity(id);
    },
    [deleteEntity]
  );

  const savePromotion = useCallback(
    async (promo: Promotion) => {
      await provider.upsert('promotions', promo);
      showToast('success', `Saved promotion "${promo.name}"`);
    },
    [provider, showToast]
  );

  const deletePromotion = useCallback(
    async (id: string) => {
      await provider.remove('promotions', id);
      showToast('info', 'Promotion removed');
    },
    [provider, showToast]
  );

  const executeAIAgentAction: POSContextValue['executeAIAgentAction'] = useCallback(
    async (action: AIAgentAction) => {
      const roleKey = String(activeCashier?.role || '').trim().toLowerCase();
      const isOwnerOrAdmin =
        roleKey === 'owner' || roleKey === 'admin' || roleKey === 'super_admin';
      if (!isOwnerOrAdmin) {
        const message = 'Only Owner or Admin accounts can execute Grafino AI Agent actions.';
        showToast('warning', message);
        return { ok: false, message };
      }

      if (action.type === 'ADD_EXPENSE') {
        const { title, category, amount, paymentMethod, date, notes } = action.payload;
        const cleanTitle = title.trim();
        const cleanAmount = roundMoney(Math.max(0, Number(amount) || 0));
        if (!cleanTitle || cleanAmount <= 0) {
          const message = 'Invalid expense title or amount.';
          showToast('error', message);
          return { ok: false, message };
        }
        const validCategories: ExpenseCategory[] = [
          'employee_salary',
          'shop_rent',
          'godam_rent',
          'utilities',
          'maintenance',
          'transport',
          'misc',
          'other',
        ];
        const resolvedCategory: ExpenseCategory = validCategories.includes(
          category as ExpenseCategory
        )
          ? (category as ExpenseCategory)
          : 'other';
        const resolvedMethod: ExpensePaymentMethod =
          paymentMethod === 'bank'
            ? 'bank_transfer'
            : paymentMethod === 'mobile'
            ? 'easypaisa_jazzcash'
            : 'cash';

        const created = await addExpense({
          category: resolvedCategory,
          title: cleanTitle,
          amount: cleanAmount,
          date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : getTodayIsoDate(),
          paymentMethod: resolvedMethod,
          branchId: activeBranch.id,
          notes: notes?.trim() || 'Added via Grafino AI 2.0 Action Agent',
        });

        if (!created) {
          const message = 'Could not add expense (check storage quota).';
          return { ok: false, message };
        }

        void logAuditEvent({
          action: 'blind_shift_close',
          detail: `Grafino AI Agent added expense "${created.title}" (${resolvedCategory}, ${resolvedMethod})`,
          amount: created.amount,
        });
        return {
          ok: true,
          message: `Added expense "${created.title}" (${formatMoney(created.amount)}).`,
        };
      }

      if (action.type === 'UPDATE_PRODUCT_PRICE') {
        const { productId, newSalePrice, reason } = action.payload;
        const cleanPrice = roundMoney(Number(newSalePrice) || 0);
        if (cleanPrice <= 0) {
          const message = 'New sale price must be greater than 0.';
          showToast('error', message);
          return { ok: false, message };
        }
        const existing = products.find((p) => p.id === productId);
        if (!existing) {
          const message = 'Product not found in catalog.';
          showToast('error', message);
          return { ok: false, message };
        }
        const oldPrice = roundMoney(existing.retailPrice);
        const updated: Product = {
          ...existing,
          retailPrice: cleanPrice,
          mrp: existing.mrp < cleanPrice ? cleanPrice : existing.mrp,
        };
        await provider.upsert('products', updated);
        void logAuditEvent({
          action: 'price_change',
          detail: `Grafino AI Agent updated price for "${updated.name}": ${formatMoney(oldPrice)} → ${formatMoney(cleanPrice)}${reason ? ` (${reason})` : ''}`,
          amount: cleanPrice,
        });
        const message = `Updated "${updated.name}" price: ${formatMoney(oldPrice)} → ${formatMoney(cleanPrice)}.`;
        showToast('success', message);
        return { ok: true, message };
      }

      if (action.type === 'CREATE_DISCOUNT_PROMO') {
        const { name, discountPercent, productIds, reason } = action.payload;
        const cleanName = name.trim();
        const cleanPct = roundMoney(Math.min(90, Math.max(0, Number(discountPercent) || 0)));
        if (!cleanName || cleanPct <= 0) {
          const message = 'Invalid promotion name or discount percentage.';
          showToast('error', message);
          return { ok: false, message };
        }
        const matchedIds = Array.isArray(productIds)
          ? productIds.filter((id) => products.some((p) => p.id === id)).slice(0, 10)
          : [];

        if (matchedIds.length > 1) {
          for (const pid of matchedIds) {
            const prod = products.find((p) => p.id === pid);
            const promo: Promotion = {
              id: makeId('promo'),
              name: prod ? `${cleanName} — ${prod.name}` : cleanName,
              type: 'happy_hour',
              active: true,
              discountPercent: cleanPct,
              targetProductId: pid,
              targetCategoryId: null,
              minTier: 'all',
            };
            await provider.upsert('promotions', promo);
          }
        } else {
          const promo: Promotion = {
            id: makeId('promo'),
            name: cleanName,
            type: 'happy_hour',
            active: true,
            discountPercent: cleanPct,
            targetProductId: matchedIds[0] ?? null,
            targetCategoryId: null,
            minTier: 'all',
          };
          await provider.upsert('promotions', promo);
        }

        const scopeLabel =
          matchedIds.length === 0
            ? 'all products'
            : `${matchedIds.length} product${matchedIds.length === 1 ? '' : 's'}`;
        void logAuditEvent({
          action: 'manual_discount',
          detail: `Grafino AI Agent created ${cleanPct}% promo "${cleanName}" for ${scopeLabel}${reason ? ` (${reason})` : ''}`,
          amount: cleanPct,
        });
        const message = `Created ${cleanPct}% promo "${cleanName}" (${scopeLabel}).`;
        showToast('success', message);
        return { ok: true, message };
      }

      if (action.type === 'SEND_UDHAR_WHATSAPP') {
        const { customerName, phone, message: waText } = action.payload;
        let digits = String(phone || '').replace(/\D/g, '');
        if (digits.startsWith('00')) digits = digits.slice(2);
        else if (digits.length === 11 && digits.startsWith('03')) digits = `92${digits.slice(1)}`;
        else if (digits.length === 10 && digits.startsWith('3')) digits = `92${digits}`;

        const waUrl = digits
          ? `https://wa.me/${digits}?text=${encodeURIComponent(waText)}`
          : `https://wa.me/?text=${encodeURIComponent(waText)}`;

        if (typeof document !== 'undefined') {
          const anchor = document.createElement('a');
          anchor.href = waUrl;
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer';
          document.body.appendChild(anchor);
          anchor.click();
          document.body.removeChild(anchor);
        }

        void logAuditEvent({
          action: 'blind_shift_close',
          detail: `Grafino AI Agent opened WhatsApp Udhar reminder for "${customerName}" (${digits || 'no phone'})`,
          amount: action.payload.balance,
        });
        const message = digits
          ? `Opened WhatsApp reminder for ${customerName}.`
          : `Opened WhatsApp message draft for ${customerName} (select contact to send).`;
        showToast('success', message);
        return { ok: true, message };
      }

      if (action.type === 'RECEIVE_UDHAR_PAYMENT') {
        const { customerId, customerName, amount, paymentMethod, notes } = action.payload;
        const customer = entities.find((e) => e.id === customerId && e.isCustomer);
        if (!customer) {
          const message = `Customer "${customerName}" not found.`;
          showToast('error', message);
          return { ok: false, message };
        }
        const cleanAmount = roundMoney(Math.max(0, Number(amount) || 0));
        if (cleanAmount <= 0) {
          const message = 'Udhar payment amount must be greater than 0.';
          showToast('error', message);
          return { ok: false, message };
        }
        const mappedMethod: PaymentMethod =
          paymentMethod === 'bank' ? 'card' : paymentMethod === 'mobile' ? 'mobile' : 'cash';
        const noteText =
          notes?.trim() || `Udhar payment recorded via Grafino AI 2.0 (${paymentMethod})`;

        await receiveCreditPayment(customer.id, cleanAmount, mappedMethod, noteText);

        void logAuditEvent({
          action: 'blind_shift_close',
          detail: `Grafino AI Agent received Udhar payment from "${customer.name}" (${paymentMethod})`,
          amount: cleanAmount,
        });
        const message = `Received ${formatMoney(cleanAmount)} Udhar payment from ${customer.name} (${paymentMethod}).`;
        return { ok: true, message };
      }

      if (action.type === 'SEND_SUPPLIER_WHATSAPP_ORDER') {
        const { supplierName, phone, items, message: waText } = action.payload;
        let digits = String(phone || '').replace(/\D/g, '');
        if (digits.startsWith('00')) digits = digits.slice(2);
        else if (digits.length === 11 && digits.startsWith('03')) digits = `92${digits.slice(1)}`;
        else if (digits.length === 10 && digits.startsWith('3')) digits = `92${digits}`;

        const waUrl = digits
          ? `https://wa.me/${digits}?text=${encodeURIComponent(waText)}`
          : `https://wa.me/?text=${encodeURIComponent(waText)}`;

        if (typeof document !== 'undefined') {
          const anchor = document.createElement('a');
          anchor.href = waUrl;
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer';
          document.body.appendChild(anchor);
          anchor.click();
          document.body.removeChild(anchor);
        }

        const itemCount = Array.isArray(items) ? items.length : 0;
        void logAuditEvent({
          action: 'blind_shift_close',
          detail: `Grafino AI Agent opened WhatsApp order for supplier "${supplierName}" (${itemCount} item${itemCount === 1 ? '' : 's'}, ${digits || 'no phone'})`,
        });
        const message = digits
          ? `Opened WhatsApp purchase order for ${supplierName} (${itemCount} item${itemCount === 1 ? '' : 's'}).`
          : `Opened WhatsApp order draft for ${supplierName} (select contact to send).`;
        showToast('success', message);
        return { ok: true, message };
      }

      if (action.type === 'ADJUST_PRODUCT_STOCK') {
        const { productId, delta, reason } = action.payload;
        const cleanDelta = Number(delta) || 0;
        if (cleanDelta === 0) {
          const message = 'Stock adjustment quantity cannot be 0.';
          showToast('error', message);
          return { ok: false, message };
        }
        const existing = products.find((p) => p.id === productId);
        if (!existing) {
          const message = 'Product not found in catalog.';
          showToast('error', message);
          return { ok: false, message };
        }
        const currentStock =
          typeof existing.stockQty === 'number' ? existing.stockQty : existing.stock || 0;
        const nextStock = existing.isWeighed
          ? roundWeight(Math.max(0, currentStock + cleanDelta))
          : Math.max(0, Math.round((currentStock + cleanDelta) * 100) / 100);
        const updated: Product = {
          ...existing,
          stock: nextStock,
          stockQty: nextStock,
        };
        await provider.upsert('products', updated);
        const cleanReason = reason?.trim() || 'Stock adjustment via Grafino AI 2.0';
        const deltaLabel = cleanDelta > 0 ? `+${cleanDelta}` : `${cleanDelta}`;
        void logAuditEvent({
          action: 'blind_shift_close',
          detail: `Grafino AI Agent adjusted stock for "${existing.name}" (${currentStock} → ${nextStock}, ${deltaLabel}): ${cleanReason}`,
          amount: Math.abs(cleanDelta),
        });
        const message = `Adjusted "${existing.name}" stock: ${currentStock} → ${nextStock} (${deltaLabel}) · ${cleanReason}.`;
        showToast('success', message);
        return { ok: true, message };
      }

      if (action.type === 'CREATE_COMBO_PRODUCT') {
        const { name, salePrice, items } = action.payload;
        const cleanName = name.trim();
        const cleanSalePrice = roundMoney(Math.max(0, Number(salePrice) || 0));
        if (!cleanName || cleanSalePrice <= 0) {
          const message = 'Combo name and a valid sale price (> 0) are required.';
          showToast('error', message);
          return { ok: false, message };
        }
        const comboItems: ComboItem[] = [];
        for (const item of Array.isArray(items) ? items : []) {
          const child = products.find((p) => p.id === item.productId);
          const qty = Math.max(0, Number(item.qty) || 0);
          if (child && qty > 0) {
            comboItems.push({
              productId: child.id,
              name: child.name,
              qty,
            });
          }
        }
        if (comboItems.length === 0) {
          const message = 'No valid store products found for this combo bundle.';
          showToast('error', message);
          return { ok: false, message };
        }
        if (!assertStorageQuotaAvailable()) {
          return { ok: false, message: 'Storage quota reached. Could not create combo product.' };
        }

        const econ = computeComboEconomics(comboItems, products, cleanSalePrice);
        const availableStock = computeComboAvailableStock(
          { isCombo: true, comboItems, stockQty: 0 },
          products
        );
        const ean13 = generateInternalEan13();
        const comboProduct: Product = {
          id: makeId('prod'),
          sku: `COMBO-${Date.now().toString().slice(-5)}`,
          name: cleanName,
          categoryId: categories[0]?.id ?? '',
          mrp: roundMoney(Math.max(cleanSalePrice, econ.totalRetailValue)),
          retailPrice: cleanSalePrice,
          wholesalePrice: cleanSalePrice,
          vipPrice: cleanSalePrice,
          costPrice: econ.totalCost,
          taxRate: 0,
          stock: availableStock,
          stockQty: availableStock,
          minStock: 1,
          unit: 'pack',
          isWeighed: false,
          trackExpiry: false,
          color: '#7c3aed',
          barcodes: [
            {
              code: ean13,
              packMultiplier: 1,
              label: 'Combo',
            },
          ],
          isCombo: true,
          comboItems,
          active: true,
        };

        await saveProduct(comboProduct);
        void logAuditEvent({
          action: 'blind_shift_close',
          detail: `Grafino AI Agent created combo product "${cleanName}" (${comboItems.map((i) => `${i.qty}x ${i.name}`).join(', ')}) · EAN-13: ${ean13}`,
          amount: cleanSalePrice,
        });
        const message = `Created combo "${cleanName}" at ${formatMoney(cleanSalePrice)} (Barcode: ${ean13}, ${comboItems.length} item${comboItems.length === 1 ? '' : 's'}).`;
        return { ok: true, message };
      }

      return { ok: false, message: 'Unsupported AI action type.' };
    },
    [
      activeCashier,
      activeBranch.id,
      addExpense,
      assertStorageQuotaAvailable,
      categories,
      entities,
      logAuditEvent,
      products,
      provider,
      receiveCreditPayment,
      saveProduct,
      showToast,
    ]
  );

  const saveStaffMember: POSContextValue['saveStaffMember'] = useCallback(
    async (member: StaffMember) => {
      const rawRole = String(member.role || 'cashier').trim().toLowerCase();
      const normalizedRole: StaffMember['role'] =
        rawRole === 'super_admin' ||
        rawRole === 'owner' ||
        rawRole === 'admin' ||
        rawRole === 'manager' ||
        rawRole === 'cashier'
          ? (rawRole as StaffMember['role'])
          : 'cashier';
      const resolvedId = member.id?.trim() || makeId(normalizedRole);

      const targetStoreId = member.storeId?.trim() || activeStore.id;
      const targetStore = stores.find((s) => s.id === targetStoreId) ?? activeStore;
      const targetQuotas = resolveShopPlanQuotas(targetStore);
      const isIsolatedClientDb = Boolean(boundShop) || isClientFirebaseConnected();
      const existing = allStaff.find((s) => s.id === resolvedId);
      const existingRole = (existing?.role || '').toLowerCase();

      const storeScopedStaff = isIsolatedClientDb
        ? allStaff
        : allStaff.filter((s) => !s.storeId || s.storeId === targetStore.id);
      const isAddingNewOwner =
        normalizedRole === 'owner' && (!existing || existingRole !== 'owner');
      const isAddingNewCashier =
        normalizedRole === 'cashier' && (!existing || existingRole !== 'cashier');

      if (isAddingNewOwner) {
        const currentOwners = storeScopedStaff.filter(
          (s) => (s.role || '').toLowerCase() === 'owner'
        ).length;
        if (currentOwners >= targetQuotas.maxOwners) {
          const errMsg = `Your ${targetQuotas.planName} plan allows max ${targetQuotas.maxOwners} owner(s). Contact your POS Administrator to upgrade.`;
          showToast('warning', errMsg);
          return { ok: false, error: errMsg };
        }
      }

      if (isAddingNewCashier) {
        const currentCashiers = storeScopedStaff.filter(
          (s) => (s.role || '').toLowerCase() === 'cashier'
        ).length;
        if (currentCashiers >= targetQuotas.maxCashiers) {
          const errMsg = `Your ${targetQuotas.planName} plan allows max ${targetQuotas.maxCashiers} cashier(s). Contact your POS Administrator to upgrade.`;
          showToast('warning', errMsg);
          return { ok: false, error: errMsg };
        }
        const normalizedForQuota = storeScopedStaff.map((s) => ({
          ...s,
          storeId: targetStore.id,
          role: (String(s.role || 'cashier').trim().toLowerCase() as StaffMember['role']),
        }));
        const check = validateCashierCreationQuota(
          targetStore,
          normalizedForQuota,
          'cashier'
        );
        if (!check.ok) {
          showToast('warning', check.error);
          return { ok: false, error: check.error };
        }
      }

      const storeBranches = allBranches.filter((b) => b.storeId === targetStore.id);
      const effectiveBranches = storeBranches.length > 0 ? storeBranches : branches;
      const defaultBranchId =
        (activeBranchId && effectiveBranches.some((b) => b.id === activeBranchId)
          ? activeBranchId
          : effectiveBranches[0]?.id) || `${targetStore.id}-branch-main`;

      let resolvedRegisterId = member.registerId?.trim() || undefined;
      let resolvedBranchId = member.branchId?.trim() || defaultBranchId;

      if (normalizedRole === 'cashier') {
        // Auto-assign first free counter if registerId wasn't explicitly supplied
        if (!resolvedRegisterId) {
          const preferredBranches = resolvedBranchId
            ? [
                ...effectiveBranches.filter((b) => b.id === resolvedBranchId),
                ...effectiveBranches.filter((b) => b.id !== resolvedBranchId),
              ]
            : effectiveBranches;
          for (const br of preferredBranches) {
            const freeReg = br.registers.find(
              (r) =>
                !allStaff.some(
                  (s) =>
                    (!s.storeId || s.storeId === targetStore.id) &&
                    (s.role || '').toLowerCase() === 'cashier' &&
                    s.registerId === r.id &&
                    s.id !== resolvedId
                )
            );
            if (freeReg) {
              resolvedRegisterId = freeReg.id;
              resolvedBranchId = br.id;
              break;
            }
          }
        }

        const bindingCheck = validateCashierCounterBinding(
          targetStore.id,
          resolvedRegisterId,
          allStaff.map((s) => ({
            ...s,
            storeId: isIsolatedClientDb ? targetStore.id : s.storeId || targetStore.id,
            role: (String(s.role || 'cashier').trim().toLowerCase() as StaffMember['role']),
          })),
          resolvedId
        );
        if (!bindingCheck.ok) {
          showToast('warning', bindingCheck.error);
          return { ok: false, error: bindingCheck.error };
        }
      }

      const prepared = await prepareStaffMemberForStorage(
        {
          ...member,
          id: resolvedId,
          name: member.name.trim().slice(0, 145) || 'Unnamed Staff',
          role: normalizedRole,
          storeId: targetStore.id,
          branchId: resolvedBranchId,
          registerId: normalizedRole === 'cashier' ? resolvedRegisterId : undefined,
          active: typeof member.active === 'boolean' ? member.active : true,
          permissions: member.permissions ?? getDefaultPermissionsForRole(normalizedRole),
        },
        existing
      );
      const cleanPrepared = JSON.parse(JSON.stringify(prepared)) as StaffMember;

      const clientFirestore = getClientDb();
      if (provider.mode === 'firebase' && clientFirestore) {
        try {
          try {
            const clientAuthInstance = getAuth(clientFirestore.app);
            if (!clientAuthInstance.currentUser) {
              await signInAnonymously(clientAuthInstance);
            }
          } catch {
            // Proceed to setDoc; Firestore rules will report exact auth/permission failure if needed
          }
          await setDoc(doc(clientFirestore, 'staff', cleanPrepared.id), cleanPrepared, {
            merge: true,
          });
        } catch (err) {
          const errMsg =
            err instanceof Error && err.message
              ? err.message
              : 'Failed to save staff account to Client Firestore.';
          showToast('error', `Could not save staff account: ${errMsg}`);
          return { ok: false, error: errMsg };
        }
      } else {
        try {
          await provider.upsert('staff', cleanPrepared);
        } catch (err) {
          const errMsg =
            err instanceof Error && err.message
              ? err.message
              : 'Failed to save staff account.';
          showToast('error', `Could not save staff account: ${errMsg}`);
          return { ok: false, error: errMsg };
        }
      }

      setAllStaff((prev) => {
        const deduped = new Map<string, StaffMember>();
        for (const item of prev) {
          if (item?.id) deduped.set(item.id, item);
        }
        deduped.set(cleanPrepared.id, cleanPrepared);
        return Array.from(deduped.values());
      });

      showToast('success', `Saved staff account "${cleanPrepared.name}"`);
      return { ok: true };
    },
    [allStaff, allBranches, branches, activeBranchId, boundShop, stores, activeStore, provider, showToast]
  );

  const resetStaffPassword: POSContextValue['resetStaffPassword'] = useCallback(
    async (staffId: string, newPassword: string, newPin?: string) => {
      const existing = allStaff.find((s) => s.id === staffId);
      if (!existing) {
        return { ok: false, error: 'Staff account not found.' };
      }
      const cleanPassword = newPassword.trim();
      const cleanPin = newPin?.trim();
      if (!cleanPassword && !cleanPin) {
        return { ok: false, error: 'Enter a new password or a 4-digit PIN.' };
      }
      if (cleanPassword && cleanPassword.length < 6) {
        return { ok: false, error: 'Password must be at least 6 characters.' };
      }
      if (cleanPin && !/^\d{4}$/.test(cleanPin)) {
        return { ok: false, error: 'PIN must be exactly 4 digits.' };
      }

      const prepared = await prepareStaffMemberForStorage(
        {
          ...existing,
          ...(cleanPassword ? { password: cleanPassword } : {}),
          ...(cleanPin ? { pin: cleanPin } : {}),
        },
        existing
      );
      await provider.upsert('staff', prepared);
      showToast('success', `Updated credentials for "${existing.name}"`);
      return { ok: true };
    },
    [allStaff, provider, showToast]
  );

  const deleteStaffMember = useCallback(
    async (id: string) => {
      await provider.remove('staff', id);
      showToast('info', 'Staff account removed');
    },
    [provider, showToast]
  );

  const saveBranch = useCallback(
    async (branch: Branch) => {
      await provider.upsert('branches', branch);
      showToast('success', `Saved branch "${branch.name}"`);
    },
    [provider, showToast]
  );

  const saveSettings = useCallback(
    async (nextSettings: StoreSettings) => {
      const normalized: StoreSettings = {
        ...nextSettings,
        currencyCode: nextSettings.currencyCode || DEFAULT_CURRENCY_CODE,
        currencySymbol: nextSettings.currencySymbol?.trim() || DEFAULT_CURRENCY_SYMBOL,
      };
      try {
        window.localStorage.setItem('grafino_pos_pkr_migrated_v1', '1');
      } catch {
        // ignore
      }
      setActiveCurrencySymbol(normalized.currencySymbol);
      await provider.upsert('settings', normalized);
      setSettings(normalized);
      showToast('success', 'Store settings saved');
    },
    [provider, showToast]
  );

  const exportFullShopBackup = useCallback((): FullShopBackupData => {
    return {
      exportedAt: new Date().toISOString(),
      shopCode: boundShopCode || activeStore.shopCode || activeStore.code,
      shopName: activeStore.name,
      products,
      productBatches,
      categories,
      entities,
      documents,
      expenses,
      staff,
      branches,
      zReports: zReportHistory,
      cashMovements,
      promotions,
      settings,
    };
  }, [
    boundShopCode,
    activeStore.shopCode,
    activeStore.code,
    activeStore.name,
    products,
    productBatches,
    categories,
    entities,
    documents,
    expenses,
    staff,
    branches,
    zReportHistory,
    cashMovements,
    promotions,
    settings,
  ]);

  const getArchivablePaidInvoices = useCallback(
    (olderThanMonths: number): AroniumDocument[] => {
      const months = Math.max(1, Math.floor(olderThanMonths || 6));
      const cutoff = new Date();
      cutoff.setMonth(cutoff.getMonth() - months);
      const cutoffMs = cutoff.getTime();
      const todayIso = getTodayIsoDate();

      return documents.filter((docItem) => {
        if (docItem.type !== '200' || docItem.status !== 'completed') return false;
        const createdMs = new Date(docItem.createdAt).getTime();
        if (!Number.isFinite(createdMs) || createdMs >= cutoffMs) return false;
        if (docItem.paidStatus === 'unpaid' || docItem.paidStatus === 'partial') return false;
        const udharStatus = computeCustomerSaleUdharStatus(docItem, todayIso);
        if (udharStatus.remainingDue > 0.005) return false;
        return true;
      });
    },
    [documents]
  );

  const archiveOldPaidInvoices = useCallback(
    async (
      olderThanMonths: number
    ): Promise<{ archivedCount: number; archivedDocs: AroniumDocument[] }> => {
      const archivedDocs = getArchivablePaidInvoices(olderThanMonths);
      if (archivedDocs.length === 0) {
        return { archivedCount: 0, archivedDocs: [] };
      }

      const ids = archivedDocs.map((d) => d.id);
      await deleteArchivedDocumentsFromClientDb(
        ids,
        provider.namespace,
        provider.mode === 'firebase'
      );

      const idSet = new Set(ids);
      setDocuments((prev) => prev.filter((d) => !idSet.has(d.id)));

      return {
        archivedCount: archivedDocs.length,
        archivedDocs,
      };
    },
    [getArchivablePaidInvoices, provider.namespace, provider.mode]
  );

  const restoreShopBackup = useCallback(
    async (
      parsedBackup: ParsedBackupResult,
      onProgress?: (done: number, total: number) => void
    ): Promise<{ restoredCount: number }> => {
      const normalizedMap: Record<string, Array<Record<string, any>>> = {};
      const rawPayload = parsedBackup.payload || {};

      const assignCollection = (targetKey: string, items: unknown) => {
        if (!Array.isArray(items) || items.length === 0) return;
        normalizedMap[targetKey] = [...(normalizedMap[targetKey] || []), ...items];
      };

      for (const [key, items] of Object.entries(rawPayload)) {
        if (key === 'zReports') assignCollection('z_reports', items);
        else if (key === 'cashMovements') assignCollection('cash_movements', items);
        else if (key === 'product_batches') assignCollection('productBatches', items);
        else if (key === 'invoices') assignCollection('documents', items);
        else assignCollection(key, items);
      }

      if (Array.isArray(normalizedMap.documents) && normalizedMap.documents.length > 0) {
        normalizedMap.documents = normalizedMap.documents
          .filter((docItem) => Boolean(docItem) && typeof docItem === 'object' && !Array.isArray(docItem))
          .map((docItem, idx) => {
            const cleanId =
              typeof docItem.id === 'string' && docItem.id.trim()
                ? docItem.id.trim()
                : `restored-documents-${idx + 1}`;
            const cleanType =
              typeof docItem.type === 'string' && docItem.type.trim()
                ? docItem.type.trim().slice(0, 20)
                : '200';
            return {
              ...docItem,
              id: cleanId,
              type: cleanType,
            };
          });
      }

      const result = await restoreBackupToClientDb(
        normalizedMap,
        onProgress,
        provider.namespace,
        provider.mode === 'firebase' || isClientFirebaseConnected()
      );

      if (Array.isArray(normalizedMap.documents) && normalizedMap.documents.length > 0) {
        const maxSeqByType = new Map<string, number>();
        for (const docItem of normalizedMap.documents) {
          const docType =
            typeof docItem.type === 'string' && docItem.type.trim() ? docItem.type.trim() : '200';
          const rawNumber =
            typeof docItem.documentNumber === 'string' && docItem.documentNumber.trim()
              ? docItem.documentNumber.trim()
              : typeof docItem.receiptNumber === 'string' && docItem.receiptNumber.trim()
                ? docItem.receiptNumber.trim()
                : '';
          if (!rawNumber) continue;

          const escapedType = docType.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const typedMatch = rawNumber.match(new RegExp(`(?:^|-)${escapedType}-(\\d+)$`));
          const fallbackMatch = !typedMatch ? rawNumber.match(/-(\d+)$/) : null;
          const seqStr = typedMatch?.[1] ?? fallbackMatch?.[1];
          if (!seqStr) continue;

          const parsedSeq = Number.parseInt(seqStr, 10);
          if (!Number.isFinite(parsedSeq) || parsedSeq <= 0 || parsedSeq >= 1_000_000_000) {
            continue;
          }
          const prevMax = maxSeqByType.get(docType) ?? 0;
          if (parsedSeq > prevMax) {
            maxSeqByType.set(docType, parsedSeq);
          }
        }

        const clientFirestore = getClientDb();
        if (
          maxSeqByType.size > 0 &&
          clientFirestore &&
          (provider.mode === 'firebase' || isClientFirebaseConnected())
        ) {
          try {
            try {
              const clientAuthInstance = getAuth(clientFirestore.app);
              if (!clientAuthInstance.currentUser) {
                await signInAnonymously(clientAuthInstance);
              }
            } catch {
              // Proceed with existing auth context
            }

            for (const [docType, restoredMaxSeq] of maxSeqByType.entries()) {
              const counterRef = doc(clientFirestore, 'counters', `doc_${docType}`);
              const snap = await getDoc(counterRef);
              const currentSeq = snap.exists()
                ? Number((snap.data() as { seq?: number }).seq ?? 0)
                : 0;
              const safeCurrentSeq = Number.isFinite(currentSeq) ? currentSeq : 0;
              if (restoredMaxSeq > safeCurrentSeq) {
                await setDoc(
                  counterRef,
                  { seq: restoredMaxSeq, updatedAt: new Date().toISOString() },
                  { merge: true }
                );
              }
            }
          } catch (err) {
            console.warn('Could not advance document counters after backup restore:', err);
          }
        }
      }

      const mergeById = <T extends { id: string }>(prev: T[], incoming?: Array<Record<string, any>>): T[] => {
        if (!incoming || incoming.length === 0) return prev;
        const map = new Map<string, T>();
        for (const item of prev) map.set(item.id, item);
        for (const raw of incoming) {
          if (raw && typeof raw.id === 'string' && raw.id.trim()) {
            map.set(raw.id, raw as T);
          }
        }
        return Array.from(map.values());
      };

      if (normalizedMap.products) {
        setProducts((prev) =>
          mergeById<Product>(prev, normalizedMap.products).map((p) => ({
            ...p,
            vipPrice: typeof p.vipPrice === 'number' ? p.vipPrice : p.wholesalePrice,
          }))
        );
      }
      if (normalizedMap.productBatches) {
        setProductBatches((prev) =>
          mergeById<ProductBatch>(prev, normalizedMap.productBatches).sort((a, b) =>
            (a.expiryDate || '').localeCompare(b.expiryDate || '')
          )
        );
      }
      if (normalizedMap.categories) {
        setCategories((prev) =>
          mergeById<Category>(prev, normalizedMap.categories).sort(
            (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
          )
        );
      }
      if (normalizedMap.entities) {
        setEntities((prev) => mergeById<Entity>(prev, normalizedMap.entities));
      }
      if (normalizedMap.documents) {
        setDocuments((prev) =>
          mergeById<AroniumDocument>(prev, normalizedMap.documents).sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )
        );
      }
      if (normalizedMap.expenses) {
        setExpenses((prev) =>
          mergeById<ExpenseRecord>(prev, normalizedMap.expenses).sort((a, b) => {
            const dateDiff = (b.date || '').localeCompare(a.date || '');
            if (dateDiff !== 0) return dateDiff;
            return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
          })
        );
      }
      if (normalizedMap.staff) {
        setAllStaff((prev) => mergeById<StaffMember>(prev, normalizedMap.staff));
      }
      if (normalizedMap.branches) {
        setAllBranches((prev) => mergeById<Branch>(prev, normalizedMap.branches));
      }
      if (normalizedMap.z_reports) {
        setZReportHistory((prev) =>
          mergeById<ZReportArchive>(prev, normalizedMap.z_reports).sort(
            (a, b) => new Date(b.closedAt).getTime() - new Date(a.closedAt).getTime()
          )
        );
      }
      if (normalizedMap.cash_movements) {
        setCashMovements((prev) =>
          mergeById<CashMovement>(prev, normalizedMap.cash_movements).sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )
        );
      }
      if (normalizedMap.promotions) {
        setPromotions((prev) => mergeById<Promotion>(prev, normalizedMap.promotions));
      }
      if (normalizedMap.settings && normalizedMap.settings.length > 0) {
        const restoredSetting = normalizedMap.settings[0] as StoreSettings;
        if (restoredSetting && typeof restoredSetting === 'object') {
          setActiveCurrencySymbol(restoredSetting.currencySymbol || DEFAULT_CURRENCY_SYMBOL);
          setSettings(restoredSetting);
        }
      }

      return result;
    },
    [provider.namespace, provider.mode]
  );

  const seedDemoToFirestore = useCallback(async () => {
    const res = await provider.seedDemoDataToDatabase();
    clearCart();
    showToast(
      'success',
      `Seeded ${res.totalRecords} supermarket records across ${res.seededCollections} ${
        provider.mode === 'firebase' ? 'Firestore' : 'local demo'
      } collections`
    );
  }, [provider, clearCart, showToast]);

  const resetDemoCatalog = useCallback(() => {
    provider.resetDemoData();
    clearCart();
    showToast('info', 'Demo catalog and shift data restored to factory defaults');
  }, [provider, clearCart, showToast]);

  const value: POSContextValue = {
    authStage,
    isDemoMode,
    isSuperAdmin,
    adminEmail,
    stores,
    activeStore,
    allBranches,
    branches,
    activeStoreQuota,
    shopQuotas,
    currentDeviceId,
    currentDeviceLabel,
    activeBranch,
    activeRegister,
    activeCashier,
    activeView,
    setActiveView,
    activeManagementModule,
    setActiveManagementModule,
    drawerOpen,
    setDrawerOpen,
    catalogViewMode,
    setCatalogViewMode,
    syncStatus,
    isOnline,
    shiftStartedAt,
    openingFloat,
    masterProjectId,
    boundShopCode,
    boundShop,
    clientProjectId,
    licenseLockReason,
    licenseVerifying,
    licenseLogs,
    quickReturnModalOpen,
    setQuickReturnModalOpen,
    cashInOutModalOpen,
    setCashInOutModalOpen,
    zReportModalOpen,
    setZReportModalOpen,
    loginWithFirebase,
    loginWithCredentials,
    bindTerminalWithShopCode,
    unbindTerminalShop,
    recheckTerminalLicense,
    openShopCodeSetup,
    enterDemoMode,
    enterSuperAdminDemo,
    createStoreWithOwner,
    toggleStoreStatus,
    updateStoreOwnerCredentials,
    updateStoreQuotas,
    updateStoreLicenseAndFirebase,
    aiConfig,
    updateStoreAIConfig,
    resetStoreAIMonthlyUsage,
    increaseStoreAIQuota,
    deductActiveShopAICredits,
    updateTerminalAIApiKey,
    manageShopDevice,
    createStoreBranch,
    deleteStoreBranch,
    addCounterToBranch,
    removeCounterFromBranch,
    resetCashierDeviceLock,
    enterStoreAsSuperAdmin,
    selectTerminal,
    unlockWithPin,
    lockTerminal,
    logoutCompletely,
    products,
    productBatches,
    categories,
    entities,
    customers,
    suppliers,
    staff,
    allStaff,
    heldOrders,
    documents,
    sales,
    cashMovements,
    expenses,
    auditLogs,
    attendanceRecords,
    promotions,
    zReportHistory,
    settings,
    markStaffCheckIn,
    markStaffCheckOut,
    postStaffSalaryToExpense,
    logAuditEvent,
    cartItems,
    selectedLineId,
    setSelectedLineId,
    cartDiscount,
    priceTier,
    setPriceTier,
    taxExempt,
    setTaxExempt,
    attachedCustomerId,
    attachedCustomer,
    cartTotals,
    pendingVariantProduct,
    setPendingVariantProduct,
    addProductToCart,
    scanBarcode,
    updateLineQuantity,
    incrementLine,
    removeLine,
    applyItemDiscount,
    applyCartDiscount,
    attachCustomer,
    holdCurrentOrder,
    resumeHeldOrder,
    deleteHeldOrder,
    voidCurrentOrder,
    completeSale,
    createRefundDocument,
    createPurchaseGRN,
    createInventoryCount,
    createLossDamage,
    saveManagedDocument,
    deleteManagedDocument,
    clearCart,
    recordCashMovement,
    addExpense,
    updateExpense,
    deleteExpense,
    triggerOpenCashDrawer,
    zReport,
    closeShiftAndStartNew,
    saveProduct,
    bulkImportProducts,
    deleteProduct,
    saveBatch,
    applyBatchClearance,
    saveCategory,
    deleteCategory,
    saveEntity,
    bulkImportEntities,
    deleteEntity,
    receiveCreditPayment,
    saveCustomer,
    deleteCustomer,
    savePromotion,
    deletePromotion,
    executeAIAgentAction,
    saveStaffMember,
    resetStaffPassword,
    deleteStaffMember,
    saveBranch,
    saveSettings,
    exportFullShopBackup,
    getArchivablePaidInvoices,
    archiveOldPaidInvoices,
    restoreShopBackup,
    seedDemoToFirestore,
    resetDemoCatalog,
    toast,
    showToast,
    dismissToast,
  };

  return <POSContext.Provider value={value}>{children}</POSContext.Provider>;
};

export function usePOS(): POSContextValue {
  const ctx = useContext(POSContext);
  if (!ctx) {
    throw new Error('usePOS must be used inside POSProvider');
  }
  return ctx;
}
