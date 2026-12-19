import type {
  AroniumDocument,
  Branch,
  CashMovement,
  Category,
  Entity,
  ExpenseRecord,
  Product,
  StaffMember,
  ZReportArchive,
} from '../types/pos';
import { formatPaymentTypeLabel, getDocumentPaidStatus } from './documentsEngine';
import { formatMoney, roundMoney, roundWeight } from './posEngine';
import { computeCustomerSaleUdharStatus } from './udharEngine';

export type ReportSection = 'Sales' | 'Purchases & Khata' | 'Inventory & Shifts';

export type ReportId =
  | 'sales_products'
  | 'sales_product_groups'
  | 'sales_customers'
  | 'sales_tax_rates'
  | 'sales_users'
  | 'sales_item_list'
  | 'sales_payment_types'
  | 'sales_payment_types_by_users'
  | 'sales_payment_types_by_customers'
  | 'sales_refunds'
  | 'sales_invoice_list'
  | 'sales_daily'
  | 'sales_hourly'
  | 'sales_hourly_by_groups'
  | 'sales_table_or_order'
  | 'sales_profit_margin'
  | 'financial_profit_loss'
  | 'sales_unpaid'
  | 'sales_starting_cash'
  | 'sales_voided_items'
  | 'sales_collected_credit'
  | 'sales_discounts_granted'
  | 'purchases_by_supplier'
  | 'purchases_by_product'
  | 'purchases_unpaid'
  | 'inventory_stock_valuation'
  | 'shift_z_history';

export interface ReportCatalogItem {
  id: ReportId;
  section: ReportSection;
  title: string;
  description: string;
}

export const REPORT_CATALOG: ReportCatalogItem[] = [
  // Sales (all 21 Aronium-style reports)
  {
    id: 'sales_products',
    section: 'Sales',
    title: 'Products',
    description: 'Quantity sold, net sales, tax, and gross revenue per product.',
  },
  {
    id: 'sales_product_groups',
    section: 'Sales',
    title: 'Product groups',
    description: 'Sales performance rolled up by category / product group.',
  },
  {
    id: 'sales_customers',
    section: 'Sales',
    title: 'Customers',
    description: 'Sales volume, invoice count, and totals grouped by customer.',
  },
  {
    id: 'sales_tax_rates',
    section: 'Sales',
    title: 'Tax rates',
    description: 'Taxable net base and VAT / sales tax collected per tax rate.',
  },
  {
    id: 'sales_users',
    section: 'Sales',
    title: 'Users',
    description: 'Sales invoices, average basket, and revenue per cashier / user.',
  },
  {
    id: 'sales_item_list',
    section: 'Sales',
    title: 'Item list',
    description: 'Detailed line-by-line sales register across all filtered invoices.',
  },
  {
    id: 'sales_payment_types',
    section: 'Sales',
    title: 'Payment types',
    description: 'Total collected across Cash, Card, Mobile Wallet, Credit, and Loyalty.',
  },
  {
    id: 'sales_payment_types_by_users',
    section: 'Sales',
    title: 'Payment types by users',
    description: 'Payment tender totals broken down by cashier / staff member.',
  },
  {
    id: 'sales_payment_types_by_customers',
    section: 'Sales',
    title: 'Payment types by customers',
    description: 'Payment tender totals broken down by customer account.',
  },
  {
    id: 'sales_refunds',
    section: 'Sales',
    title: 'Refunds',
    description: 'Issued 220 Refund documents with returned quantities and refunded totals.',
  },
  {
    id: 'sales_invoice_list',
    section: 'Sales',
    title: 'Invoice list',
    description: 'Master register of 200 Sales invoices with customer, register, tax, and total.',
  },
  {
    id: 'sales_daily',
    section: 'Sales',
    title: 'Daily sales',
    description: 'Day-by-day receipt count, net sales, tax, and gross total.',
  },
  {
    id: 'sales_hourly',
    section: 'Sales',
    title: 'Hourly sales',
    description: 'Hourly peak sales volume, transaction counts, and average ticket.',
  },
  {
    id: 'sales_hourly_by_groups',
    section: 'Sales',
    title: 'Hourly sales by product groups',
    description: 'Hourly sales totals split across product categories.',
  },
  {
    id: 'sales_table_or_order',
    section: 'Sales',
    title: 'Table or order number',
    description: 'Sales grouped by POS counter / register and order reference.',
  },
  {
    id: 'sales_profit_margin',
    section: 'Sales',
    title: 'Profit & margin',
    description: 'Revenue, cost of goods sold (COGS), gross profit, expenses, and net profit.',
  },
  {
    id: 'financial_profit_loss',
    section: 'Sales',
    title: 'Profit & Loss / Financial Summary',
    description: 'Full P&L statement: Gross Profit minus Salaries, Shop/Godam Rent, Utilities & Other Expenses.',
  },
  {
    id: 'sales_unpaid',
    section: 'Sales',
    title: 'Unpaid sales',
    description: 'Open or partially paid customer sales invoices awaiting settlement.',
  },
  {
    id: 'sales_starting_cash',
    section: 'Sales',
    title: 'Starting cash entries',
    description: 'Register opening floats and petty cash in / cash out drawer movements.',
  },
  {
    id: 'sales_voided_items',
    section: 'Sales',
    title: 'Voided items',
    description: 'Voided sales documents and 400 Loss & Damage stock write-off items.',
  },
  {
    id: 'sales_collected_credit',
    section: 'Sales',
    title: 'Collected credit payments',
    description: 'Customer Khata / credit balance payments collected in the selected period.',
  },
  {
    id: 'sales_discounts_granted',
    section: 'Sales',
    title: 'Discounts granted',
    description: 'Item, promotional, and cart-level discounts granted across sales.',
  },

  // Purchases & Khata
  {
    id: 'purchases_by_supplier',
    section: 'Purchases & Khata',
    title: 'Purchases by supplier',
    description: 'Supplier purchase bills, returns, paid amounts, and remaining Khata payable.',
  },
  {
    id: 'purchases_by_product',
    section: 'Purchases & Khata',
    title: 'Purchases by product',
    description: 'Purchased quantities, average cost price, and total spend per product.',
  },
  {
    id: 'purchases_unpaid',
    section: 'Purchases & Khata',
    title: 'Unpaid purchases (Supplier Khata)',
    description: 'Unpaid and partially paid supplier bills with due dates and balances due.',
  },

  // Inventory & Shifts
  {
    id: 'inventory_stock_valuation',
    section: 'Inventory & Shifts',
    title: 'Stock valuation',
    description: 'Current on-hand stock valued at Cost Price vs. Retail Price.',
  },
  {
    id: 'shift_z_history',
    section: 'Inventory & Shifts',
    title: 'Shift Z-Report history',
    description: 'Archived end-of-day shift closures, expected drawer cash, and over/short variance.',
  },
];

export interface ReportFilters {
  entityId: string; // 'all' or entity id
  userId: string; // 'all' or staff id
  registerId: string; // 'all' or register id
  productId: string; // 'all' or product id
  categoryId: string; // 'all' or category id
  includeSubgroups: boolean;
  dateFrom: string; // YYYY-MM-DD or ''
  dateTo: string; // YYYY-MM-DD or ''
}

export interface ReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  format?: 'text' | 'money' | 'number' | 'percent' | 'badge';
}

export type ReportCellValue = string | number;

export interface ReportRow {
  id: string;
  cells: Record<string, ReportCellValue>;
}

export interface ReportKpi {
  label: string;
  value: string;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'danger';
}

export interface GeneratedReport {
  reportId: ReportId;
  title: string;
  section: ReportSection;
  description: string;
  generatedAt: string;
  filters: ReportFilters;
  filterSummary: string[];
  kpis: ReportKpi[];
  columns: ReportColumn[];
  rows: ReportRow[];
  totals: Record<string, ReportCellValue>;
}

export interface ReportDataSources {
  documents: AroniumDocument[];
  products: Product[];
  categories: Category[];
  entities: Entity[];
  staff: StaffMember[];
  branches: Branch[];
  cashMovements: CashMovement[];
  zReportHistory: ZReportArchive[];
  expenses?: ExpenseRecord[];
  openingFloat: number;
  shiftStartedAt: string;
  activeRegisterId: string;
  activeRegisterName: string;
  activeCashierName: string;
}

export function fmtReportMoney(n: number, symbol?: string): string {
  return formatMoney(n, symbol);
}

export function getMatchingCategoryIds(
  categoryId: string,
  includeSubgroups: boolean,
  categories: Category[]
): Set<string> | null {
  if (!categoryId || categoryId === 'all') return null;
  const result = new Set<string>([categoryId]);
  if (!includeSubgroups) return result;

  // Traverse child categories iteratively
  let added = true;
  while (added) {
    added = false;
    for (const c of categories) {
      if (c.parentId && result.has(c.parentId) && !result.has(c.id)) {
        result.add(c.id);
        added = true;
      }
    }
  }
  return result;
}

function inDateRange(iso: string, dateFrom: string, dateTo: string): boolean {
  const day = iso.slice(0, 10);
  if (dateFrom && day < dateFrom) return false;
  if (dateTo && day > dateTo) return false;
  return true;
}

