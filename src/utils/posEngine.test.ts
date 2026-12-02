import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAJOR_CURRENCIES,
  SUPER_ADMIN_CREDENTIALS,
  authenticateAccountByEmailPassword,
  authenticateStaffByPin,
  calculateCartTotals,
  calculatePaymentSummary,
  canAccessBackOffice,
  canAuthorizeRefund,
  canAuthorizeSupervisorAction,
  canManageStoreStaff,
  classifyExpiringBatches,
  computeEan13CheckDigit,
  computeMarkupPercent,
  computePriceFromMarkup,
  computeZReport,
  deductBatchesFEFO,
  formatDocumentNumber,
  formatMoney,
  generateBarcodePattern,
  generateInternalEan13,
  getActiveCurrencySymbol,
  getDefaultPermissionsForRole,
  getNextDocumentSequence,
  getStoreQuotaUsage,
  isValidEan13,
  parseWeightEmbeddedBarcode,
  resolveScannedInput,
  setActiveCurrencySymbol,
  validateBranchCreationQuota,
  validateCashierCounterBinding,
  validateCashierCreationQuota,
  validateCashierDeviceLogin,
  validateCounterCreationQuota,
} from './posEngine';
import {
  SEED_ALL_DOCUMENTS,
  SEED_BATCHES,
  SEED_BRANCHES,
  SEED_CATEGORIES,
  SEED_DOCUMENTS,
  SEED_PRODUCTS,
  SEED_PROMOTIONS,
  SEED_STAFF,
  SEED_STORES,
} from '../data/seedData';
import {
  computeHeroSalesSeries,
  computePeriodicSummary,
  computeSecondarySalesSeries,
  filterDocumentsByDateRange,
  getPresetDateRange,
} from './dashboardAnalytics';
import {
  buildSupplierKhataLedger,
  computeDocumentLine,
  computeDocumentPaymentStatus,
  computeDocumentTotals,
  computeStockDeltasForDocumentChange,
  formatAroniumDocumentNumber,
  getNextYearlyDocumentSequence,
} from './documentsEngine';
import {
  fmtReportMoney,
  generateReport,
  getMatchingCategoryIds,
  REPORT_CATALOG,
  reportToCsv,
  type ReportDataSources,
  type ReportFilters,
} from './reportsEngine';
import {
  applyCustomerUdharPaymentToDocuments,
  buildCustomerUdharSummary,
  computeCustomerSaleUdharStatus,
} from './udharEngine';
import {
  SEED_CUSTOMER_UDHAR_DOCUMENTS,
  SEED_ENTITIES,
  SEED_SUPPLIER_DOCUMENTS,
} from '../data/seedData';
import type { AroniumDocument, CartItem, ProductBatch } from '../types/pos';

test('parseWeightEmbeddedBarcode parses prefix 20 weight in grams into kg', () => {
  const parsed = parseWeightEmbeddedBarcode('2000101012508');
  assert.ok(parsed);
  assert.equal(parsed.prefix, '20');
  assert.equal(parsed.plu, '00101');
  assert.equal(parsed.mode, 'weight_grams');
  assert.equal(parsed.weightKg, 1.25);
});

test('parseWeightEmbeddedBarcode parses prefix 21 embedded price in cents', () => {
  const parsed = parseWeightEmbeddedBarcode('2100102008980');
  assert.ok(parsed);
  assert.equal(parsed.prefix, '21');
  assert.equal(parsed.plu, '00102');
  assert.equal(parsed.mode, 'price_cents');
  assert.equal(parsed.embeddedPrice, 8.98);
});

test('parseWeightEmbeddedBarcode supports custom weight/price prefixes', () => {
  const parsed = parseWeightEmbeddedBarcode('2400101007509', '24', '25');
  assert.ok(parsed);
  assert.equal(parsed.mode, 'weight_grams');
  assert.equal(parsed.weightKg, 0.75);
});

test('resolveScannedInput resolves EAN-13 scale and carton pack multiplier', () => {
  const resWeight = resolveScannedInput('2000101012504', SEED_PRODUCTS, 'retail');
  assert.ok(resWeight);
  assert.equal(resWeight.product.sku, 'PRD-001');
  assert.equal(resWeight.quantity, 1.25);

  const resCarton = resolveScannedInput('4901234561014', SEED_PRODUCTS, 'retail');
  assert.ok(resCarton);
  assert.equal(resCarton.product.sku, 'DRY-001');
  assert.equal(resCarton.quantity, 12);
  assert.equal(resCarton.packMultiplier, 12);
});

