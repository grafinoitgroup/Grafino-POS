import type { AroniumDocument, Category } from '../types/pos';
import { roundMoney, roundWeight } from './posEngine';

export type HeroSalesMode = 'daily' | 'monthly' | 'yearly';
export type SecondarySalesGranularity = 'hourly' | 'daily' | 'monthly' | 'yearly';
export type PeriodicPreset = 'today' | 'week' | 'month' | 'year' | 'all' | 'custom';

export interface SalesChartPoint {
  key: string;
  label: string;
  fullLabel: string;
  total: number;
  count: number;
  profit: number;
}

export interface HeroSalesSeries {
  mode: HeroSalesMode;
  title: string;
  subtitle: string;
  axisLabel: string;
  points: SalesChartPoint[];
  totalSales: number;
  totalProfit: number;
  receiptCount: number;
  topPerformerLabel: string;
  topPerformerMetricTitle: string;
  topPerformerAmount: number;
}

export interface PeriodicDashboardSummary {
  totalSales: number;
  grossRevenue: number;
  refundsTotal: number;
  grossProfit: number;
  marginPct: number;
  receiptCount: number;
  avgBasket: number;
  topProducts: Array<{
    productId: string;
    name: string;
    sku: string;
    unit: string;
    qty: number;
    revenue: number;
  }>;
  topProductGroups: Array<{
    categoryId: string;
    name: string;
    color: string;
    revenue: number;
    sharePct: number;
    qty: number;
  }>;
  topCustomers: Array<{
    customerId: string;
    name: string;
    revenue: number;
    visits: number;
  }>;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function toLocalDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDisplayDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-');
  if (!y || !m || !d) return dateStr;
  return `${m}/${d}/${y}`;
}

export function getPresetDateRange(
  preset: Exclude<PeriodicPreset, 'custom'>,
  now: Date = new Date()
): { start: string; end: string } {
  const end = toLocalDateString(now);
  if (preset === 'today') {
    return { start: end, end };
  }
  if (preset === 'week') {
    const startDt = new Date(now);
    startDt.setDate(now.getDate() - 6);
    return { start: toLocalDateString(startDt), end };
  }
  if (preset === 'month') {
    const startDt = new Date(now.getFullYear(), now.getMonth(), 1);
    return { start: toLocalDateString(startDt), end };
  }
  if (preset === 'year') {
    const startDt = new Date(now.getFullYear(), 0, 1);
    return { start: toLocalDateString(startDt), end };
  }
  // 'all'
  const startDt = new Date(now.getFullYear() - 4, 0, 1);
  return { start: toLocalDateString(startDt), end };
}

function getNetSignedValues(doc: AroniumDocument): { amount: number; profit: number; countDelta: number } | null {
  if (doc.status !== 'completed') return null;
  if (doc.type === '200') {
    return {
      amount: doc.grandTotal,
      profit: doc.grossProfit ?? roundMoney(doc.grandTotal - doc.taxTotal - (doc.totalCost || 0)),
      countDelta: 1,
    };
  }
  if (doc.type === '220') {
    return {
      amount: -doc.grandTotal,
      profit: -(doc.grossProfit ?? roundMoney(doc.grandTotal - doc.taxTotal - (doc.totalCost || 0))),
      countDelta: 0,
    };
  }
  return null;
}

export function filterDocumentsByDateRange(
  documents: AroniumDocument[],
  startDateStr: string,
  endDateStr: string
): AroniumDocument[] {
  return documents.filter((doc) => {
    if (doc.status !== 'completed' || (doc.type !== '200' && doc.type !== '220')) return false;
    const localDay = toLocalDateString(new Date(doc.createdAt));
    return localDay >= startDateStr && localDay <= endDateStr;
  });
}