function buildFilterSummary(filters: ReportFilters, src: ReportDataSources): string[] {
  const chips: string[] = [];
  if (filters.dateFrom || filters.dateTo) {
    chips.push(`Period: ${filters.dateFrom || 'Start'} → ${filters.dateTo || 'Today'}`);
  } else {
    chips.push('Period: All dates');
  }
  if (filters.entityId !== 'all') {
    const ent = src.entities.find((e) => e.id === filters.entityId);
    chips.push(`Party: ${ent?.name ?? filters.entityId}`);
  }
  if (filters.userId !== 'all') {
    const u = src.staff.find((s) => s.id === filters.userId);
    chips.push(`User: ${u?.name ?? filters.userId}`);
  }
  if (filters.registerId !== 'all') {
    const reg = src.branches.flatMap((b) => b.registers).find((r) => r.id === filters.registerId);
    chips.push(`Register: ${reg?.name ?? filters.registerId}`);
  }
  if (filters.productId !== 'all') {
    const p = src.products.find((pr) => pr.id === filters.productId);
    chips.push(`Product: ${p?.name ?? filters.productId}`);
  }
  if (filters.categoryId !== 'all') {
    const cat = src.categories.find((c) => c.id === filters.categoryId);
    chips.push(
      `Group: ${cat?.name ?? filters.categoryId}${filters.includeSubgroups ? ' (+subgroups)' : ''}`
    );
  }
  return chips;
}