test('formatDocumentNumber and getNextDocumentSequence produce sequential Aronium numbers', () => {
  assert.equal(formatDocumentNumber('200', 1), '200-00001');
  assert.equal(formatDocumentNumber('220', 42), '220-00042');
  assert.equal(getNextDocumentSequence(SEED_DOCUMENTS, '200'), 3);
  assert.equal(getNextDocumentSequence(SEED_DOCUMENTS, '220'), 1);
  assert.equal(getNextDocumentSequence(SEED_DOCUMENTS, '100'), 2);
});

test('deductBatchesFEFO deducts from oldest expiring active batches first', () => {
  const testBatches: ProductBatch[] = [
    {
      id: 'b-later',
      productId: 'prod-07',
      batchNumber: 'B-LATER',
      expiryDate: '2026-12-20',
      quantity: 50,
      costPrice: 1.4,
      receivedAt: '2026-11-20T00:00:00Z',
      status: 'active',
    },
    {
      id: 'b-soon',
      productId: 'prod-07',
      batchNumber: 'B-SOON',
      expiryDate: '2026-12-01',
      quantity: 10,
      costPrice: 1.4,
      receivedAt: '2026-11-18T00:00:00Z',
      status: 'active',
    },
  ];

  const { updatedBatches, touchedBatchIds } = deductBatchesFEFO(testBatches, 'prod-07', 16);
  assert.deepEqual(touchedBatchIds, ['b-soon', 'b-later']);

  const soon = updatedBatches.find((b) => b.id === 'b-soon')!;
  const later = updatedBatches.find((b) => b.id === 'b-later')!;
  assert.equal(soon.quantity, 0);
  assert.equal(soon.status, 'depleted');
  assert.equal(later.quantity, 44);
  assert.equal(later.status, 'active');
});

test('calculateCartTotals supports VIP tier, Tax Exempt, Happy Hour, and Buy-2-Get-1 promotions', () => {
  const water = SEED_PRODUCTS.find((p) => p.sku === 'BEV-001')!; // $1.10 retail, $0.95 vip, 5% tax
  const items: CartItem[] = [
    {
      lineId: 'l-bev',
      productId: water.id,
      sku: water.sku,
      name: water.name,
      categoryId: water.categoryId,
      unit: water.unit,
      isWeighed: false,
      quantity: 3, // Buy 2 Get 1 Free -> 1 unit free!
      mrp: water.mrp,
      retailPrice: water.retailPrice,
      wholesalePrice: water.wholesalePrice,
      vipPrice: water.vipPrice,
      costPrice: water.costPrice,
      taxRate: water.taxRate,
      discount: null,
    },
  ];

  // Normal taxed retail with Buy 2 Get 1 Free
  const retailWithPromo = calculateCartTotals(items, null, 'retail', false, SEED_PROMOTIONS);
  assert.equal(retailWithPromo.grossSubtotal, 3.3);
  assert.equal(retailWithPromo.promoDiscountsTotal, 1.1);
  assert.equal(retailWithPromo.subtotalAfterItemDiscounts, 2.2);
  assert.equal(retailWithPromo.taxTotal, 0.11);
  assert.equal(retailWithPromo.grandTotal, 2.31);

  // Tax-exempt VIP tier
  const vipTaxExempt = calculateCartTotals(items, null, 'vip', true, SEED_PROMOTIONS);
  assert.equal(vipTaxExempt.lines[0].unitPrice, 0.95);
  assert.equal(vipTaxExempt.taxTotal, 0);
  assert.equal(vipTaxExempt.grandTotal, 1.9);
});

test('classifyExpiringBatches buckets batches into 7, 15, and 30 day windows', () => {
  const buckets = classifyExpiringBatches(SEED_BATCHES);
  assert.ok(buckets.within7.length >= 2);
  assert.ok(buckets.within15.length >= 2);
  assert.ok(buckets.within30.length >= 1);
});

test('computeMarkupPercent and computePriceFromMarkup stay consistent', () => {
  assert.equal(computeMarkupPercent(10, 15), 50);
  assert.equal(computePriceFromMarkup(10, 50), 15);
});

test('calculatePaymentSummary handles multi-tender splits across cash, card, khata, and loyalty', () => {
  const summary = calculatePaymentSummary(100, [
    { id: 'p1', method: 'loyalty', amount: 10 },
    { id: 'p2', method: 'credit', amount: 30 },
    { id: 'p3', method: 'card', amount: 40 },
    { id: 'p4', method: 'cash', amount: 25 },
  ]);
  assert.equal(summary.totalPaid, 105);
  assert.equal(summary.remainingDue, 0);
  assert.equal(summary.changeDue, 5);
  assert.equal(summary.isSettled, true);
});