export function computeHeroSalesSeries(
  documents: AroniumDocument[],
  mode: HeroSalesMode,
  anchorDate: Date = new Date()
): HeroSalesSeries {
  const year = anchorDate.getFullYear();
  const month = anchorDate.getMonth();

  if (mode === 'monthly') {
    const points: SalesChartPoint[] = MONTH_SHORT.map((label, idx) => ({
      key: `${year}-${String(idx + 1).padStart(2, '0')}`,
      label,
      fullLabel: `${MONTH_FULL[idx]} ${year}`,
      total: 0,
      count: 0,
      profit: 0,
    }));

    for (const doc of documents) {
      const signed = getNetSignedValues(doc);
      if (!signed) continue;
      const d = new Date(doc.createdAt);
      if (d.getFullYear() !== year) continue;
      const bucket = points[d.getMonth()];
      if (!bucket) continue;
      bucket.total = roundMoney(bucket.total + signed.amount);
      bucket.profit = roundMoney(bucket.profit + signed.profit);
      bucket.count += signed.countDelta;
    }

    const totalSales = roundMoney(points.reduce((s, p) => s + p.total, 0));
    const totalProfit = roundMoney(points.reduce((s, p) => s + p.profit, 0));
    const receiptCount = points.reduce((s, p) => s + p.count, 0);
    const top = [...points].sort((a, b) => b.total - a.total)[0];

    return {
      mode,
      title: `Monthly Sales - ${year}`,
      subtitle: 'Sales data grouped by month',
      axisLabel: 'Month',
      points,
      totalSales,
      totalProfit,
      receiptCount,
      topPerformerMetricTitle: 'Top performing month:',
      topPerformerLabel: top && top.total > 0 ? top.fullLabel : '---',
      topPerformerAmount: top && top.total > 0 ? top.total : 0,
    };
  }

  if (mode === 'daily') {
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const points: SalesChartPoint[] = Array.from({ length: daysInMonth }, (_, idx) => {
      const day = idx + 1;
      return {
        key: `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        label: String(day),
        fullLabel: `${MONTH_SHORT[month]} ${day}, ${year}`,
        total: 0,
        count: 0,
        profit: 0,
      };
    });

    for (const doc of documents) {
      const signed = getNetSignedValues(doc);
      if (!signed) continue;
      const d = new Date(doc.createdAt);
      if (d.getFullYear() !== year || d.getMonth() !== month) continue;
      const bucket = points[d.getDate() - 1];
      if (!bucket) continue;
      bucket.total = roundMoney(bucket.total + signed.amount);
      bucket.profit = roundMoney(bucket.profit + signed.profit);
      bucket.count += signed.countDelta;
    }

    const totalSales = roundMoney(points.reduce((s, p) => s + p.total, 0));
    const totalProfit = roundMoney(points.reduce((s, p) => s + p.profit, 0));
    const receiptCount = points.reduce((s, p) => s + p.count, 0);
    const top = [...points].sort((a, b) => b.total - a.total)[0];

    return {
      mode,
      title: `Daily Sales - ${MONTH_FULL[month]} ${year}`,
      subtitle: 'Sales data grouped by day of month',
      axisLabel: 'Day of Month',
      points,
      totalSales,
      totalProfit,
      receiptCount,
      topPerformerMetricTitle: 'Top performing day:',
      topPerformerLabel: top && top.total > 0 ? top.fullLabel : '---',
      topPerformerAmount: top && top.total > 0 ? top.total : 0,
    };
  }

  // 'yearly' (5-year window ending at anchor year)
  const startYear = year - 4;
  const years = Array.from({ length: 5 }, (_, idx) => startYear + idx);
  const points: SalesChartPoint[] = years.map((yr) => ({
    key: String(yr),
    label: String(yr),
    fullLabel: `Year ${yr}`,
    total: 0,
    count: 0,
    profit: 0,
  }));

  for (const doc of documents) {
    const signed = getNetSignedValues(doc);
    if (!signed) continue;
    const d = new Date(doc.createdAt);
    const idx = d.getFullYear() - startYear;
    if (idx < 0 || idx >= points.length) continue;
    points[idx].total = roundMoney(points[idx].total + signed.amount);
    points[idx].profit = roundMoney(points[idx].profit + signed.profit);
    points[idx].count += signed.countDelta;
  }

  const totalSales = roundMoney(points.reduce((s, p) => s + p.total, 0));
  const totalProfit = roundMoney(points.reduce((s, p) => s + p.profit, 0));
  const receiptCount = points.reduce((s, p) => s + p.count, 0);
  const top = [...points].sort((a, b) => b.total - a.total)[0];

  return {
    mode,
    title: `Yearly Sales (${startYear} - ${year})`,
    subtitle: 'Sales data grouped by year',
    axisLabel: 'Year',
    points,
    totalSales,
    totalProfit,
    receiptCount,
    topPerformerMetricTitle: 'Top performing year:',
    topPerformerLabel: top && top.total > 0 ? top.label : '---',
    topPerformerAmount: top && top.total > 0 ? top.total : 0,
  };
}

export function computeSecondarySalesSeries(
  filteredDocuments: AroniumDocument[],
  allDocuments: AroniumDocument[],
  granularity: SecondarySalesGranularity,
  anchorDate: Date = new Date()
): { title: string; subtitle: string; points: SalesChartPoint[] } {
  if (granularity === 'hourly') {
    const hours = Array.from({ length: 15 }, (_, i) => i + 8); // 08:00 - 22:00
    const points: SalesChartPoint[] = hours.map((h) => ({
      key: String(h),
      label: `${String(h).padStart(2, '0')}h`,
      fullLabel: `${String(h).padStart(2, '0')}:00 – ${String(h).padStart(2, '0')}:59`,
      total: 0,
      count: 0,
      profit: 0,
    }));

    for (const doc of filteredDocuments) {
      const signed = getNetSignedValues(doc);
      if (!signed) continue;
      const hour = new Date(doc.createdAt).getHours();
      const clamped = Math.min(22, Math.max(8, hour));
      const idx = clamped - 8;
      points[idx].total = roundMoney(points[idx].total + signed.amount);
      points[idx].profit = roundMoney(points[idx].profit + signed.profit);
      points[idx].count += signed.countDelta;
    }

    return {
      title: 'Hourly Sales',
      subtitle: 'Sales grouped by hour of day (selected period)',
      points,
    };
  }

  if (granularity === 'daily') {
    // Show last 14 days ending at anchorDate (or current period's daily buckets)
    const points: SalesChartPoint[] = Array.from({ length: 14 }, (_, idx) => {
      const dt = new Date(anchorDate);
      dt.setDate(anchorDate.getDate() - (13 - idx));
      const key = toLocalDateString(dt);
      return {
        key,
        label: String(dt.getDate()),
        fullLabel: `${MONTH_SHORT[dt.getMonth()]} ${dt.getDate()}, ${dt.getFullYear()}`,
        total: 0,
        count: 0,
        profit: 0,
      };
    });
    const byKey = new Map(points.map((p) => [p.key, p]));

    for (const doc of allDocuments) {
      const signed = getNetSignedValues(doc);
      if (!signed) continue;
      const key = toLocalDateString(new Date(doc.createdAt));
      const bucket = byKey.get(key);
      if (!bucket) continue;
      bucket.total = roundMoney(bucket.total + signed.amount);
      bucket.profit = roundMoney(bucket.profit + signed.profit);
      bucket.count += signed.countDelta;
    }

    return {
      title: 'Daily Sales (Last 14 Days)',
      subtitle: 'Daily net sales trend across the past 2 weeks',
      points,
    };
  }

  if (granularity === 'monthly') {
    const hero = computeHeroSalesSeries(allDocuments, 'monthly', anchorDate);
    return {
      title: `Monthly Sales (${anchorDate.getFullYear()})`,
      subtitle: 'Month-by-month net revenue breakdown',
      points: hero.points,
    };
  }

  const hero = computeHeroSalesSeries(allDocuments, 'yearly', anchorDate);
  return {
    title: hero.title,
    subtitle: 'Year-over-year net revenue comparison',
    points: hero.points,
  };
}

export function computePeriodicSummary(
  filteredDocuments: AroniumDocument[],
  categories: Category[]
): PeriodicDashboardSummary {
  const sales = filteredDocuments.filter((d) => d.type === '200' && d.status === 'completed');
  const refunds = filteredDocuments.filter((d) => d.type === '220' && d.status === 'completed');

  const grossRevenue = roundMoney(sales.reduce((s, d) => s + d.grandTotal, 0));
  const refundsTotal = roundMoney(refunds.reduce((s, d) => s + d.grandTotal, 0));
  const totalSales = roundMoney(grossRevenue - refundsTotal);
  const netTax = roundMoney(
    sales.reduce((s, d) => s + d.taxTotal, 0) - refunds.reduce((s, d) => s + d.taxTotal, 0)
  );
  const totalCost = roundMoney(
    sales.reduce((s, d) => s + (d.totalCost || 0), 0) -
      refunds.reduce((s, d) => s + (d.totalCost || 0), 0)
  );
  const grossProfit = roundMoney(totalSales - netTax - totalCost);
  const marginPct =
    totalSales - netTax > 0 ? roundMoney((grossProfit / (totalSales - netTax)) * 100) : 0;
  const avgBasket = sales.length > 0 ? roundMoney(grossRevenue / sales.length) : 0;

  // Top Products
  const productMap = new Map<
    string,
    { productId: string; name: string; sku: string; unit: string; qty: number; revenue: number }
  >();
  // Top Product Groups (Categories)
  const catById = new Map(categories.map((c) => [c.id, c]));
  const groupMap = new Map<
    string,
    { categoryId: string; name: string; color: string; revenue: number; qty: number }
  >();
  // Top Customers
  const customerMap = new Map<
    string,
    { customerId: string; name: string; revenue: number; visits: number }
  >();

  for (const sale of sales) {
    if (sale.customerName) {
      const cKey = sale.customerId ?? sale.customerName;
      const prevC = customerMap.get(cKey) ?? {
        customerId: cKey,
        name: sale.customerName,
        revenue: 0,
        visits: 0,
      };
      customerMap.set(cKey, {
        ...prevC,
        revenue: roundMoney(prevC.revenue + sale.grandTotal),
        visits: prevC.visits + 1,
      });
    }

    for (const line of sale.items) {
      const prevP = productMap.get(line.productId) ?? {
        productId: line.productId,
        name: line.name,
        sku: line.sku,
        unit: line.unit,
        qty: 0,
        revenue: 0,
      };
      productMap.set(line.productId, {
        ...prevP,
        qty: roundWeight(prevP.qty + line.quantity),
        revenue: roundMoney(prevP.revenue + line.lineTotal),
      });

      const catId = line.categoryId || 'uncategorized';
      const cat = catById.get(catId);
      const prevG = groupMap.get(catId) ?? {
        categoryId: catId,
        name: cat?.name ?? 'General Merchandise',
        color: cat?.color ?? '#2563EB',
        revenue: 0,
        qty: 0,
      };
      groupMap.set(catId, {
        ...prevG,
        revenue: roundMoney(prevG.revenue + line.lineTotal),
        qty: roundWeight(prevG.qty + line.quantity),
      });
    }
  }

  const topProducts = Array.from(productMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6);

  const rawGroups = Array.from(groupMap.values()).sort((a, b) => b.revenue - a.revenue);
  const totalGroupRev = rawGroups.reduce((s, g) => s + g.revenue, 0);
  const topProductGroups = rawGroups.slice(0, 6).map((g) => ({
    ...g,
    sharePct: totalGroupRev > 0 ? roundMoney((g.revenue / totalGroupRev) * 100) : 0,
  }));

  const topCustomers = Array.from(customerMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);

  return {
    totalSales,
    grossRevenue,
    refundsTotal,
    grossProfit,
    marginPct,
    receiptCount: sales.length,
    avgBasket,
    topProducts,
    topProductGroups,
    topCustomers,
  };
}