export function generateReport(
  reportId: ReportId,
  filters: ReportFilters,
  src: ReportDataSources
): GeneratedReport {
  const catalog = REPORT_CATALOG.find((r) => r.id === reportId) ?? REPORT_CATALOG[0];
  const allowedCategories = getMatchingCategoryIds(
    filters.categoryId,
    filters.includeSubgroups,
    src.categories
  );
  const prodCatMap = new Map(src.products.map((p) => [p.id, p.categoryId]));
  const catNameMap = new Map(src.categories.map((c) => [c.id, c.name]));
  const filterSummary = buildFilterSummary(filters, src);

  const lineMatches = (item: { productId: string; categoryId?: string }) => {
    if (filters.productId !== 'all' && item.productId !== filters.productId) return false;
    if (allowedCategories) {
      const cid = item.categoryId ?? prodCatMap.get(item.productId) ?? '';
      if (!allowedCategories.has(cid)) return false;
    }
    return true;
  };

  const docMatchesHeader = (d: AroniumDocument) => {
    if (!inDateRange(d.createdAt, filters.dateFrom, filters.dateTo)) return false;
    if (filters.userId !== 'all' && d.cashierId !== filters.userId) return false;
    if (filters.registerId !== 'all' && d.registerId !== filters.registerId) return false;
    if (filters.entityId !== 'all') {
      const party = d.entityId ?? d.customerId ?? '';
      if (party !== filters.entityId) return false;
    }
    if (filters.productId !== 'all' || allowedCategories) {
      if (!d.items.some((i) => lineMatches(i))) return false;
    }
    return true;
  };

  const salesDocs = src.documents.filter(
    (d) => d.type === '200' && d.status === 'completed' && docMatchesHeader(d)
  );
  const refundDocs = src.documents.filter(
    (d) => d.type === '220' && d.status !== 'voided' && docMatchesHeader(d)
  );
  const purchaseDocs = src.documents.filter(
    (d) => (d.type === '100' || d.type === '120') && d.status !== 'voided' && docMatchesHeader(d)
  );

  const makeResult = (
    kpis: ReportKpi[],
    columns: ReportColumn[],
    rows: ReportRow[],
    totals: Record<string, ReportCellValue>
  ): GeneratedReport => ({
    reportId: catalog.id,
    title: catalog.title,
    section: catalog.section,
    description: catalog.description,
    generatedAt: new Date().toISOString(),
    filters,
    filterSummary,
    kpis,
    columns,
    rows,
    totals,
  });

  // 1. Products
  if (reportId === 'sales_products') {
    const map = new Map<
      string,
      { sku: string; name: string; unit: string; qty: number; net: number; tax: number; total: number }
    >();
    for (const d of salesDocs) {
      for (const l of d.items) {
        if (!lineMatches(l)) continue;
        const curr = map.get(l.productId) ?? {
          sku: l.sku,
          name: l.name,
          unit: l.unit,
          qty: 0,
          net: 0,
          tax: 0,
          total: 0,
        };
        curr.qty = roundWeight(curr.qty + l.quantity);
        curr.net = roundMoney(curr.net + l.netBeforeTax);
        curr.tax = roundMoney(curr.tax + l.taxAmount);
        curr.total = roundMoney(curr.total + l.lineTotal);
        map.set(l.productId, curr);
      }
    }
    const list = Array.from(map.values()).sort((a, b) => b.total - a.total);
    const sumQty = roundWeight(list.reduce((s, r) => s + r.qty, 0));
    const sumNet = roundMoney(list.reduce((s, r) => s + r.net, 0));
    const sumTax = roundMoney(list.reduce((s, r) => s + r.tax, 0));
    const sumTot = roundMoney(list.reduce((s, r) => s + r.total, 0));
    return makeResult(
      [
        { label: 'Products Sold', value: String(list.length) },
        { label: 'Total Quantity', value: String(sumQty) },
        { label: 'Net Before Tax', value: fmtReportMoney(sumNet) },
        { label: 'Gross Sales Total', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'sku', label: 'Code' },
        { key: 'name', label: 'Product' },
        { key: 'unit', label: 'Unit' },
        { key: 'qty', label: 'Quantity', align: 'right', format: 'number' },
        { key: 'net', label: 'Total Before Tax', align: 'right', format: 'money' },
        { key: 'tax', label: 'Tax', align: 'right', format: 'money' },
        { key: 'total', label: 'Total', align: 'right', format: 'money' },
      ],
      list.map((r) => ({ id: r.sku, cells: r })),
      { sku: 'TOTAL', name: `${list.length} product(s)`, unit: '', qty: sumQty, net: sumNet, tax: sumTax, total: sumTot }
    );
  }

  // 2. Product groups
  if (reportId === 'sales_product_groups') {
    const map = new Map<
      string,
      { group: string; qty: number; net: number; tax: number; total: number }
    >();
    for (const d of salesDocs) {
      for (const l of d.items) {
        if (!lineMatches(l)) continue;
        const cid = l.categoryId ?? prodCatMap.get(l.productId) ?? 'uncat';
        const group = catNameMap.get(cid) ?? 'Uncategorized';
        const curr = map.get(cid) ?? { group, qty: 0, net: 0, tax: 0, total: 0 };
        curr.qty = roundWeight(curr.qty + l.quantity);
        curr.net = roundMoney(curr.net + l.netBeforeTax);
        curr.tax = roundMoney(curr.tax + l.taxAmount);
        curr.total = roundMoney(curr.total + l.lineTotal);
        map.set(cid, curr);
      }
    }
    const list = Array.from(map.values()).sort((a, b) => b.total - a.total);
    const sumQty = roundWeight(list.reduce((s, r) => s + r.qty, 0));
    const sumNet = roundMoney(list.reduce((s, r) => s + r.net, 0));
    const sumTax = roundMoney(list.reduce((s, r) => s + r.tax, 0));
    const sumTot = roundMoney(list.reduce((s, r) => s + r.total, 0));
    return makeResult(
      [
        { label: 'Product Groups', value: String(list.length) },
        { label: 'Units Sold', value: String(sumQty) },
        { label: 'Tax Collected', value: fmtReportMoney(sumTax) },
        { label: 'Total Sales', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'group', label: 'Product Group' },
        { key: 'qty', label: 'Quantity', align: 'right', format: 'number' },
        { key: 'net', label: 'Total Before Tax', align: 'right', format: 'money' },
        { key: 'tax', label: 'Tax', align: 'right', format: 'money' },
        { key: 'total', label: 'Total', align: 'right', format: 'money' },
        { key: 'share', label: 'Share %', align: 'right', format: 'percent' },
      ],
      list.map((r) => ({
        id: r.group,
        cells: { ...r, share: sumTot > 0 ? roundMoney((r.total / sumTot) * 100) : 0 },
      })),
      { group: 'TOTAL', qty: sumQty, net: sumNet, tax: sumTax, total: sumTot, share: sumTot > 0 ? 100 : 0 }
    );
  }

  // 3. Customers
  if (reportId === 'sales_customers') {
    const map = new Map<
      string,
      { customer: string; invoices: number; net: number; tax: number; total: number }
    >();
    for (const d of salesDocs) {
      const key = d.customerId ?? d.entityId ?? 'walk-in';
      const name = d.customerName || d.entityName || 'Walk-in Customer';
      const curr = map.get(key) ?? { customer: name, invoices: 0, net: 0, tax: 0, total: 0 };
      curr.invoices += 1;
      curr.net = roundMoney(curr.net + (d.grandTotal - d.taxTotal));
      curr.tax = roundMoney(curr.tax + d.taxTotal);
      curr.total = roundMoney(curr.total + d.grandTotal);
      map.set(key, curr);
    }
    const list = Array.from(map.values()).sort((a, b) => b.total - a.total);
    const sumInv = list.reduce((s, r) => s + r.invoices, 0);
    const sumNet = roundMoney(list.reduce((s, r) => s + r.net, 0));
    const sumTax = roundMoney(list.reduce((s, r) => s + r.tax, 0));
    const sumTot = roundMoney(list.reduce((s, r) => s + r.total, 0));
    return makeResult(
      [
        { label: 'Customers', value: String(list.length) },
        { label: 'Invoices', value: String(sumInv) },
        { label: 'Avg Spend', value: fmtReportMoney(list.length ? sumTot / list.length : 0) },
        { label: 'Total Sales', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'customer', label: 'Customer' },
        { key: 'invoices', label: 'Invoices', align: 'right', format: 'number' },
        { key: 'net', label: 'Total Before Tax', align: 'right', format: 'money' },
        { key: 'tax', label: 'Tax', align: 'right', format: 'money' },
        { key: 'total', label: 'Total', align: 'right', format: 'money' },
      ],
      list.map((r) => ({ id: r.customer, cells: r })),
      { customer: 'TOTAL', invoices: sumInv, net: sumNet, tax: sumTax, total: sumTot }
    );
  }

  // 4. Tax rates
  if (reportId === 'sales_tax_rates') {
    const map = new Map<number, { rateLabel: string; rate: number; net: number; tax: number; total: number }>();
    for (const d of salesDocs) {
      for (const l of d.items) {
        if (!lineMatches(l)) continue;
        const rate = d.taxExempt ? 0 : l.taxRate;
        const curr = map.get(rate) ?? {
          rateLabel: rate === 0 ? '0% Exempt / Zero-Rated' : `${rate}% Standard Tax`,
          rate,
          net: 0,
          tax: 0,
          total: 0,
        };
        curr.net = roundMoney(curr.net + l.netBeforeTax);
        curr.tax = roundMoney(curr.tax + l.taxAmount);
        curr.total = roundMoney(curr.total + l.lineTotal);
        map.set(rate, curr);
      }
    }
    const list = Array.from(map.values()).sort((a, b) => a.rate - b.rate);
    const sumNet = roundMoney(list.reduce((s, r) => s + r.net, 0));
    const sumTax = roundMoney(list.reduce((s, r) => s + r.tax, 0));
    const sumTot = roundMoney(list.reduce((s, r) => s + r.total, 0));
    return makeResult(
      [
        { label: 'Tax Brackets', value: String(list.length) },
        { label: 'Taxable Base', value: fmtReportMoney(sumNet) },
        { label: 'Total Tax Collected', value: fmtReportMoney(sumTax), tone: 'primary' },
        { label: 'Gross Total', value: fmtReportMoney(sumTot) },
      ],
      [
        { key: 'rateLabel', label: 'Tax Rate' },
        { key: 'net', label: 'Total Before Tax', align: 'right', format: 'money' },
        { key: 'tax', label: 'Tax Amount', align: 'right', format: 'money' },
        { key: 'total', label: 'Total With Tax', align: 'right', format: 'money' },
      ],
      list.map((r) => ({ id: String(r.rate), cells: r })),
      { rateLabel: 'TOTAL', net: sumNet, tax: sumTax, total: sumTot }
    );
  }

  // 5. Users
  if (reportId === 'sales_users') {
    const map = new Map<
      string,
      { user: string; invoices: number; net: number; tax: number; total: number; avg: number }
    >();
    for (const d of salesDocs) {
      const curr = map.get(d.cashierId) ?? {
        user: d.cashierName,
        invoices: 0,
        net: 0,
        tax: 0,
        total: 0,
        avg: 0,
      };
      curr.invoices += 1;
      curr.net = roundMoney(curr.net + (d.grandTotal - d.taxTotal));
      curr.tax = roundMoney(curr.tax + d.taxTotal);
      curr.total = roundMoney(curr.total + d.grandTotal);
      curr.avg = roundMoney(curr.total / curr.invoices);
      map.set(d.cashierId, curr);
    }
    const list = Array.from(map.values()).sort((a, b) => b.total - a.total);
    const sumInv = list.reduce((s, r) => s + r.invoices, 0);
    const sumNet = roundMoney(list.reduce((s, r) => s + r.net, 0));
    const sumTax = roundMoney(list.reduce((s, r) => s + r.tax, 0));
    const sumTot = roundMoney(list.reduce((s, r) => s + r.total, 0));
    return makeResult(
      [
        { label: 'Active Users', value: String(list.length) },
        { label: 'Invoices', value: String(sumInv) },
        { label: 'Avg Ticket', value: fmtReportMoney(sumInv ? sumTot / sumInv : 0) },
        { label: 'Total Sales', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'user', label: 'User / Cashier' },
        { key: 'invoices', label: 'Invoices', align: 'right', format: 'number' },
        { key: 'net', label: 'Net Sales', align: 'right', format: 'money' },
        { key: 'tax', label: 'Tax', align: 'right', format: 'money' },
        { key: 'total', label: 'Total Sales', align: 'right', format: 'money' },
        { key: 'avg', label: 'Avg Basket', align: 'right', format: 'money' },
      ],
      list.map((r) => ({ id: r.user, cells: r })),
      {
        user: 'TOTAL',
        invoices: sumInv,
        net: sumNet,
        tax: sumTax,
        total: sumTot,
        avg: sumInv ? roundMoney(sumTot / sumInv) : 0,
      }
    );
  }

  // 6. Item list
  if (reportId === 'sales_item_list') {
    const rows: ReportRow[] = [];
    let sumQty = 0;
    let sumDisc = 0;
    let sumTot = 0;
    for (const d of salesDocs) {
      for (const l of d.items) {
        if (!lineMatches(l)) continue;
        sumQty = roundWeight(sumQty + l.quantity);
        sumDisc = roundMoney(sumDisc + l.discountAmount + l.promoDiscountAmount);
        sumTot = roundMoney(sumTot + l.lineTotal);
        rows.push({
          id: `${d.id}-${l.lineId}`,
          cells: {
            date: d.createdAt.slice(0, 10),
            docNum: d.documentNumber,
            sku: l.sku,
            name: l.name,
            qty: l.quantity,
            unitPrice: l.unitPrice,
            discount: roundMoney(l.discountAmount + l.promoDiscountAmount),
            total: l.lineTotal,
          },
        });
      }
    }
    return makeResult(
      [
        { label: 'Line Items', value: String(rows.length) },
        { label: 'Total Quantity', value: String(sumQty) },
        { label: 'Discounts', value: fmtReportMoney(sumDisc), tone: 'warning' },
        { label: 'Total Sales', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'date', label: 'Date' },
        { key: 'docNum', label: 'Document #' },
        { key: 'sku', label: 'Code' },
        { key: 'name', label: 'Product' },
        { key: 'qty', label: 'Qty', align: 'right', format: 'number' },
        { key: 'unitPrice', label: 'Unit Price', align: 'right', format: 'money' },
        { key: 'discount', label: 'Discount', align: 'right', format: 'money' },
        { key: 'total', label: 'Total', align: 'right', format: 'money' },
      ],
      rows,
      {
        date: 'TOTAL',
        docNum: `${rows.length} line(s)`,
        sku: '',
        name: '',
        qty: sumQty,
        unitPrice: '',
        discount: sumDisc,
        total: sumTot,
      }
    );
  }

  // 7. Payment types
  if (reportId === 'sales_payment_types') {
    const map = new Map<string, { method: string; count: number; total: number }>();
    for (const d of salesDocs) {
      for (const p of d.payments) {
        const label = formatPaymentTypeLabel(p.method);
        const curr = map.get(label) ?? { method: label, count: 0, total: 0 };
        curr.count += 1;
        curr.total = roundMoney(curr.total + p.amount);
        map.set(label, curr);
      }
    }
    const list = Array.from(map.values()).sort((a, b) => b.total - a.total);
    const sumCount = list.reduce((s, r) => s + r.count, 0);
    const sumTot = roundMoney(list.reduce((s, r) => s + r.total, 0));
    return makeResult(
      [
        { label: 'Payment Methods', value: String(list.length) },
        { label: 'Transactions', value: String(sumCount) },
        { label: 'Total Settled', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'method', label: 'Payment Type' },
        { key: 'count', label: 'Transactions', align: 'right', format: 'number' },
        { key: 'total', label: 'Total Amount', align: 'right', format: 'money' },
        { key: 'share', label: 'Share %', align: 'right', format: 'percent' },
      ],
      list.map((r) => ({
        id: r.method,
        cells: { ...r, share: sumTot > 0 ? roundMoney((r.total / sumTot) * 100) : 0 },
      })),
      { method: 'TOTAL', count: sumCount, total: sumTot, share: sumTot > 0 ? 100 : 0 }
    );
  }

  // 8. Payment types by users
  if (reportId === 'sales_payment_types_by_users') {
    const map = new Map<string, { user: string; method: string; count: number; total: number }>();
    for (const d of salesDocs) {
      for (const p of d.payments) {
        const label = formatPaymentTypeLabel(p.method);
        const key = `${d.cashierId}::${label}`;
        const curr = map.get(key) ?? { user: d.cashierName, method: label, count: 0, total: 0 };
        curr.count += 1;
        curr.total = roundMoney(curr.total + p.amount);
        map.set(key, curr);
      }
    }
    const list = Array.from(map.values()).sort((a, b) => b.total - a.total);
    const sumCount = list.reduce((s, r) => s + r.count, 0);
    const sumTot = roundMoney(list.reduce((s, r) => s + r.total, 0));
    return makeResult(
      [
        { label: 'User/Tender Pairs', value: String(list.length) },
        { label: 'Payments Logged', value: String(sumCount) },
        { label: 'Total Collected', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'user', label: 'User / Cashier' },
        { key: 'method', label: 'Payment Type' },
        { key: 'count', label: 'Count', align: 'right', format: 'number' },
        { key: 'total', label: 'Total Amount', align: 'right', format: 'money' },
      ],
      list.map((r) => ({ id: `${r.user}-${r.method}`, cells: r })),
      { user: 'TOTAL', method: '', count: sumCount, total: sumTot }
    );
  }

  // 9. Payment types by customers
  if (reportId === 'sales_payment_types_by_customers') {
    const map = new Map<string, { customer: string; method: string; count: number; total: number }>();
    for (const d of salesDocs) {
      const cust = d.customerName || d.entityName || 'Walk-in Customer';
      for (const p of d.payments) {
        const label = formatPaymentTypeLabel(p.method);
        const key = `${cust}::${label}`;
        const curr = map.get(key) ?? { customer: cust, method: label, count: 0, total: 0 };
        curr.count += 1;
        curr.total = roundMoney(curr.total + p.amount);
        map.set(key, curr);
      }
    }
    const list = Array.from(map.values()).sort((a, b) => b.total - a.total);
    const sumCount = list.reduce((s, r) => s + r.count, 0);
    const sumTot = roundMoney(list.reduce((s, r) => s + r.total, 0));
    return makeResult(
      [
        { label: 'Customer/Tender Pairs', value: String(list.length) },
        { label: 'Transactions', value: String(sumCount) },
        { label: 'Total Collected', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'customer', label: 'Customer' },
        { key: 'method', label: 'Payment Type' },
        { key: 'count', label: 'Count', align: 'right', format: 'number' },
        { key: 'total', label: 'Total Amount', align: 'right', format: 'money' },
      ],
      list.map((r) => ({ id: `${r.customer}-${r.method}`, cells: r })),
      { customer: 'TOTAL', method: '', count: sumCount, total: sumTot }
    );
  }

  // 10. Refunds
  if (reportId === 'sales_refunds') {
    const rows: ReportRow[] = refundDocs.map((d) => ({
      id: d.id,
      cells: {
        date: d.createdAt.slice(0, 10),
        docNum: d.documentNumber,
        refDoc: d.relatedDocumentNumber || '—',
        customer: d.customerName || d.entityName || 'Walk-in Customer',
        cashier: d.cashierName,
        itemsCount: d.items.reduce((s, i) => s + i.quantity, 0),
        total: d.grandTotal,
      },
    }));
    const sumTot = roundMoney(refundDocs.reduce((s, d) => s + d.grandTotal, 0));
    return makeResult(
      [
        { label: 'Refund Documents', value: String(refundDocs.length) },
        { label: 'Total Refunded', value: fmtReportMoney(sumTot), tone: 'warning' },
      ],
      [
        { key: 'date', label: 'Date' },
        { key: 'docNum', label: 'Refund #' },
        { key: 'refDoc', label: 'Original Sale #' },
        { key: 'customer', label: 'Customer' },
        { key: 'cashier', label: 'Processed By' },
        { key: 'itemsCount', label: 'Returned Qty', align: 'right', format: 'number' },
        { key: 'total', label: 'Refund Total', align: 'right', format: 'money' },
      ],
      rows,
      {
        date: 'TOTAL',
        docNum: `${rows.length} refund(s)`,
        refDoc: '',
        customer: '',
        cashier: '',
        itemsCount: roundWeight(refundDocs.reduce((s, d) => s + d.items.reduce((x, i) => x + i.quantity, 0), 0)),
        total: sumTot,
      }
    );
  }

  // 11. Invoice list
  if (reportId === 'sales_invoice_list') {
    const sorted = [...salesDocs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const sumNet = roundMoney(sorted.reduce((s, d) => s + (d.grandTotal - d.taxTotal), 0));
    const sumTax = roundMoney(sorted.reduce((s, d) => s + d.taxTotal, 0));
    const sumTot = roundMoney(sorted.reduce((s, d) => s + d.grandTotal, 0));
    return makeResult(
      [
        { label: 'Invoices', value: String(sorted.length) },
        { label: 'Net Before Tax', value: fmtReportMoney(sumNet) },
        { label: 'Tax Total', value: fmtReportMoney(sumTax) },
        { label: 'Gross Total', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'docNum', label: 'Number' },
        { key: 'date', label: 'Date' },
        { key: 'customer', label: 'Customer' },
        { key: 'register', label: 'Register' },
        { key: 'cashier', label: 'User' },
        { key: 'status', label: 'Status', format: 'badge' },
        { key: 'net', label: 'Net', align: 'right', format: 'money' },
        { key: 'tax', label: 'Tax', align: 'right', format: 'money' },
        { key: 'total', label: 'Total', align: 'right', format: 'money' },
      ],
      sorted.map((d) => {
        const pay = getDocumentPaidStatus(d);
        return {
          id: d.id,
          cells: {
            docNum: d.documentNumber,
            date: d.createdAt.slice(0, 10),
            customer: d.customerName || d.entityName || 'Walk-in Customer',
            register: d.registerName,
            cashier: d.cashierName,
            status: pay.paidStatus === 'paid' ? 'Paid' : pay.paidStatus === 'partial' ? 'Partial' : 'Unpaid',
            net: roundMoney(d.grandTotal - d.taxTotal),
            tax: d.taxTotal,
            total: d.grandTotal,
          },
        };
      }),
      {
        docNum: 'TOTAL',
        date: `${sorted.length} invoice(s)`,
        customer: '',
        register: '',
        cashier: '',
        status: '',
        net: sumNet,
        tax: sumTax,
        total: sumTot,
      }
    );
  }

  // 12. Daily sales
  if (reportId === 'sales_daily') {
    const map = new Map<
      string,
      { day: string; invoices: number; net: number; tax: number; total: number }
    >();
    for (const d of salesDocs) {
      const day = d.createdAt.slice(0, 10);
      const curr = map.get(day) ?? { day, invoices: 0, net: 0, tax: 0, total: 0 };
      curr.invoices += 1;
      curr.net = roundMoney(curr.net + (d.grandTotal - d.taxTotal));
      curr.tax = roundMoney(curr.tax + d.taxTotal);
      curr.total = roundMoney(curr.total + d.grandTotal);
      map.set(day, curr);
    }
    const list = Array.from(map.values()).sort((a, b) => b.day.localeCompare(a.day));
    const sumInv = list.reduce((s, r) => s + r.invoices, 0);
    const sumNet = roundMoney(list.reduce((s, r) => s + r.net, 0));
    const sumTax = roundMoney(list.reduce((s, r) => s + r.tax, 0));
    const sumTot = roundMoney(list.reduce((s, r) => s + r.total, 0));
    return makeResult(
      [
        { label: 'Trading Days', value: String(list.length) },
        { label: 'Receipts', value: String(sumInv) },
        { label: 'Daily Average', value: fmtReportMoney(list.length ? sumTot / list.length : 0) },
        { label: 'Total Sales', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'day', label: 'Date' },
        { key: 'invoices', label: 'Receipts', align: 'right', format: 'number' },
        { key: 'net', label: 'Net Before Tax', align: 'right', format: 'money' },
        { key: 'tax', label: 'Tax', align: 'right', format: 'money' },
        { key: 'total', label: 'Total Sales', align: 'right', format: 'money' },
      ],
      list.map((r) => ({ id: r.day, cells: r })),
      { day: 'TOTAL', invoices: sumInv, net: sumNet, tax: sumTax, total: sumTot }
    );
  }

  // 13. Hourly sales
  if (reportId === 'sales_hourly') {
    const buckets = new Map<
      number,
      { hourLabel: string; hour: number; invoices: number; total: number; avg: number }
    >();
    for (const d of salesDocs) {
      const h = new Date(d.createdAt).getHours();
      const label = `${String(h).padStart(2, '0')}:00 - ${String(h).padStart(2, '0')}:59`;
      const curr = buckets.get(h) ?? { hourLabel: label, hour: h, invoices: 0, total: 0, avg: 0 };
      curr.invoices += 1;
      curr.total = roundMoney(curr.total + d.grandTotal);
      curr.avg = roundMoney(curr.total / curr.invoices);
      buckets.set(h, curr);
    }
    const list = Array.from(buckets.values()).sort((a, b) => a.hour - b.hour);
    const sumInv = list.reduce((s, r) => s + r.invoices, 0);
    const sumTot = roundMoney(list.reduce((s, r) => s + r.total, 0));
    const peak = [...list].sort((a, b) => b.total - a.total)[0];
    return makeResult(
      [
        { label: 'Active Hours', value: String(list.length) },
        { label: 'Peak Hour', value: peak ? peak.hourLabel : '—' },
        { label: 'Total Receipts', value: String(sumInv) },
        { label: 'Total Sales', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'hourLabel', label: 'Hour Window' },
        { key: 'invoices', label: 'Receipts', align: 'right', format: 'number' },
        { key: 'total', label: 'Total Sales', align: 'right', format: 'money' },
        { key: 'avg', label: 'Avg Ticket', align: 'right', format: 'money' },
      ],
      list.map((r) => ({ id: String(r.hour), cells: r })),
      {
        hourLabel: 'TOTAL',
        invoices: sumInv,
        total: sumTot,
        avg: sumInv ? roundMoney(sumTot / sumInv) : 0,
      }
    );
  }

  // 14. Hourly sales by product groups
  if (reportId === 'sales_hourly_by_groups') {
    const map = new Map<
      string,
      { hour: number; hourLabel: string; group: string; qty: number; total: number }
    >();
    for (const d of salesDocs) {
      const h = new Date(d.createdAt).getHours();
      const hourLabel = `${String(h).padStart(2, '0')}:00`;
      for (const l of d.items) {
        if (!lineMatches(l)) continue;
        const cid = l.categoryId ?? prodCatMap.get(l.productId) ?? 'uncat';
        const group = catNameMap.get(cid) ?? 'Uncategorized';
        const key = `${h}::${cid}`;
        const curr = map.get(key) ?? { hour: h, hourLabel, group, qty: 0, total: 0 };
        curr.qty = roundWeight(curr.qty + l.quantity);
        curr.total = roundMoney(curr.total + l.lineTotal);
        map.set(key, curr);
      }
    }
    const list = Array.from(map.values()).sort(
      (a, b) => a.hour - b.hour || b.total - a.total
    );
    const sumQty = roundWeight(list.reduce((s, r) => s + r.qty, 0));
    const sumTot = roundMoney(list.reduce((s, r) => s + r.total, 0));
    return makeResult(
      [
        { label: 'Hour × Group Rows', value: String(list.length) },
        { label: 'Total Units', value: String(sumQty) },
        { label: 'Total Sales', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'hourLabel', label: 'Hour' },
        { key: 'group', label: 'Product Group' },
        { key: 'qty', label: 'Quantity', align: 'right', format: 'number' },
        { key: 'total', label: 'Total Sales', align: 'right', format: 'money' },
      ],
      list.map((r) => ({ id: `${r.hour}-${r.group}`, cells: r })),
      { hourLabel: 'TOTAL', group: '', qty: sumQty, total: sumTot }
    );
  }

  // 15. Table or order number
  if (reportId === 'sales_table_or_order') {
    const sorted = [...salesDocs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const sumTot = roundMoney(sorted.reduce((s, d) => s + d.grandTotal, 0));
    return makeResult(
      [
        { label: 'Orders / Receipts', value: String(sorted.length) },
        { label: 'Total Sales', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'orderNum', label: 'Order / Receipt #' },
        { key: 'register', label: 'Counter / Register' },
        { key: 'branch', label: 'Branch' },
        { key: 'date', label: 'Date & Time' },
        { key: 'cashier', label: 'User' },
        { key: 'total', label: 'Total', align: 'right', format: 'money' },
      ],
      sorted.map((d) => ({
        id: d.id,
        cells: {
          orderNum: d.receiptNumber || d.documentNumber,
          register: d.registerName,
          branch: d.branchName,
          date: d.createdAt.slice(0, 16).replace('T', ' '),
          cashier: d.cashierName,
          total: d.grandTotal,
        },
      })),
      {
        orderNum: 'TOTAL',
        register: `${sorted.length} order(s)`,
        branch: '',
        date: '',
        cashier: '',
        total: sumTot,
      }
    );
  }

  // 16. Profit & margin
  if (reportId === 'sales_profit_margin') {
    const map = new Map<
      string,
      { sku: string; name: string; qty: number; netSales: number; cost: number; profit: number; margin: number }
    >();
    for (const d of salesDocs) {
      for (const l of d.items) {
        if (!lineMatches(l)) continue;
        const curr = map.get(l.productId) ?? {
          sku: l.sku,
          name: l.name,
          qty: 0,
          netSales: 0,
          cost: 0,
          profit: 0,
          margin: 0,
        };
        curr.qty = roundWeight(curr.qty + l.quantity);
        curr.netSales = roundMoney(curr.netSales + l.netBeforeTax);
        curr.cost = roundMoney(curr.cost + l.lineCost);
        curr.profit = roundMoney(curr.netSales - curr.cost);
        curr.margin = curr.netSales > 0 ? roundMoney((curr.profit / curr.netSales) * 100) : 0;
        map.set(l.productId, curr);
      }
    }
    const list = Array.from(map.values()).sort((a, b) => b.profit - a.profit);
    const sumQty = roundWeight(list.reduce((s, r) => s + r.qty, 0));
    const sumNet = roundMoney(list.reduce((s, r) => s + r.netSales, 0));
    const sumCost = roundMoney(list.reduce((s, r) => s + r.cost, 0));
    const sumProfit = roundMoney(sumNet - sumCost);
    const overallMargin = sumNet > 0 ? roundMoney((sumProfit / sumNet) * 100) : 0;
    const periodExpenses = (src.expenses ?? []).filter((e) =>
      inDateRange(e.date || e.createdAt, filters.dateFrom, filters.dateTo)
    );
    const totalExpenses = roundMoney(
      periodExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0)
    );
    const netProfit = roundMoney(sumProfit - totalExpenses);
    return makeResult(
      [
        { label: 'Net Sales (Ex-Tax)', value: fmtReportMoney(sumNet) },
        { label: 'Total COGS', value: fmtReportMoney(sumCost) },
        { label: 'Gross Profit', value: fmtReportMoney(sumProfit), tone: 'success' },
        { label: 'Total Expenses', value: fmtReportMoney(totalExpenses), tone: 'warning' },
        {
          label: 'Net Profit',
          value: fmtReportMoney(netProfit),
          tone: netProfit >= 0 ? 'success' : 'danger',
        },
        { label: 'Gross Margin %', value: `${overallMargin.toFixed(1)}%`, tone: 'primary' },
      ],
      [
        { key: 'sku', label: 'Code' },
        { key: 'name', label: 'Product' },
        { key: 'qty', label: 'Qty', align: 'right', format: 'number' },
        { key: 'netSales', label: 'Net Sales', align: 'right', format: 'money' },
        { key: 'cost', label: 'Cost (COGS)', align: 'right', format: 'money' },
        { key: 'profit', label: 'Gross Profit', align: 'right', format: 'money' },
        { key: 'margin', label: 'Margin %', align: 'right', format: 'percent' },
      ],
      list.map((r) => ({ id: r.sku, cells: r })),
      {
        sku: 'TOTAL',
        name: `${list.length} product(s)`,
        qty: sumQty,
        netSales: sumNet,
        cost: sumCost,
        profit: sumProfit,
        margin: overallMargin,
      }
    );
  }

  // 16b. Profit & Loss / Financial Summary (Gross Profit minus categorized Shop Expenses = Net Profit)
  if (reportId === 'financial_profit_loss') {
    const grossSalesExTax = roundMoney(
      salesDocs.reduce((sum, d) => sum + (d.grandTotal - d.taxTotal), 0)
    );
    const refundsExTax = roundMoney(
      refundDocs.reduce((sum, d) => sum + (d.grandTotal - d.taxTotal), 0)
    );
    const netSalesExTax = roundMoney(grossSalesExTax - refundsExTax);
    const salesCogs = roundMoney(salesDocs.reduce((sum, d) => sum + (d.totalCost || 0), 0));
    const refundCogs = roundMoney(refundDocs.reduce((sum, d) => sum + (d.totalCost || 0), 0));
    const netCogs = roundMoney(salesCogs - refundCogs);
    const grossProfit = roundMoney(netSalesExTax - netCogs);

    const periodExpenses = (src.expenses ?? []).filter((e) =>
      inDateRange(e.date || e.createdAt, filters.dateFrom, filters.dateTo)
    );

    const salariesList = periodExpenses.filter((e) => e.category === 'employee_salary');
    const rentList = periodExpenses.filter(
      (e) => e.category === 'shop_rent' || e.category === 'godam_rent'
    );
    const utilitiesList = periodExpenses.filter((e) => e.category === 'utilities');
    const otherList = periodExpenses.filter(
      (e) =>
        e.category !== 'employee_salary' &&
        e.category !== 'shop_rent' &&
        e.category !== 'godam_rent' &&
        e.category !== 'utilities'
    );

    const salariesTotal = roundMoney(salariesList.reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const rentTotal = roundMoney(rentList.reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const utilitiesTotal = roundMoney(utilitiesList.reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const otherTotal = roundMoney(otherList.reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const totalExpenses = roundMoney(salariesTotal + rentTotal + utilitiesTotal + otherTotal);
    const netProfit = roundMoney(grossProfit - totalExpenses);

    const pctOfSales = (val: number) =>
      netSalesExTax > 0 ? roundMoney((val / netSalesExTax) * 100) : 0;

    const rows: ReportRow[] = [
      {
        id: 'pnl-sales',
        cells: {
          section: 'Revenue',
          lineItem: 'Gross Sales (Ex-Tax)',
          count: salesDocs.length,
          amount: grossSalesExTax,
          sharePct: pctOfSales(grossSalesExTax),
        },
      },
      {
        id: 'pnl-refunds',
        cells: {
          section: 'Revenue',
          lineItem: 'Less: Customer Refunds (Ex-Tax)',
          count: refundDocs.length,
          amount: -refundsExTax,
          sharePct: pctOfSales(-refundsExTax),
        },
      },
      {
        id: 'pnl-cogs',
        cells: {
          section: 'Cost of Sales',
          lineItem: 'Less: Cost of Goods Sold (COGS)',
          count: salesDocs.length,
          amount: -netCogs,
          sharePct: pctOfSales(-netCogs),
        },
      },
      {
        id: 'pnl-gross-profit',
        cells: {
          section: 'Profit',
          lineItem: 'Gross Profit',
          count: salesDocs.length,
          amount: grossProfit,
          sharePct: pctOfSales(grossProfit),
        },
      },
      {
        id: 'pnl-exp-salaries',
        cells: {
          section: 'Expenses',
          lineItem: 'Expense — Employee Salaries',
          count: salariesList.length,
          amount: -salariesTotal,
          sharePct: pctOfSales(-salariesTotal),
        },
      },
      {
        id: 'pnl-exp-rent',
        cells: {
          section: 'Expenses',
          lineItem: 'Expense — Shop & Godam Rent',
          count: rentList.length,
          amount: -rentTotal,
          sharePct: pctOfSales(-rentTotal),
        },
      },
      {
        id: 'pnl-exp-utilities',
        cells: {
          section: 'Expenses',
          lineItem: 'Expense — Utilities',
          count: utilitiesList.length,
          amount: -utilitiesTotal,
          sharePct: pctOfSales(-utilitiesTotal),
        },
      },
      {
        id: 'pnl-exp-other',
        cells: {
          section: 'Expenses',
          lineItem: 'Expense — Other (Maintenance, Transport, Misc)',
          count: otherList.length,
          amount: -otherTotal,
          sharePct: pctOfSales(-otherTotal),
        },
      },
      {
        id: 'pnl-exp-total',
        cells: {
          section: 'Expenses',
          lineItem: 'Total Expenses',
          count: periodExpenses.length,
          amount: -totalExpenses,
          sharePct: pctOfSales(-totalExpenses),
        },
      },
      {
        id: 'pnl-net-profit',
        cells: {
          section: 'Bottom Line',
          lineItem: 'Net Profit (Gross Profit − Total Expenses)',
          count: salesDocs.length + periodExpenses.length,
          amount: netProfit,
          sharePct: pctOfSales(netProfit),
        },
      },
    ];

    return makeResult(
      [
        { label: 'Net Sales (Ex-Tax)', value: fmtReportMoney(netSalesExTax), tone: 'primary' },
        { label: 'Gross Profit', value: fmtReportMoney(grossProfit), tone: 'success' },
        { label: 'Total Expenses', value: fmtReportMoney(totalExpenses), tone: 'warning' },
        {
          label: 'Net Profit',
          value: fmtReportMoney(netProfit),
          tone: netProfit >= 0 ? 'success' : 'danger',
        },
      ],
      [
        { key: 'section', label: 'Section' },
        { key: 'lineItem', label: 'Account / Category' },
        { key: 'count', label: 'Entries', align: 'right', format: 'number' },
        { key: 'amount', label: 'Amount (PKR)', align: 'right', format: 'money' },
        { key: 'sharePct', label: '% of Net Sales', align: 'right', format: 'percent' },
      ],
      rows,
      {
        section: 'NET PROFIT',
        lineItem: `Gross Profit (${fmtReportMoney(grossProfit)}) − Expenses (${fmtReportMoney(totalExpenses)})`,
        count: salesDocs.length + periodExpenses.length,
        amount: netProfit,
        sharePct: pctOfSales(netProfit),
      }
    );
  }

  // 17. Unpaid sales (Customer Udhar / Accounts Receivable)
  if (reportId === 'sales_unpaid') {
    const todayIso = new Date().toISOString().slice(0, 10);
    const entityById = new Map(src.entities.map((e) => [e.id, e]));
    const openDocDueByCustomer = new Map<string, number>();

    const unpaidDocs = salesDocs
      .map((d) => ({ doc: d, status: computeCustomerSaleUdharStatus(d, todayIso) }))
      .filter(({ status }) => status.remainingDue > 0.005);

    let sumTotal = 0;
    let sumPaid = 0;
    let sumBal = 0;
    let overdueCount = 0;

    const rows: ReportRow[] = unpaidDocs.map(({ doc, status }) => {
      const custId = doc.customerId || doc.entityId || '';
      const cust = custId ? entityById.get(custId) : undefined;
      if (custId) {
        openDocDueByCustomer.set(
          custId,
          roundMoney((openDocDueByCustomer.get(custId) ?? 0) + status.remainingDue)
        );
      }
      if (status.isOverdue) overdueCount += 1;
      sumTotal = roundMoney(sumTotal + status.grandTotal);
      sumPaid = roundMoney(sumPaid + status.collectedAmount);
      sumBal = roundMoney(sumBal + status.remainingDue);

      return {
        id: doc.id,
        cells: {
          docNum: doc.documentNumber,
          date: doc.createdAt.slice(0, 10),
          dueDate: doc.dueDate || '—',
          customer: doc.customerName || doc.entityName || cust?.name || 'Walk-in Customer',
          phone: cust?.phone || '—',
          status: status.displayStatus,
          total: status.grandTotal,
          paid: status.collectedAmount,
          balance: status.remainingDue,
        },
      };
    });

    // Include any customer opening Udhar balance not represented by open 200 invoices
    for (const ent of src.entities) {
      if (!ent.isCustomer) continue;
      if (filters.entityId !== 'all' && ent.id !== filters.entityId) continue;
      const openFromDocs = openDocDueByCustomer.get(ent.id) ?? 0;
      const openingGap = roundMoney(Math.max(0, (ent.creditBalance || 0) - openFromDocs));
      if (openingGap > 0.01) {
        sumTotal = roundMoney(sumTotal + openingGap);
        sumBal = roundMoney(sumBal + openingGap);
        rows.push({
          id: `opening-udhar-${ent.id}`,
          cells: {
            docNum: 'OPENING',
            date: '—',
            dueDate: '—',
            customer: ent.name,
            phone: ent.phone || '—',
            status: 'Unpaid',
            total: openingGap,
            paid: 0,
            balance: openingGap,
          },
        });
      }
    }

    return makeResult(
      [
        { label: 'Unpaid / Udhar Sales', value: String(rows.length) },
        { label: 'Billed Total', value: fmtReportMoney(sumTotal) },
        { label: 'Paid / Collected', value: fmtReportMoney(sumPaid), tone: 'success' },
        {
          label: overdueCount > 0 ? `Customer Due (${overdueCount} overdue)` : 'Customer Due (Udhar)',
          value: fmtReportMoney(sumBal),
          tone: 'warning',
        },
      ],
      [
        { key: 'docNum', label: 'Invoice #' },
        { key: 'date', label: 'Sale Date' },
        { key: 'dueDate', label: 'Promised Date' },
        { key: 'customer', label: 'Customer' },
        { key: 'phone', label: 'Phone' },
        { key: 'status', label: 'Status', format: 'badge' },
        { key: 'total', label: 'Bill Total', align: 'right', format: 'money' },
        { key: 'paid', label: 'Paid', align: 'right', format: 'money' },
        { key: 'balance', label: 'Remaining Due', align: 'right', format: 'money' },
      ],
      rows,
      {
        docNum: 'TOTAL',
        date: '',
        dueDate: '',
        customer: `${rows.length} unpaid bill(s)`,
        phone: '',
        status: '',
        total: sumTotal,
        paid: sumPaid,
        balance: sumBal,
      }
    );
  }

  // 18. Starting cash entries
  if (reportId === 'sales_starting_cash') {
    const entries: Array<{
      id: string;
      date: string;
      type: string;
      register: string;
      user: string;
      reason: string;
      amount: number;
    }> = [
      {
        id: 'opening-float',
        date: src.shiftStartedAt.slice(0, 16).replace('T', ' '),
        type: 'Opening Float',
        register: src.activeRegisterName,
        user: src.activeCashierName,
        reason: 'Shift starting drawer float',
        amount: src.openingFloat,
      },
      ...src.cashMovements
        .filter((m) => inDateRange(m.createdAt, filters.dateFrom, filters.dateTo))
        .filter((m) => filters.userId === 'all' || m.cashierId === filters.userId)
        .filter((m) => filters.registerId === 'all' || m.registerId === filters.registerId)
        .map((m) => ({
          id: m.id,
          date: m.createdAt.slice(0, 16).replace('T', ' '),
          type: m.type === 'cash_in' ? 'Cash In' : 'Cash Out',
          register: m.registerId,
          user: m.cashierName,
          reason: m.reason,
          amount: m.type === 'cash_in' ? m.amount : -m.amount,
        })),
    ];
    const netCash = roundMoney(entries.reduce((s, e) => s + e.amount, 0));
    return makeResult(
      [
        { label: 'Cash Drawer Entries', value: String(entries.length) },
        { label: 'Opening Float', value: fmtReportMoney(src.openingFloat) },
        { label: 'Net Cash Movement', value: fmtReportMoney(netCash), tone: 'primary' },
      ],
      [
        { key: 'date', label: 'Date & Time' },
        { key: 'type', label: 'Entry Type', format: 'badge' },
        { key: 'register', label: 'Register' },
        { key: 'user', label: 'User' },
        { key: 'reason', label: 'Description' },
        { key: 'amount', label: 'Amount', align: 'right', format: 'money' },
      ],
      entries.map((e) => ({ id: e.id, cells: e })),
      { date: 'TOTAL', type: '', register: '', user: '', reason: `${entries.length} entry(s)`, amount: netCash }
    );
  }

  // 19. Voided items
  if (reportId === 'sales_voided_items') {
    const voidOrLossDocs = src.documents.filter(
      (d) => (d.status === 'voided' || d.type === '400') && docMatchesHeader(d)
    );
    const rows: ReportRow[] = [];
    let sumQty = 0;
    let sumTot = 0;
    for (const d of voidOrLossDocs) {
      for (const l of d.items) {
        if (!lineMatches(l)) continue;
        sumQty = roundWeight(sumQty + l.quantity);
        sumTot = roundMoney(sumTot + l.lineTotal);
        rows.push({
          id: `${d.id}-${l.lineId}`,
          cells: {
            date: d.createdAt.slice(0, 10),
            docNum: d.documentNumber,
            reason: d.status === 'voided' ? 'Voided Sale' : '400 - Loss & Damage',
            sku: l.sku,
            name: l.name,
            qty: l.quantity,
            cashier: d.cashierName,
            total: l.lineTotal,
          },
        });
      }
    }
    return makeResult(
      [
        { label: 'Voided / Loss Items', value: String(rows.length) },
        { label: 'Total Quantity', value: String(sumQty) },
        { label: 'Value Impact', value: fmtReportMoney(sumTot), tone: 'warning' },
      ],
      [
        { key: 'date', label: 'Date' },
        { key: 'docNum', label: 'Document #' },
        { key: 'reason', label: 'Type', format: 'badge' },
        { key: 'sku', label: 'Code' },
        { key: 'name', label: 'Product' },
        { key: 'qty', label: 'Qty', align: 'right', format: 'number' },
        { key: 'cashier', label: 'User' },
        { key: 'total', label: 'Total', align: 'right', format: 'money' },
      ],
      rows,
      { date: 'TOTAL', docNum: '', reason: '', sku: '', name: '', qty: sumQty, cashier: '', total: sumTot }
    );
  }

  // 20. Collected credit payments
  if (reportId === 'sales_collected_credit') {
    const rows: ReportRow[] = [];
    let sumAmt = 0;
    for (const ent of src.entities) {
      if (!ent.isCustomer) continue;
      if (filters.entityId !== 'all' && ent.id !== filters.entityId) continue;
      for (const entry of ent.creditHistory ?? []) {
        if (entry.type !== 'payment') continue;
        if (!inDateRange(entry.date, filters.dateFrom, filters.dateTo)) continue;
        const amt = Math.abs(entry.amount);
        sumAmt = roundMoney(sumAmt + amt);
        rows.push({
          id: `${ent.id}-${entry.id}`,
          cells: {
            date: entry.date.slice(0, 10),
            customer: ent.name,
            code: ent.code,
            note: entry.note || entry.reference || formatPaymentTypeLabel(entry.method || 'cash'),
            amount: amt,
            balanceAfter: ent.creditBalance,
          },
        });
      }
    }
    return makeResult(
      [
        { label: 'Credit Payments Collected', value: String(rows.length) },
        { label: 'Total Collected', value: fmtReportMoney(sumAmt), tone: 'success' },
      ],
      [
        { key: 'date', label: 'Date' },
        { key: 'code', label: 'Account Code' },
        { key: 'customer', label: 'Customer' },
        { key: 'note', label: 'Reference / Note' },
        { key: 'amount', label: 'Collected Amount', align: 'right', format: 'money' },
        { key: 'balanceAfter', label: 'Balance After', align: 'right', format: 'money' },
      ],
      rows,
      { date: 'TOTAL', code: '', customer: `${rows.length} payment(s)`, note: '', amount: sumAmt, balanceAfter: '' }
    );
  }

  // 21. Discounts granted
  if (reportId === 'sales_discounts_granted') {
    const rows: ReportRow[] = [];
    let sumItem = 0;
    let sumPromo = 0;
    let sumCart = 0;
    let sumTotalDisc = 0;
    for (const d of salesDocs) {
      const totalDisc = roundMoney(
        d.itemDiscountsTotal + d.promoDiscountsTotal + d.cartDiscountAmount
      );
      if (totalDisc <= 0) continue;
      sumItem = roundMoney(sumItem + d.itemDiscountsTotal);
      sumPromo = roundMoney(sumPromo + d.promoDiscountsTotal);
      sumCart = roundMoney(sumCart + d.cartDiscountAmount);
      sumTotalDisc = roundMoney(sumTotalDisc + totalDisc);
      rows.push({
        id: d.id,
        cells: {
          date: d.createdAt.slice(0, 10),
          docNum: d.documentNumber,
          customer: d.customerName || d.entityName || 'Walk-in Customer',
          cashier: d.cashierName,
          itemDisc: d.itemDiscountsTotal,
          promoDisc: d.promoDiscountsTotal,
          cartDisc: d.cartDiscountAmount,
          totalDisc,
          grandTotal: d.grandTotal,
        },
      });
    }
    return makeResult(
      [
        { label: 'Discounted Invoices', value: String(rows.length) },
        { label: 'Item + Promo Discounts', value: fmtReportMoney(roundMoney(sumItem + sumPromo)) },
        { label: 'Cart Discounts', value: fmtReportMoney(sumCart) },
        { label: 'Total Discounts Granted', value: fmtReportMoney(sumTotalDisc), tone: 'warning' },
      ],
      [
        { key: 'date', label: 'Date' },
        { key: 'docNum', label: 'Document #' },
        { key: 'customer', label: 'Customer' },
        { key: 'cashier', label: 'User' },
        { key: 'itemDisc', label: 'Item Disc.', align: 'right', format: 'money' },
        { key: 'promoDisc', label: 'Promo Disc.', align: 'right', format: 'money' },
        { key: 'cartDisc', label: 'Cart Disc.', align: 'right', format: 'money' },
        { key: 'totalDisc', label: 'Total Discount', align: 'right', format: 'money' },
        { key: 'grandTotal', label: 'Net Invoice', align: 'right', format: 'money' },
      ],
      rows,
      {
        date: 'TOTAL',
        docNum: `${rows.length} doc(s)`,
        customer: '',
        cashier: '',
        itemDisc: sumItem,
        promoDisc: sumPromo,
        cartDisc: sumCart,
        totalDisc: sumTotalDisc,
        grandTotal: roundMoney(rows.reduce((s, r) => s + Number(r.cells.grandTotal || 0), 0)),
      }
    );
  }

  // 22. Purchases by supplier
  if (reportId === 'purchases_by_supplier') {
    const map = new Map<
      string,
      { supplier: string; bills: number; purchases: number; returns: number; paid: number; payable: number }
    >();
    for (const d of purchaseDocs) {
      const key = d.entityId ?? 'unknown-sup';
      const name = d.entityName || 'Supplier';
      const curr = map.get(key) ?? {
        supplier: name,
        bills: 0,
        purchases: 0,
        returns: 0,
        paid: 0,
        payable: 0,
      };
      const pay = getDocumentPaidStatus(d);
      curr.bills += 1;
      if (d.type === '100') {
        curr.purchases = roundMoney(curr.purchases + d.grandTotal);
        curr.paid = roundMoney(curr.paid + pay.totalPaid);
      } else {
        curr.returns = roundMoney(curr.returns + d.grandTotal);
      }
      curr.payable = roundMoney(Math.max(0, curr.purchases - curr.returns - curr.paid));
      map.set(key, curr);
    }
    const list = Array.from(map.values()).sort((a, b) => b.purchases - a.purchases);
    const sumPur = roundMoney(list.reduce((s, r) => s + r.purchases, 0));
    const sumRet = roundMoney(list.reduce((s, r) => s + r.returns, 0));
    const sumPaid = roundMoney(list.reduce((s, r) => s + r.paid, 0));
    const sumPay = roundMoney(list.reduce((s, r) => s + r.payable, 0));
    return makeResult(
      [
        { label: 'Suppliers', value: String(list.length) },
        { label: 'Total Purchases', value: fmtReportMoney(sumPur) },
        { label: 'Total Paid', value: fmtReportMoney(sumPaid), tone: 'success' },
        { label: 'Total Payable (Khata)', value: fmtReportMoney(sumPay), tone: 'warning' },
      ],
      [
        { key: 'supplier', label: 'Supplier' },
        { key: 'bills', label: 'Documents', align: 'right', format: 'number' },
        { key: 'purchases', label: 'Purchases (100)', align: 'right', format: 'money' },
        { key: 'returns', label: 'Returns (120)', align: 'right', format: 'money' },
        { key: 'paid', label: 'Paid', align: 'right', format: 'money' },
        { key: 'payable', label: 'Remaining Payable', align: 'right', format: 'money' },
      ],
      list.map((r) => ({ id: r.supplier, cells: r })),
      {
        supplier: 'TOTAL',
        bills: list.reduce((s, r) => s + r.bills, 0),
        purchases: sumPur,
        returns: sumRet,
        paid: sumPaid,
        payable: sumPay,
      }
    );
  }

  // 23. Purchases by product
  if (reportId === 'purchases_by_product') {
    const map = new Map<
      string,
      { sku: string; name: string; unit: string; qty: number; net: number; tax: number; total: number }
    >();
    for (const d of purchaseDocs) {
      if (d.type !== '100') continue;
      for (const l of d.items) {
        if (!lineMatches(l)) continue;
        const curr = map.get(l.productId) ?? {
          sku: l.sku,
          name: l.name,
          unit: l.unit,
          qty: 0,
          net: 0,
          tax: 0,
          total: 0,
        };
        curr.qty = roundWeight(curr.qty + l.quantity);
        curr.net = roundMoney(curr.net + l.netBeforeTax);
        curr.tax = roundMoney(curr.tax + l.taxAmount);
        curr.total = roundMoney(curr.total + l.lineTotal);
        map.set(l.productId, curr);
      }
    }
    const list = Array.from(map.values()).sort((a, b) => b.total - a.total);
    const sumQty = roundWeight(list.reduce((s, r) => s + r.qty, 0));
    const sumNet = roundMoney(list.reduce((s, r) => s + r.net, 0));
    const sumTax = roundMoney(list.reduce((s, r) => s + r.tax, 0));
    const sumTot = roundMoney(list.reduce((s, r) => s + r.total, 0));
    return makeResult(
      [
        { label: 'Products Purchased', value: String(list.length) },
        { label: 'Quantity Received', value: String(sumQty) },
        { label: 'Purchase Spend', value: fmtReportMoney(sumTot), tone: 'primary' },
      ],
      [
        { key: 'sku', label: 'Code' },
        { key: 'name', label: 'Product' },
        { key: 'unit', label: 'Unit' },
        { key: 'qty', label: 'Qty Purchased', align: 'right', format: 'number' },
        { key: 'net', label: 'Cost Before Tax', align: 'right', format: 'money' },
        { key: 'tax', label: 'Tax', align: 'right', format: 'money' },
        { key: 'total', label: 'Total Cost', align: 'right', format: 'money' },
      ],
      list.map((r) => ({ id: r.sku, cells: r })),
      { sku: 'TOTAL', name: '', unit: '', qty: sumQty, net: sumNet, tax: sumTax, total: sumTot }
    );
  }

  // 24. Unpaid purchases (Supplier Khata)
  if (reportId === 'purchases_unpaid') {
    const unpaid = purchaseDocs
      .filter((d) => d.type === '100')
      .map((d) => ({ doc: d, pay: getDocumentPaidStatus(d) }))
      .filter(({ pay }) => pay.remainingBalance > 0);
    let sumTot = 0;
    let sumPaid = 0;
    let sumBal = 0;
    const rows: ReportRow[] = unpaid.map(({ doc, pay }) => {
      sumTot = roundMoney(sumTot + doc.grandTotal);
      sumPaid = roundMoney(sumPaid + pay.totalPaid);
      sumBal = roundMoney(sumBal + pay.remainingBalance);
      return {
        id: doc.id,
        cells: {
          docNum: doc.documentNumber,
          extDoc: doc.externalDocument || '—',
          supplier: doc.entityName || 'Supplier',
          date: doc.createdAt.slice(0, 10),
          dueDate: doc.dueDate || '—',
          status: pay.paidStatus === 'partial' ? 'Partial' : 'Unpaid',
          total: doc.grandTotal,
          paid: pay.totalPaid,
          balance: pay.remainingBalance,
        },
      };
    });
    return makeResult(
      [
        { label: 'Open Supplier Bills', value: String(rows.length) },
        { label: 'Billed Total', value: fmtReportMoney(sumTot) },
        { label: 'Installments Paid', value: fmtReportMoney(sumPaid), tone: 'success' },
        { label: 'Total Payable Due', value: fmtReportMoney(sumBal), tone: 'warning' },
      ],
      [
        { key: 'docNum', label: 'Document #' },
        { key: 'extDoc', label: 'External Doc' },
        { key: 'supplier', label: 'Supplier' },
        { key: 'date', label: 'Date' },
        { key: 'dueDate', label: 'Due Date' },
        { key: 'status', label: 'Status', format: 'badge' },
        { key: 'total', label: 'Total', align: 'right', format: 'money' },
        { key: 'paid', label: 'Paid', align: 'right', format: 'money' },
        { key: 'balance', label: 'Balance Due', align: 'right', format: 'money' },
      ],
      rows,
      {
        docNum: 'TOTAL',
        extDoc: '',
        supplier: `${rows.length} bill(s)`,
        date: '',
        dueDate: '',
        status: '',
        total: sumTot,
        paid: sumPaid,
        balance: sumBal,
      }
    );
  }

  // 25. Inventory Stock Valuation
  if (reportId === 'inventory_stock_valuation') {
    const filteredProds = src.products.filter((p) => {
      if (filters.productId !== 'all' && p.id !== filters.productId) return false;
      if (allowedCategories && !allowedCategories.has(p.categoryId)) return false;
      return true;
    });
    let sumQty = 0;
    let sumCostVal = 0;
    let sumRetailVal = 0;
    const rows: ReportRow[] = filteredProds.map((p) => {
      const costVal = roundMoney(p.stockQty * p.costPrice);
      const retailVal = roundMoney(p.stockQty * p.retailPrice);
      sumQty = roundWeight(sumQty + p.stockQty);
      sumCostVal = roundMoney(sumCostVal + costVal);
      sumRetailVal = roundMoney(sumRetailVal + retailVal);
      return {
        id: p.id,
        cells: {
          sku: p.sku,
          name: p.name,
          group: catNameMap.get(p.categoryId) ?? 'Uncategorized',
          stock: p.stockQty,
          costPrice: p.costPrice,
          retailPrice: p.retailPrice,
          costVal,
          retailVal,
          potentialProfit: roundMoney(retailVal - costVal),
        },
      };
    });
    return makeResult(
      [
        { label: 'SKUs Valued', value: String(rows.length) },
        { label: 'Stock Cost Value', value: fmtReportMoney(sumCostVal) },
        { label: 'Stock Retail Value', value: fmtReportMoney(sumRetailVal), tone: 'primary' },
        {
          label: 'Potential Gross Profit',
          value: fmtReportMoney(roundMoney(sumRetailVal - sumCostVal)),
          tone: 'success',
        },
      ],
      [
        { key: 'sku', label: 'Code' },
        { key: 'name', label: 'Product' },
        { key: 'group', label: 'Group' },
        { key: 'stock', label: 'On Hand', align: 'right', format: 'number' },
        { key: 'costPrice', label: 'Unit Cost', align: 'right', format: 'money' },
        { key: 'retailPrice', label: 'Unit Retail', align: 'right', format: 'money' },
        { key: 'costVal', label: 'Cost Value', align: 'right', format: 'money' },
        { key: 'retailVal', label: 'Retail Value', align: 'right', format: 'money' },
        { key: 'potentialProfit', label: 'Potential Profit', align: 'right', format: 'money' },
      ],
      rows,
      {
        sku: 'TOTAL',
        name: `${rows.length} product(s)`,
        group: '',
        stock: sumQty,
        costPrice: '',
        retailPrice: '',
        costVal: sumCostVal,
        retailVal: sumRetailVal,
        potentialProfit: roundMoney(sumRetailVal - sumCostVal),
      }
    );
  }

  // 26. Shift Z-Report History
  const filteredZ = src.zReportHistory.filter((z) => {
    if (!inDateRange(z.closedAt, filters.dateFrom, filters.dateTo)) return false;
    if (filters.registerId !== 'all' && z.registerId !== filters.registerId) return false;
    return true;
  });
  const sumZSales = roundMoney(filteredZ.reduce((s, z) => s + z.summary.netSales, 0));
  const sumZVar = roundMoney(filteredZ.reduce((s, z) => s + z.variance, 0));
  return makeResult(
    [
      { label: 'Closed Shifts', value: String(filteredZ.length) },
      { label: 'Combined Net Sales', value: fmtReportMoney(sumZSales), tone: 'primary' },
      {
        label: 'Net Drawer Variance',
        value: fmtReportMoney(sumZVar),
        tone: Math.abs(sumZVar) < 0.01 ? 'success' : 'warning',
      },
    ],
    [
      { key: 'shift', label: 'Shift #' },
      { key: 'register', label: 'Register' },
      { key: 'closedBy', label: 'Closed By' },
      { key: 'closedAt', label: 'Closed At' },
      { key: 'netSales', label: 'Net Sales', align: 'right', format: 'money' },
      { key: 'expectedCash', label: 'Expected Cash', align: 'right', format: 'money' },
      { key: 'countedCash', label: 'Counted Cash', align: 'right', format: 'money' },
      { key: 'variance', label: 'Over / Short', align: 'right', format: 'money' },
    ],
    filteredZ.map((z) => ({
      id: z.id,
      cells: {
        shift: z.shiftNumber,
        register: z.registerName,
        closedBy: z.closedBy,
        closedAt: z.closedAt.slice(0, 16).replace('T', ' '),
        netSales: z.summary.netSales,
        expectedCash: z.summary.expectedCashInDrawer,
        countedCash: z.countedCash,
        variance: z.variance,
      },
    })),
    {
      shift: 'TOTAL',
      register: `${filteredZ.length} shift(s)`,
      closedBy: '',
      closedAt: '',
      netSales: sumZSales,
      expectedCash: roundMoney(filteredZ.reduce((s, z) => s + z.summary.expectedCashInDrawer, 0)),
      countedCash: roundMoney(filteredZ.reduce((s, z) => s + z.countedCash, 0)),
      variance: sumZVar,
    }
  );
}

function escapeCsvCell(val: ReportCellValue | undefined): string {
  const s = val === undefined || val === null ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function reportToCsv(report: GeneratedReport): string {
  const headerLine = report.columns.map((c) => escapeCsvCell(c.label)).join(',');
  const dataLines = report.rows.map((row) =>
    report.columns
      .map((col) => {
        const raw = row.cells[col.key];
        if (typeof raw === 'number' && col.format === 'money') return raw.toFixed(2);
        if (typeof raw === 'number' && col.format === 'percent') return `${raw.toFixed(1)}%`;
        return escapeCsvCell(raw);
      })
      .join(',')
  );
  const totalLine = report.columns
    .map((col) => {
      const raw = report.totals[col.key];
      if (typeof raw === 'number' && col.format === 'money') return raw.toFixed(2);
      if (typeof raw === 'number' && col.format === 'percent') return `${raw.toFixed(1)}%`;
      return escapeCsvCell(raw);
    })
    .join(',');
  return [headerLine, ...dataLines, totalLine].join('\n');
}