test('staff PIN authentication and supervisor RBAC enforce permissions', () => {
  const admin = authenticateStaffByPin('1234', SEED_STAFF);
  const manager = authenticateStaffByPin('2222', SEED_STAFF);
  const cashier = authenticateStaffByPin('1111', SEED_STAFF);

  assert.equal(canAuthorizeSupervisorAction(admin), true);
  assert.equal(canAuthorizeSupervisorAction(manager), true);
  assert.equal(canAuthorizeSupervisorAction(cashier), false);
  assert.equal(canAuthorizeRefund(manager), true);
  assert.equal(canAuthorizeRefund(cashier), false);
});

test('computeZReport reconciles net sales, gross profit, refunds, and expected drawer cash', () => {
  const z = computeZReport(
    SEED_DOCUMENTS,
    [
      {
        id: 'cm1',
        type: 'cash_in',
        amount: 50,
        reason: 'Float top-up',
        createdAt: new Date().toISOString(),
        branchId: 'branch-downtown',
        registerId: 'reg-c1',
        cashierId: 'staff-manager',
        cashierName: 'Marcus Vance',
      },
    ],
    250,
    SEED_CATEGORIES,
    SEED_PRODUCTS
  );

  assert.equal(z.completedSalesCount, 2);
  assert.equal(z.netSales, 79.4);
  assert.equal(z.cashSales, 20.89);
  assert.equal(z.cardSales, 58.51);
  assert.equal(z.expectedCashInDrawer, 320.89);
  assert.ok(z.grossProfit > 0);
});

test('generateBarcodePattern returns deterministic alternating bar widths', () => {
  const pattern = generateBarcodePattern('200-00001');
  assert.ok(pattern.length > 20);
  assert.ok(pattern.every((w) => w >= 1 && w <= 4));
});

test('multi-store auth authenticates Super Admin, Store Owners, and blocks suspended stores', () => {
  assert.equal(SUPER_ADMIN_CREDENTIALS.email, 'fkid.hnd11@gmail.com');
  assert.equal(SUPER_ADMIN_CREDENTIALS.password, '123456');
  assert.equal(SUPER_ADMIN_CREDENTIALS.uid, 'vwd7oT32TndttcPEos5qasJP4cY2');
  const superRes = authenticateAccountByEmailPassword(
    SUPER_ADMIN_CREDENTIALS.email,
    SUPER_ADMIN_CREDENTIALS.password,
    SEED_STAFF,
    SEED_STORES
  );
  assert.equal(superRes.ok, true);
  if (superRes.ok && superRes.kind === 'super_admin') {
    assert.equal(superRes.uid, 'vwd7oT32TndttcPEos5qasJP4cY2');
  } else {
    assert.fail('Expected super_admin auth result');
  }

  const ownerRes = authenticateAccountByEmailPassword(
    'owner@grafinopos.com',
    'owner123',
    SEED_STAFF,
    SEED_STORES
  );
  assert.equal(ownerRes.ok, true);
  if (ownerRes.ok && ownerRes.kind === 'store_user') {
    assert.equal(ownerRes.user.role, 'owner');
    assert.equal(ownerRes.store.id, 'store-flagship');
  }

  const suspendedStores = SEED_STORES.map((s) =>
    s.id === 'store-metro' ? { ...s, status: 'suspended' as const } : s
  );
  const blockedRes = authenticateAccountByEmailPassword(
    'metro@grafinopos.com',
    'metro123',
    SEED_STAFF,
    suspendedStores
  );
  assert.equal(blockedRes.ok, false);
});

test('Owner and Admin share equal full access while Cashier is restricted to POS main screen', () => {
  const ownerPerms = getDefaultPermissionsForRole('owner');
  const adminPerms = getDefaultPermissionsForRole('admin');
  const cashierPerms = getDefaultPermissionsForRole('cashier');

  assert.deepEqual(adminPerms, ownerPerms);
  assert.equal(cashierPerms.canAccessBackOffice, false);
  assert.equal(cashierPerms.canManageStaff, false);
  assert.equal(cashierPerms.canVoid, false);
  assert.equal(cashierPerms.canRefund, false);

  const owner = SEED_STAFF.find((s) => s.role === 'owner');
  const admin = SEED_STAFF.find((s) => s.role === 'admin');
  const cashier = SEED_STAFF.find((s) => s.role === 'cashier');

  assert.equal(canAccessBackOffice(owner), true);
  assert.equal(canManageStoreStaff(owner), true);
  assert.equal(canAccessBackOffice(admin), true);
  assert.equal(canManageStoreStaff(admin), true);
  assert.equal(canAccessBackOffice(cashier), false);
  assert.equal(canManageStoreStaff(cashier), false);
  assert.equal(canAuthorizeSupervisorAction(cashier), false);
  assert.equal(canAuthorizeRefund(cashier), false);
});

test('Super Admin branch and cashier quotas accurately track usage and enforce limits', () => {
  const flagship = SEED_STORES[0];
  const usage = getStoreQuotaUsage(flagship, SEED_BRANCHES, SEED_STAFF);
  assert.equal(usage.usedBranches, 2);
  assert.equal(usage.maxBranches, flagship.maxBranches);
  assert.equal(usage.usedCashiers, 1);
  assert.equal(usage.canCreateBranch, true);
  assert.equal(usage.canCreateCashier, true);

  // Strict store quota of 1 branch and 1 cashier
  const cappedStore = { ...flagship, id: 'store-cap', name: 'Capped Mart', maxBranches: 1, maxCashiers: 1 };
  const oneBranch = [{ storeId: 'store-cap' }];
  const oneCashier = [{ storeId: 'store-cap', role: 'cashier' as const }];

  const branchBlocked = validateBranchCreationQuota(cappedStore, oneBranch);
  assert.equal(branchBlocked.ok, false);

  const cashierBlocked = validateCashierCreationQuota(cappedStore, oneCashier, 'cashier');
  assert.equal(cashierBlocked.ok, false);

  // Admin role is not restricted by cashier quota
  const adminAllowed = validateCashierCreationQuota(cappedStore, oneCashier, 'admin');
  assert.equal(adminAllowed.ok, true);

  // Increasing quota unlocks branch & cashier creation
  const expandedStore = { ...cappedStore, maxBranches: 3, maxCashiers: 4 };
  assert.equal(validateBranchCreationQuota(expandedStore, oneBranch).ok, true);
  assert.equal(validateCashierCreationQuota(expandedStore, oneCashier, 'cashier').ok, true);
});

test('1 Counter = 1 Cashier quota & unique binding and 1 Device Allowed to Login are enforced', () => {
  const flagship = SEED_STORES[0];
  const usage = getStoreQuotaUsage(flagship, SEED_BRANCHES, SEED_STAFF);
  // Flagship has 2 branches * 2 counters = 4 counters, maxCounters = maxCashiers = 6
  assert.equal(usage.usedCounters, 4);
  assert.equal(usage.maxCounters, 6);
  assert.equal(usage.remainingCounters, 2);
  assert.equal(usage.canCreateCounter, true);

  // Adding 2 counters fits, adding 3 exceeds 6 (1 Counter = 1 Cashier)
  assert.equal(validateCounterCreationQuota(flagship, SEED_BRANCHES, 2).ok, true);
  assert.equal(validateCounterCreationQuota(flagship, SEED_BRANCHES, 3).ok, false);

  // reg-c1 is already bound to Priya Nair (staff-cashier) -> another cashier cannot take reg-c1
  const duplicateCounter = validateCashierCounterBinding(
    'store-flagship',
    'reg-c1',
    SEED_STAFF
  );
  assert.equal(duplicateCounter.ok, false);

  // Updating Priya Nair herself on reg-c1 is allowed, and reg-c2 is free for a new cashier
  assert.equal(
    validateCashierCounterBinding('store-flagship', 'reg-c1', SEED_STAFF, 'staff-cashier').ok,
    true
  );
  assert.equal(
    validateCashierCounterBinding('store-flagship', 'reg-c2', SEED_STAFF).ok,
    true
  );

  // 1 Device Allowed to Login per Cashier
  const cashierOpen = {
    role: 'cashier' as const,
    name: 'Priya Nair',
    activeDeviceId: null,
    activeDeviceLabel: null,
  };
  assert.equal(validateCashierDeviceLogin(cashierOpen, 'DEV-AAA111').ok, true);

  const cashierLocked = {
    role: 'cashier' as const,
    name: 'Priya Nair',
    activeDeviceId: 'DEV-AAA111',
    activeDeviceLabel: 'POS Terminal · DEV-AAA111',
  };
  // Same device re-login succeeds
  assert.equal(validateCashierDeviceLogin(cashierLocked, 'DEV-AAA111').ok, true);
  // Different second device is blocked
  const secondDevice = validateCashierDeviceLogin(cashierLocked, 'DEV-BBB222');
  assert.equal(secondDevice.ok, false);

  // Owner is not blocked by single-device cashier lock
  const owner = {
    role: 'owner' as const,
    name: 'Elena Rostova',
    activeDeviceId: 'DEV-AAA111',
    activeDeviceLabel: 'Laptop',
  };
  assert.equal(validateCashierDeviceLogin(owner, 'DEV-BBB222').ok, true);
});

test('dashboardAnalytics aggregates Daily, Monthly, Yearly, Hourly series and Periodic Reports accurately', () => {
  const now = new Date();
  const monthly = computeHeroSalesSeries(SEED_ALL_DOCUMENTS, 'monthly', now);
  assert.equal(monthly.points.length, 12);
  assert.ok(monthly.totalSales > 0);
  assert.notEqual(monthly.topPerformerLabel, '---');
  assert.ok(monthly.topPerformerAmount > 0);

  const daily = computeHeroSalesSeries(SEED_ALL_DOCUMENTS, 'daily', now);
  assert.ok(daily.points.length >= 28 && daily.points.length <= 31);
  assert.ok(daily.totalSales > 0);

  const yearly = computeHeroSalesSeries(SEED_ALL_DOCUMENTS, 'yearly', now);
  assert.equal(yearly.points.length, 5);
  assert.ok(yearly.totalSales > monthly.totalSales);

  const todayRange = getPresetDateRange('today', now);
  const todayDocs = filterDocumentsByDateRange(SEED_ALL_DOCUMENTS, todayRange.start, todayRange.end);
  const hourly = computeSecondarySalesSeries(todayDocs, SEED_ALL_DOCUMENTS, 'hourly', now);
  assert.equal(hourly.points.length, 15);
  assert.ok(hourly.points.some((p) => p.total > 0));

  const byDay = computeSecondarySalesSeries(todayDocs, SEED_ALL_DOCUMENTS, 'daily', now);
  assert.equal(byDay.points.length, 14);
  assert.ok(byDay.points.some((p) => p.total > 0));

  const yearRange = getPresetDateRange('year', now);
  const yearDocs = filterDocumentsByDateRange(SEED_ALL_DOCUMENTS, yearRange.start, yearRange.end);
  const summary = computePeriodicSummary(yearDocs, SEED_CATEGORIES);
  assert.ok(summary.totalSales > 0);
  assert.ok(summary.topProducts.length > 0);
  assert.ok(summary.topProductGroups.length > 0);
  assert.ok(summary.topCustomers.length > 0);
});

test('documentsEngine formats YY-TTT-XXXXXX numbers and computes sequential next sequence', () => {
  const dt2026 = new Date('2026-11-28T10:00:00Z');
  assert.equal(formatAroniumDocumentNumber('100', 1, dt2026), '26-100-000001');
  assert.equal(formatAroniumDocumentNumber('120', 14, dt2026), '26-120-000014');
  assert.equal(getNextYearlyDocumentSequence(SEED_SUPPLIER_DOCUMENTS, '100', dt2026), 4);
  assert.equal(getNextYearlyDocumentSequence(SEED_SUPPLIER_DOCUMENTS, '120', dt2026), 1);
});

test('documentsEngine partial payment status transitions from Unpaid -> Partial -> Paid', () => {
  const unpaid = computeDocumentPaymentStatus(15000, []);
  assert.equal(unpaid.paidStatus, 'unpaid');
  assert.equal(unpaid.isPaid, false);
  assert.equal(unpaid.remainingBalance, 15000);

  const partial = computeDocumentPaymentStatus(15000, [
    { id: 'p1', method: 'bank_transfer', amount: 10000, date: '2026-11-20' },
  ]);
  assert.equal(partial.paidStatus, 'partial');
  assert.equal(partial.isPaid, false);
  assert.equal(partial.totalPaid, 10000);
  assert.equal(partial.remainingBalance, 5000);

  const settled = computeDocumentPaymentStatus(15000, [
    { id: 'p1', method: 'bank_transfer', amount: 10000, date: '2026-11-20' },
    { id: 'p2', method: 'cash', amount: 5000, date: '2026-11-28' },
  ]);
  assert.equal(settled.paidStatus, 'paid');
  assert.equal(settled.isPaid, true);
  assert.equal(settled.totalPaid, 15000);
  assert.equal(settled.remainingBalance, 0);
});

test('documentsEngine stock sync computes exact deltas on Create, Edit, Delete, and 120 Stock Return', () => {
  const prod = SEED_PRODUCTS[0];
  const baseLine = computeDocumentLine({
    lineId: 'l-1',
    product: prod,
    quantity: 100,
    priceBeforeTax: 10,
    taxRate: 10,
    discount: null,
  });
  const purchaseV1: AroniumDocument = {
    ...SEED_SUPPLIER_DOCUMENTS[0],
    id: 'test-pur-1',
    type: '100',
    status: 'completed',
    items: [baseLine],
  };

  // Create 100 -> +100 stock
  const createDeltas = computeStockDeltasForDocumentChange(null, purchaseV1);
  assert.equal(createDeltas.get(prod.id), 100);

  // Edit 100 -> qty 100 to 130 yields +30 net delta
  const purchaseV2: AroniumDocument = {
    ...purchaseV1,
    items: [{ ...baseLine, quantity: 130 }],
  };
  const editUp = computeStockDeltasForDocumentChange(purchaseV1, purchaseV2);
  assert.equal(editUp.get(prod.id), 30);

  // Edit 100 -> qty 130 to 80 yields -50 net delta
  const purchaseV3: AroniumDocument = {
    ...purchaseV1,
    items: [{ ...baseLine, quantity: 80 }],
  };
  const editDown = computeStockDeltasForDocumentChange(purchaseV2, purchaseV3);
  assert.equal(editDown.get(prod.id), -50);

  // Delete 100 -> reverses full remaining -80 stock
  const deleteDeltas = computeStockDeltasForDocumentChange(purchaseV3, null);
  assert.equal(deleteDeltas.get(prod.id), -80);

  // Create 120 Stock Return -> deducts -25 stock
  const returnDoc: AroniumDocument = {
    ...purchaseV1,
    id: 'test-ret-1',
    type: '120',
    items: [{ ...baseLine, quantity: 25 }],
  };
  const retDeltas = computeStockDeltasForDocumentChange(null, returnDoc);
  assert.equal(retDeltas.get(prod.id), -25);
});

test('documentsEngine computes before_tax and after_tax document discounts accurately', () => {
  const prod = SEED_PRODUCTS[0];
  const line = computeDocumentLine({
    lineId: 'l-disc',
    product: prod,
    quantity: 10,
    priceBeforeTax: 100,
    taxRate: 10,
    discount: null,
  });
  assert.equal(line.netBeforeTax, 1000);
  assert.equal(line.taxAmount, 100);
  assert.equal(line.lineTotal, 1100);

  const afterTax = computeDocumentTotals([line], { type: 'percent', value: 10 }, 'after_tax');
  assert.equal(afterTax.docDiscountAmount, 110);
  assert.equal(afterTax.grandTotal, 990);

  const beforeTax = computeDocumentTotals([line], { type: 'percent', value: 10 }, 'before_tax');
  assert.equal(beforeTax.totalBeforeTax, 900);
  assert.equal(beforeTax.taxTotal, 90);
  assert.equal(beforeTax.grandTotal, 990);
});

test('buildSupplierKhataLedger calculates Total Purchases, Total Paid, Total Payable, and running balance', () => {
  const khata = buildSupplierKhataLedger('sup-2', SEED_SUPPLIER_DOCUMENTS, '2026-11-28');
  // sup-2 has 26-100-000001 ($15,000, $10,000 paid) and 26-100-000003 ($932.40, $932.40 paid)
  assert.equal(khata.totalPurchases, 15932.4);
  assert.equal(khata.totalPaid, 10932.4);
  assert.equal(khata.totalPayable, 5000);
  assert.equal(khata.unpaidDocumentCount, 1);
  assert.ok(khata.entries.length >= 4);
  assert.equal(khata.entries[khata.entries.length - 1].runningBalance, 5000);
});

test('reportsEngine generates all 26 reports, respects subgroup filtering, and exports valid CSV', () => {
  assert.equal(REPORT_CATALOG.length, 26);

  const src: ReportDataSources = {
    documents: SEED_ALL_DOCUMENTS,
    products: SEED_PRODUCTS,
    categories: SEED_CATEGORIES,
    entities: SEED_ENTITIES,
    staff: SEED_STAFF,
    branches: SEED_BRANCHES,
    cashMovements: [],
    zReportHistory: [],
    openingFloat: 250,
    shiftStartedAt: '2026-11-28T08:00:00Z',
    activeRegisterId: 'reg-c1',
    activeRegisterName: 'Counter 1',
    activeCashierName: 'Elena Rostova',
  };

  const allFilters: ReportFilters = {
    entityId: 'all',
    userId: 'all',
    registerId: 'all',
    productId: 'all',
    categoryId: 'all',
    includeSubgroups: true,
    dateFrom: '',
    dateTo: '',
  };

  // Every single catalog report runs cleanly without throwing
  for (const item of REPORT_CATALOG) {
    const rep = generateReport(item.id, allFilters, src);
    assert.equal(rep.reportId, item.id);
    assert.ok(rep.columns.length >= 3);
    assert.ok(rep.kpis.length >= 2);
  }

  // Spot check Profit & margin and Payment types and Unpaid purchases
  const profitRep = generateReport('sales_profit_margin', allFilters, src);
  assert.ok(profitRep.rows.length > 0);
  assert.ok(Number(profitRep.totals.profit) > 0);

  const payRep = generateReport('sales_payment_types', allFilters, src);
  assert.ok(payRep.rows.length > 0);
  assert.ok(Number(payRep.totals.total) > 0);

  const unpaidPur = generateReport('purchases_unpaid', allFilters, src);
  assert.ok(unpaidPur.rows.length >= 2);
  assert.equal(Number(unpaidPur.totals.balance), 5558);

  // Subgroup category resolver includes child categories when includeSubgroups = true
  const parentCat = SEED_CATEGORIES.find((c) => SEED_CATEGORIES.some((ch) => ch.parentId === c.id));
  if (parentCat) {
    const withSub = getMatchingCategoryIds(parentCat.id, true, SEED_CATEGORIES)!;
    const withoutSub = getMatchingCategoryIds(parentCat.id, false, SEED_CATEGORIES)!;
    assert.ok(withSub.size > withoutSub.size);
  }

  // CSV export contains header, rows, and TOTAL line
  const csv = reportToCsv(profitRep);
  const lines = csv.split('\n');
  assert.equal(lines.length, profitRep.rows.length + 2);
  assert.ok(lines[0].includes('Margin %'));
  assert.ok(lines[lines.length - 1].startsWith('TOTAL'));
});

test('Udhar engine tracks partial/unpaid customer sales, installments, promised dates & Unpaid sales report sync', () => {
  const hannah = SEED_ENTITIES.find((e) => e.id === 'cust-1')!;
  const bistro = SEED_ENTITIES.find((e) => e.id === 'cust-2')!;
  const todayIso = new Date().toISOString().slice(0, 10);

  // Seeded Udhar bills: Hannah ($62.50 bill, $20 paid, $42.50 due partial) and Bistro ($385 unpaid overdue)
  const hannahDoc = SEED_CUSTOMER_UDHAR_DOCUMENTS.find((d) => d.customerId === 'cust-1')!;
  const bistroDoc = SEED_CUSTOMER_UDHAR_DOCUMENTS.find((d) => d.customerId === 'cust-2')!;

  const hStatus = computeCustomerSaleUdharStatus(hannahDoc, todayIso);
  assert.equal(hStatus.collectedAmount, 20);
  assert.equal(hStatus.remainingDue, 42.5);
  assert.equal(hStatus.paidStatus, 'partial');
  assert.equal(hStatus.displayStatus, 'Partial');

  const bStatus = computeCustomerSaleUdharStatus(bistroDoc, todayIso);
  assert.equal(bStatus.collectedAmount, 0);
  assert.equal(bStatus.remainingDue, 385);
  assert.equal(bStatus.paidStatus, 'unpaid');
  assert.equal(bStatus.isOverdue, true);
  assert.equal(bStatus.displayStatus, 'Overdue');

  // Partial installment payment updates remainingDue & next promised date
  const partialRes = applyCustomerUdharPaymentToDocuments({
    customerId: hannah.id,
    amount: 22.5,
    method: 'cash',
    date: todayIso,
    targetDocumentId: hannahDoc.id,
    nextPromiseDate: '2026-12-15',
    note: 'Paid $22.50 today, promised rest Dec 15',
    documents: SEED_CUSTOMER_UDHAR_DOCUMENTS,
  });
  assert.equal(partialRes.totalApplied, 22.5);
  assert.equal(partialRes.appliedAllocations.length, 1);
  assert.equal(partialRes.appliedAllocations[0].remainingAfter, 20);
  assert.equal(partialRes.appliedAllocations[0].nextPaidStatus, 'partial');
  assert.equal(partialRes.touchedDocuments[0].dueDate, '2026-12-15');

  // Second installment settles remaining $20 and marks invoice Paid
  const finalRes = applyCustomerUdharPaymentToDocuments({
    customerId: hannah.id,
    amount: 20,
    method: 'bank_transfer',
    date: todayIso,
    targetDocumentId: hannahDoc.id,
    documents: partialRes.updatedDocuments,
  });
  assert.equal(finalRes.appliedAllocations[0].remainingAfter, 0);
  assert.equal(finalRes.appliedAllocations[0].nextPaidStatus, 'paid');

  // Build customer Udhar Khata summary after full settlement
  const settledSummary = buildCustomerUdharSummary(
    { ...hannah, creditBalance: 0 },
    finalRes.updatedDocuments,
    todayIso
  );
  assert.equal(settledSummary.remainingUdharDue, 0);
  assert.equal(settledSummary.openInvoiceCount, 0);
  assert.equal(settledSummary.totalCollected, 62.5);
  assert.ok(settledSummary.ledgerEntries.length >= 4);

  // Unpaid sales report reflects live customer balances: Hannah disappears once settled, Bistro remains $385
  const unpaidReport = generateReport(
    'sales_unpaid',
    {
      entityId: 'all',
      userId: 'all',
      registerId: 'all',
      productId: 'all',
      categoryId: 'all',
      includeSubgroups: true,
      dateFrom: '',
      dateTo: '',
    },
    {
      documents: finalRes.updatedDocuments,
      products: SEED_PRODUCTS,
      categories: SEED_CATEGORIES,
      entities: SEED_ENTITIES.map((e) => (e.id === hannah.id ? { ...e, creditBalance: 0 } : e)),
      staff: SEED_STAFF,
      branches: SEED_BRANCHES,
      cashMovements: [],
      zReportHistory: [],
      openingFloat: 200,
      shiftStartedAt: new Date().toISOString(),
      activeRegisterId: 'reg-c1',
      activeRegisterName: 'Counter 1',
      activeCashierName: 'Priya Nair',
    }
  );
  assert.equal(unpaidReport.rows.length, 1);
  assert.equal(unpaidReport.rows[0].cells.customer, bistro.name);
  assert.equal(Number(unpaidReport.totals.balance), 385);
});

test('MAJOR_CURRENCIES includes Rs. (PKR), USD, INR, EUR, GBP, AED, SAR and syncs formatMoney/fmtReportMoney', () => {
  const codes = new Set(MAJOR_CURRENCIES.map((c) => c.code));
  for (const required of ['PKR', 'USD', 'INR', 'EUR', 'GBP', 'AED', 'SAR']) {
    assert.ok(codes.has(required), `Missing major currency ${required}`);
  }
  const pkr = MAJOR_CURRENCIES.find((c) => c.code === 'PKR')!;
  assert.equal(pkr.symbol, 'Rs.');

  const prev = getActiveCurrencySymbol();
  try {
    setActiveCurrencySymbol(pkr.symbol);
    assert.equal(formatMoney(1250.5), 'Rs. 1,250.50');
    assert.equal(formatMoney(-45), '-Rs. 45.00');
    assert.equal(fmtReportMoney(1250.5), 'Rs. 1,250.50');

    setActiveCurrencySymbol('€');
    assert.equal(formatMoney(99.9), '€99.90');
    assert.equal(fmtReportMoney(1000), '€1,000.00');
  } finally {
    setActiveCurrencySymbol(prev);
  }
});

test('GS1 EAN-13 helpers (computeEan13CheckDigit, isValidEan13, generateInternalEan13) enforce Modulo-10 standard', () => {
  // Known GS1 specification vectors
  assert.equal(computeEan13CheckDigit('400638133393'), '1');
  assert.equal(computeEan13CheckDigit('590123412345'), '7');
  assert.equal(computeEan13CheckDigit('290000000001'), '8');
  assert.throws(() => computeEan13CheckDigit('12345'));
  assert.throws(() => computeEan13CheckDigit('40063813339A'));

  // isValidEan13 checks strict 13 digits + check digit match
  assert.equal(isValidEan13('4006381333931'), true);
  assert.equal(isValidEan13('5901234123457'), true);
  assert.equal(isValidEan13('4006381333930'), false); // wrong check digit
  assert.equal(isValidEan13('200-00001'), false); // receipt doc number -> CODE128 fallback
  assert.equal(isValidEan13('SKU-101'), false);

  // generateInternalEan13 uses prefix 29 + valid Modulo-10 check digit
  const generatedAuto = generateInternalEan13();
  assert.equal(generatedAuto.length, 13);
  assert.ok(generatedAuto.startsWith('29'));
  assert.equal(isValidEan13(generatedAuto), true);

  const generatedNumSeed = generateInternalEan13(42);
  assert.equal(generatedNumSeed.slice(0, 12), '290000000042');
  assert.equal(isValidEan13(generatedNumSeed), true);

  const generatedSkuSeed = generateInternalEan13('SKU-MILK-01');
  assert.ok(generatedSkuSeed.startsWith('29'));
  assert.equal(isValidEan13(generatedSkuSeed), true);
  assert.equal(generatedSkuSeed, generateInternalEan13('SKU-MILK-01'));

  // Every single barcode across SEED_PRODUCTS must be unique and valid GS1 EAN-13
  const seen = new Set<string>();
  for (const product of SEED_PRODUCTS) {
    for (const bc of product.barcodes) {
      assert.equal(
        isValidEan13(bc.code),
        true,
        `Invalid EAN-13 barcode ${bc.code} on ${product.sku}`
      );
      assert.equal(seen.has(bc.code), false, `Duplicate barcode ${bc.code}`);
      seen.add(bc.code);
    }
  }
  assert.ok(seen.size >= 50);
});





