import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Monitor,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  User,
} from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import {
  classifyExpiringBatches,
  formatCompactMoney,
  formatMoney,
} from '../../../utils/posEngine';
import {
  computeHeroSalesSeries,
  computePeriodicSummary,
  computeSalesBreakdowns,
  computeSecondarySalesSeries,
  filterDocumentsByDateRange,
  filterExpensesByDateRange,
  formatDisplayDate,
  getHeroModeDateRange,
  getPresetDateRange,
  type HeroSalesMode,
  type PeriodicPreset,
  type SalesBreakdownTab,
  type SalesChartPoint,
  type SecondarySalesGranularity,
} from '../../../utils/dashboardAnalytics';
import {
  GrafinoAIAdvisorCard,
  GrafinoAIAdvisorPanel,
  type AdvisorTabId,
} from '../../ai/GrafinoAIAdvisorPanel';

function formatDashMoney(amount: number): string {
  return formatMoney(amount);
}

function getRoleBadgeClasses(roleLabel: string): string {
  const key = roleLabel.trim().toLowerCase();
  if (key === 'owner') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  if (key === 'admin' || key === 'super admin') return 'bg-blue-50 text-blue-700 border-blue-200';
  if (key === 'manager') return 'bg-amber-50 text-amber-700 border-amber-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

interface BarOrLineChartProps {
  points: SalesChartPoint[];
  chartStyle: 'bar' | 'line';
  axisLabel?: string;
  compactLabels?: boolean;
  showTopValues?: boolean;
  heightClass?: string;
}

const SalesChartCanvas: React.FC<BarOrLineChartProps> = ({
  points,
  chartStyle,
  axisLabel,
  compactLabels = false,
  showTopValues = true,
  heightClass = 'h-[215px]',
}) => {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const maxVal = useMemo(() => {
    const highest = Math.max(0, ...points.map((p) => p.total));
    return highest > 0 ? highest : 100;
  }, [points]);

  const peakTotal = useMemo(
    () => Math.max(0, ...points.map((p) => p.total)),
    [points]
  );

  const hasAnySales = useMemo(() => points.some((p) => p.total > 0), [points]);

  const hoveredPoint = useMemo(
    () => points.find((p) => p.key === hoveredKey) ?? null,
    [points, hoveredKey]
  );

  if (!hasAnySales) {
    return (
      <div className={`${heightClass} flex flex-col items-center justify-center text-sm text-slate-400`}>
        No data to display
      </div>
    );
  }

  // SVG Area / Line View
  if (chartStyle === 'line') {
    const width = 760;
    const height = 190;
    const padX = 28;
    const padTop = 24;
    const padBottom = 28;
    const usableW = width - padX * 2;
    const usableH = height - padTop - padBottom;

    const coords = points.map((p, idx) => {
      const x =
        points.length === 1
          ? width / 2
          : padX + (idx / (points.length - 1)) * usableW;
      const y = padTop + usableH - (Math.max(0, p.total) / maxVal) * usableH;
      return { point: p, x, y };
    });

    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(
      padTop + usableH
    ).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + usableH).toFixed(1)} Z`;

    const labelStep = points.length > 16 ? Math.ceil(points.length / 10) : 1;

    return (
      <div className="flex flex-col">
        <div className={`relative w-full ${heightClass} flex flex-col justify-end`}>
          {hoveredPoint && (
            <div className="absolute top-0 right-1 z-10 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 shadow-sm text-xs pointer-events-none">
              <div className="font-semibold text-slate-900">{hoveredPoint.fullLabel}</div>
              <div className="font-mono tabular-nums text-[#2563EB] font-bold">
                {formatMoney(hoveredPoint.total)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                {hoveredPoint.count} receipts · Profit {formatMoney(hoveredPoint.profit)}
              </div>
            </div>
          )}

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-full overflow-visible"
            role="img"
            aria-label={axisLabel ? `Sales line chart by ${axisLabel}` : 'Sales line chart'}
          >
            <defs>
              <linearGradient id="grafinoSalesArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2563EB" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#2563EB" stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = padTop + usableH * (1 - ratio);
              return (
                <line
                  key={ratio}
                  x1={padX}
                  x2={width - padX}
                  y1={y}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeDasharray={ratio === 0 ? undefined : '3 3'}
                  strokeWidth={1}
                />
              );
            })}

            <path d={areaPath} fill="url(#grafinoSalesArea)" />
            <path
              d={linePath}
              fill="none"
              stroke="#2563EB"
              strokeWidth={2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {coords.map(({ point, x, y }, idx) => {
              const isPeak = point.total > 0 && point.total === peakTotal;
              const isHovered = hoveredKey === point.key;
              const showXLabel = idx % labelStep === 0 || idx === coords.length - 1;
              return (
                <g
                  key={point.key}
                  onMouseEnter={() => setHoveredKey(point.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={x}
                    cy={y}
                    r={isHovered ? 6 : isPeak ? 4.5 : 3.2}
                    fill={isPeak ? '#1D4ED8' : '#2563EB'}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                  />
                  {showXLabel && (
                    <text
                      x={x}
                      y={height - 6}
                      textAnchor="middle"
                      fill="#64748B"
                      fontSize={compactLabels ? 9.5 : 10.5}
                      fontFamily="monospace"
                    >
                      {point.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
        {axisLabel && (
          <div className="mt-1 text-center text-[11px] font-medium text-slate-500">
            {axisLabel}
          </div>
        )}
      </div>
    );
  }

  // Bar Chart View
  const showValueLabels = showTopValues && points.length <= 12;
  const labelSkip = points.length > 20 ? 2 : 1;

  return (
    <div className="flex flex-col">
      <div className={`relative w-full ${heightClass} flex flex-col justify-end pt-5`}>
        {/* Subtle horizontal reference lines with top scale label when top bar labels are hidden */}
        <div className="pointer-events-none absolute inset-x-0 top-5 bottom-6 flex flex-col justify-between">
          <div className="border-t border-dashed border-slate-100 w-full relative">
            {!showValueLabels && peakTotal > 0 && (
              <span className="absolute -top-4 right-0 text-[10px] font-mono tabular-nums text-slate-400">
                Peak {formatCompactMoney(peakTotal)}
              </span>
            )}
          </div>
          <div className="border-t border-dashed border-slate-100 w-full" />
          <div className="border-t border-dashed border-slate-100 w-full" />
          <div className="border-t border-slate-200 w-full" />
        </div>

        {/* Floating hover readout */}
        {hoveredPoint && (
          <div className="absolute top-0 right-1 z-10 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 shadow-sm text-xs pointer-events-none">
            <div className="font-semibold text-slate-900">{hoveredPoint.fullLabel}</div>
            <div className="font-mono tabular-nums text-[#2563EB] font-bold">
              {formatDashMoney(hoveredPoint.total)}
            </div>
            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
              {hoveredPoint.count} receipts · Profit {formatDashMoney(hoveredPoint.profit)}
            </div>
          </div>
        )}

        <div className="w-full overflow-x-auto pb-2 flex-1 flex">
          <div
            className={`relative z-0 flex-1 flex items-end min-w-[580px] md:min-w-0 ${
              points.length > 20 ? 'gap-1' : 'gap-2 sm:gap-2'
            } pb-1`}
          >
          {points.map((point, idx) => {
            const pct =
              point.total > 0
                ? Math.max(8, Math.round((point.total / maxVal) * 100))
                : 2;
            const isPeak = point.total > 0 && point.total === peakTotal;
            const showLabel = idx % labelSkip === 0 || idx === points.length - 1;

            return (
              <div
                key={point.key}
                onMouseEnter={() => setHoveredKey(point.key)}
                onMouseLeave={() => setHoveredKey(null)}
                className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1 group"
              >
                {showValueLabels && (
                  <div className="text-[9.5px] font-mono tabular-nums text-slate-500 h-3.5 leading-none whitespace-nowrap">
                    {point.total > 0 ? formatCompactMoney(point.total) : ''}
                  </div>
                )}
                <div className="w-full flex-1 flex items-end justify-center">
                  <div
                    title={`${point.fullLabel}: ${formatDashMoney(point.total)} (${point.count} receipts)`}
                    className={`w-full max-w-[36px] rounded-t transition-all ${
                      point.total > 0
                        ? isPeak
                          ? 'bg-[#1D4ED8] group-hover:bg-[#1E40AF]'
                          : 'bg-[#3B82F6] group-hover:bg-[#2563EB]'
                        : 'bg-slate-100'
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <div
                  className={`${
                    compactLabels ? 'text-[9.5px]' : 'text-[10px]'
                  } font-mono tabular-nums text-slate-500 h-4 leading-4 whitespace-nowrap`}
                >
                  {showLabel ? point.label : ''}
                </div>
              </div>
            );
          })}
          </div>
        </div>
      </div>

      {axisLabel && (
        <div className="mt-1 text-center text-[11px] font-medium text-slate-500">
          {axisLabel}
        </div>
      )}
    </div>
  );
};

export const DashboardModule: React.FC = () => {
  const {
    documents,
    products,
    categories,
    productBatches,
    expenses,
    branches,
    staff,
    setActiveManagementModule,
  } = usePOS();

  // Top Hero Sales Chart State
  const [heroMode, setHeroMode] = useState<HeroSalesMode>('monthly');
  const [heroChartStyle, setHeroChartStyle] = useState<'bar' | 'line'>('bar');
  const [heroAnchorDate, setHeroAnchorDate] = useState<Date>(() => new Date());

  // Sales Breakdown Active Tab (By Branch | By Counter | By Cashier | By Role)
  const [breakdownTab, setBreakdownTab] = useState<SalesBreakdownTab>('branch');

  // Periodic Reports State (defaults to 'month' so all panels are immediately rich)
  const [periodicPreset, setPeriodicPreset] = useState<PeriodicPreset>('month');
  const initialRange = useMemo(() => getPresetDateRange('month'), []);
  const [startDate, setStartDate] = useState<string>(initialRange.start);
  const [endDate, setEndDate] = useState<string>(initialRange.end);

  // Secondary Sales Graph Granularity State (Hourly | By Day | Monthly | Yearly)
  const [secondaryGranularity, setSecondaryGranularity] =
    useState<SecondarySalesGranularity>('hourly');

  // FEFO Expiry Tab State
  const [expiryBucket, setExpiryBucket] = useState<'7' | '15' | '30'>('7');

  // Grafino AI 2.0 Business Advisor Drawer State
  const [advisorOpen, setAdvisorOpen] = useState(false);
  const [advisorTab, setAdvisorTab] = useState<AdvisorTabId>('chat');

  const handleOpenAdvisor = (tab: AdvisorTabId) => {
    setAdvisorTab(tab);
    setAdvisorOpen(true);
  };

  const handleSelectPreset = (preset: Exclude<PeriodicPreset, 'custom'>) => {
    const range = getPresetDateRange(preset);
    setPeriodicPreset(preset);
    setStartDate(range.start);
    setEndDate(range.end);
  };

  const handleStepHeroPeriod = (delta: -1 | 1) => {
    setHeroAnchorDate((prev) => {
      const next = new Date(prev);
      if (heroMode === 'daily') {
        next.setMonth(next.getMonth() + delta);
      } else {
        next.setFullYear(next.getFullYear() + delta);
      }
      return next;
    });
  };

  const handleResetHeroPeriod = () => {
    setHeroAnchorDate(new Date());
  };

  // 1. Hero Sales Series (Daily / Monthly / Yearly)
  const heroSeries = useMemo(
    () => computeHeroSalesSeries(documents, heroMode, heroAnchorDate, expenses),
    [documents, heroMode, heroAnchorDate, expenses]
  );

  // 1b. Sales Performance Breakdown (Synced to Daily / Monthly / Yearly active period)
  const heroRange = useMemo(
    () => getHeroModeDateRange(heroMode, heroAnchorDate),
    [heroMode, heroAnchorDate]
  );

  const heroFilteredDocuments = useMemo(
    () => filterDocumentsByDateRange(documents, heroRange.start, heroRange.end),
    [documents, heroRange.start, heroRange.end]
  );

  const salesBreakdowns = useMemo(
    () => computeSalesBreakdowns(heroFilteredDocuments, branches, staff),
    [heroFilteredDocuments, branches, staff]
  );

  const activeBreakdownRows = useMemo(() => {
    if (breakdownTab === 'branch') return salesBreakdowns.byBranch;
    if (breakdownTab === 'counter') return salesBreakdowns.byCounter;
    if (breakdownTab === 'cashier') return salesBreakdowns.byCashier;
    return salesBreakdowns.byRole;
  }, [breakdownTab, salesBreakdowns]);

  const breakdownNameColumnLabel =
    breakdownTab === 'branch'
      ? 'Branch'
      : breakdownTab === 'counter'
      ? 'Counter'
      : breakdownTab === 'cashier'
      ? 'Cashier'
      : 'Role';

  // 2. Periodic Reports Filtered Documents, Expenses & Summary
  const periodicDocuments = useMemo(
    () => filterDocumentsByDateRange(documents, startDate, endDate),
    [documents, startDate, endDate]
  );

  const periodicExpenses = useMemo(
    () => filterExpensesByDateRange(expenses, startDate, endDate),
    [expenses, startDate, endDate]
  );

  const periodicSummary = useMemo(
    () => computePeriodicSummary(periodicDocuments, categories, periodicExpenses),
    [periodicDocuments, categories, periodicExpenses]
  );

  // 3. Secondary Sales Graph Series (Hourly / By Day / Monthly / Yearly)
  const secondarySeries = useMemo(
    () =>
      computeSecondarySalesSeries(
        periodicDocuments,
        documents,
        secondaryGranularity,
        new Date()
      ),
    [periodicDocuments, documents, secondaryGranularity]
  );

  // 4. Donut Chart Geometry for Top Product Groups
  const donutSegments = useMemo(() => {
    const radius = 52;
    const circumference = 2 * Math.PI * radius;
    let cumulativePct = 0;
    return periodicSummary.topProductGroups.map((group) => {
      const dashLen = (group.sharePct / 100) * circumference;
      const offset = -((cumulativePct / 100) * circumference);
      cumulativePct += group.sharePct;
      return {
        ...group,
        radius,
        circumference,
        dashArray: `${Math.max(0, dashLen - 1.5)} ${circumference}`,
        dashOffset: offset,
      };
    });
  }, [periodicSummary.topProductGroups]);

  // 5. Low-Stock & Expiring Batches (FEFO)
  const lowStockProducts = useMemo(
    () =>
      products
        .filter((p) => p.active && p.stockQty <= p.minStock)
        .sort((a, b) => a.stockQty - b.stockQty),
    [products]
  );

  const expiryBuckets = useMemo(
    () => classifyExpiringBatches(productBatches),
    [productBatches]
  );

  const displayedExpiring = useMemo(() => {
    if (expiryBucket === '7') return [...expiryBuckets.expired, ...expiryBuckets.within7];
    if (expiryBucket === '15') return expiryBuckets.within15;
    return expiryBuckets.within30;
  }, [expiryBucket, expiryBuckets]);

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const topProductMax = periodicSummary.topProducts[0]?.revenue ?? 1;
  const topCustomerMax = periodicSummary.topCustomers[0]?.revenue ?? 1;

  return (
    <div className="space-y-4 w-full max-w-full overflow-hidden">
      {/* ROW 1: HERO SALES CHART (Monthly / Daily / Yearly) + TOTAL SALES SUMMARY */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-9 w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-4 lg:p-5 shadow-xs flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 leading-tight">
                {heroSeries.title}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{heroSeries.subtitle}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Daily / Monthly / Yearly Switcher */}
              <div
                role="group"
                aria-label="Primary sales timeframe"
                className="inline-flex flex-wrap items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200"
              >
                {(
                  [
                    { id: 'daily', label: 'Daily' },
                    { id: 'monthly', label: 'Monthly' },
                    { id: 'yearly', label: 'Yearly' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setHeroMode(tab.id)}
                    aria-pressed={heroMode === tab.id}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      heroMode === tab.id
                        ? 'bg-[#2563EB] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Chart Style Toggle (Bar vs Line) */}
              <div
                role="group"
                aria-label="Chart visual style"
                className="inline-flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200"
              >
                <button
                  type="button"
                  onClick={() => setHeroChartStyle('bar')}
                  aria-label="Bar chart view"
                  aria-pressed={heroChartStyle === 'bar'}
                  title="Bar chart"
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    heroChartStyle === 'bar'
                      ? 'bg-white text-[#2563EB] shadow-xs'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setHeroChartStyle('line')}
                  aria-label="Line chart view"
                  aria-pressed={heroChartStyle === 'line'}
                  title="Line chart"
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    heroChartStyle === 'line'
                      ? 'bg-white text-[#2563EB] shadow-xs'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Refresh + Prev/Next Period Controls */}
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleResetHeroPeriod}
                  aria-label="Reset to current period"
                  title="Reset to current period"
                  className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStepHeroPeriod(-1)}
                  aria-label="Previous period"
                  title="Previous period"
                  className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStepHeroPeriod(1)}
                  aria-label="Next period"
                  title="Next period"
                  className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          <SalesChartCanvas
            points={heroSeries.points}
            chartStyle={heroChartStyle}
            axisLabel={heroSeries.axisLabel}
            compactLabels={heroMode === 'daily'}
            showTopValues={heroMode !== 'daily'}
            heightClass="h-[205px]"
          />
        </section>

        {/* Right Hero Card: Total Sales + Top Performing Period */}
        <section className="lg:col-span-3 w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-4 lg:p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="text-sm font-semibold text-slate-600">Total Sales</div>
            <div className="mt-2 font-mono tabular-nums text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              {formatDashMoney(heroSeries.totalSales)}
            </div>
            <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
              {heroSeries.receiptCount} receipts · Gross {formatDashMoney(heroSeries.totalProfit)}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-200">
            <div className="text-xs font-medium text-slate-500">
              {heroSeries.topPerformerMetricTitle}
            </div>
            <div className="mt-1 text-sm font-bold text-slate-900">
              {heroSeries.topPerformerLabel}
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-lg font-extrabold text-[#2563EB]">
              {formatDashMoney(heroSeries.topPerformerAmount)}
            </div>
          </div>
        </section>
      </div>

      {/* FINANCIAL PROFIT & EXPENSE KPI STRIP (Synced to Daily / Monthly / Yearly active period) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">Total Sales (PKR)</div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-extrabold text-[#2563EB]">
            {formatDashMoney(heroSeries.totalSales)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {heroSeries.receiptCount} receipts · {heroSeries.title}
          </div>
        </div>

        <div className="w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">Gross Profit (PKR)</div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-extrabold text-slate-900">
            {formatDashMoney(heroSeries.totalProfit)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Net sales minus COGS &amp; tax
          </div>
        </div>

        <div className="w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">Total Expenses (PKR)</span>
            <button
              type="button"
              onClick={() => setActiveManagementModule('expenses')}
              className="text-[11px] font-semibold text-[#2563EB] hover:underline cursor-pointer"
            >
              View →
            </button>
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-extrabold text-amber-700">
            {formatDashMoney(heroSeries.totalExpenses)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Salaries, rent, utilities &amp; shop bills
          </div>
        </div>

        <div
          className={`w-full max-w-full overflow-hidden bg-white rounded-xl p-4 shadow-xs border ${
            heroSeries.netProfit >= 0 ? 'border-emerald-200' : 'border-red-200'
          }`}
        >
          <div className="text-xs font-semibold text-slate-500">Net Profit (PKR)</div>
          <div
            className={`mt-1.5 font-mono tabular-nums text-xl font-extrabold ${
              heroSeries.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {formatDashMoney(heroSeries.netProfit)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Gross Profit minus Total Expenses
          </div>
        </div>
      </div>

      {/* GRAFINO AI 2.0 BUSINESS ADVISOR (Hidden automatically if AI disabled/unconfigured) */}
      <GrafinoAIAdvisorCard onOpenTab={handleOpenAdvisor} />

      {/* SALES PERFORMANCE BREAKDOWN (By Branch | By Counter | By Cashier | By Role) */}
      <section className="w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-4 lg:p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Sales Breakdown
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Performance by branch, counter, cashier &amp; role · {heroSeries.title}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Sales breakdown dimension"
            className="flex flex-wrap gap-2"
          >
            {(
              [
                { id: 'branch', label: 'By Branch', Icon: Building2 },
                { id: 'counter', label: 'By Counter', Icon: Monitor },
                { id: 'cashier', label: 'By Cashier', Icon: User },
                { id: 'role', label: 'By Role', Icon: ShieldCheck },
              ] as const
            ).map(({ id, label, Icon }) => {
              const isActive = breakdownTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setBreakdownTab(id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#2563EB] text-white border-[#2563EB] shadow-xs'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {activeBreakdownRows.length === 0 ? (
          <div className="py-10 px-4 text-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60">
            <div className="text-sm font-semibold text-slate-600">
              No completed sales in this period
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Switch between Daily, Monthly, or Yearly above or complete a sale to view performance metrics.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Compact Horizontal Share Progress Bars */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-lg bg-slate-50/70 border border-slate-200/80">
              {activeBreakdownRows.map((row) => (
                <div key={row.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-slate-800 truncate">{row.label}</span>
                      {breakdownTab === 'cashier' && row.subLabel && (
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${getRoleBadgeClasses(
                            row.subLabel
                          )}`}
                        >
                          {row.subLabel}
                        </span>
                      )}
                      {breakdownTab === 'counter' && row.subLabel && (
                        <span className="text-[11px] text-slate-500 truncate">
                          · {row.subLabel}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                      <span className="font-bold text-slate-900">
                        {formatDashMoney(row.netSales)}
                      </span>
                      <span className="text-[11px] font-semibold text-[#2563EB] w-11 text-right">
                        {row.sharePercent.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-200/80 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#2563EB] transition-all duration-300"
                      style={{
                        width: `${row.sharePercent > 0 ? Math.max(2, row.sharePercent) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Responsive Breakdown Table */}
            <div className="w-full overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 font-semibold">{breakdownNameColumnLabel}</th>
                    <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Bills</th>
                    <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Items</th>
                    <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                      Discounts
                    </th>
                    <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                      Refunds
                    </th>
                    <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                      Net Sales (PKR)
                    </th>
                    <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                      Share (%)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeBreakdownRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2 min-w-[140px]">
                          {breakdownTab === 'role' ? (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-semibold ${getRoleBadgeClasses(
                                row.label
                              )}`}
                            >
                              {row.label}
                            </span>
                          ) : (
                            <>
                              <span className="font-semibold text-slate-900">{row.label}</span>
                              {breakdownTab === 'cashier' && row.subLabel && (
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${getRoleBadgeClasses(
                                    row.subLabel
                                  )}`}
                                >
                                  {row.subLabel}
                                </span>
                              )}
                              {breakdownTab === 'counter' && row.subLabel && (
                                <span className="text-[11px] text-slate-500 whitespace-nowrap">
                                  ({row.subLabel})
                                </span>
                              )}
                              {breakdownTab === 'branch' && row.subLabel && (
                                <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
                                  {row.subLabel}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {row.invoiceCount}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {row.itemsSold}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {row.discounts > 0 ? formatDashMoney(row.discounts) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-600 whitespace-nowrap">
                        {row.refunds > 0 ? `-${formatDashMoney(row.refunds)}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {formatDashMoney(row.netSales)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          <div className="hidden sm:block w-14 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#2563EB]"
                              style={{
                                width: `${row.sharePercent > 0 ? Math.max(4, row.sharePercent) : 0}%`,
                              }}
                            />
                          </div>
                          <span className="font-semibold text-[#2563EB] w-11 text-right">
                            {row.sharePercent.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-200 font-bold text-slate-900">
                    <td className="py-2.5 px-3">Total</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {salesBreakdowns.totals.invoiceCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {salesBreakdowns.totals.itemsSold}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatDashMoney(salesBreakdowns.totals.discounts)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-600 whitespace-nowrap">
                      {salesBreakdowns.totals.refunds > 0
                        ? `-${formatDashMoney(salesBreakdowns.totals.refunds)}`
                        : formatDashMoney(0)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#2563EB] whitespace-nowrap">
                      {formatDashMoney(salesBreakdowns.totals.netSales)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {salesBreakdowns.totals.netSales > 0 ? '100.0%' : '0.0%'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* ROW 2: PERIODIC REPORTS HEADER BAR */}
      <div className="w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl px-3.5 lg:px-4 py-3 shadow-xs flex flex-wrap items-center justify-between gap-2.5 lg:gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Calendar className="w-4 h-4 text-[#2563EB] shrink-0" />
          <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
            Periodic Reports{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-600">
              ( {formatDisplayDate(startDate)} - {formatDisplayDate(endDate)} )
            </span>
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Periodic report range presets"
            className="inline-flex flex-wrap items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200"
          >
            {(
              [
                { id: 'today', label: 'Today' },
                { id: 'week', label: '7 Days' },
                { id: 'month', label: 'This Month' },
                { id: 'year', label: 'This Year' },
                { id: 'all', label: 'All Time' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset.id)}
                aria-pressed={periodicPreset === preset.id}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  periodicPreset === preset.id
                    ? 'bg-white text-[#2563EB] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <label className="sr-only" htmlFor="periodic-start-date">
              From date
            </label>
            <input
              id="periodic-start-date"
              type="date"
              value={startDate}
              onChange={(e) => {
                setPeriodicPreset('custom');
                setStartDate(e.target.value);
              }}
              className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 text-slate-800 font-mono text-xs focus:outline-none focus:border-[#2563EB]"
            />
            <span className="text-slate-400">–</span>
            <label className="sr-only" htmlFor="periodic-end-date">
              To date
            </label>
            <input
              id="periodic-end-date"
              type="date"
              value={endDate}
              onChange={(e) => {
                setPeriodicPreset('custom');
                setEndDate(e.target.value);
              }}
              className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 text-slate-800 font-mono text-xs focus:outline-none focus:border-[#2563EB]"
            />
          </div>
        </div>
      </div>

      {/* ROW 3: PERIODIC REPORTS MIDDLE 3-COLUMN GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Box 1: Top Products */}
        <section className="lg:col-span-4 w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-4 lg:p-5 shadow-xs flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">Top Products</h3>
              <p className="text-xs text-slate-500">Top selling items in selected period</p>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              {periodicSummary.topProducts.length} items
            </span>
          </div>

          {periodicSummary.topProducts.length === 0 ? (
            <div className="flex-1 min-h-[215px] flex items-center justify-center text-sm text-slate-400">
              No data to display
            </div>
          ) : (
            <div className="space-y-3 flex-1">
              {periodicSummary.topProducts.map((item) => {
                const widthPct = Math.max(
                  8,
                  Math.round((item.revenue / Math.max(1, topProductMax)) * 100)
                );
                return (
                  <div key={item.productId} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800 truncate">{item.name}</span>
                      <span className="font-mono tabular-nums font-bold text-slate-900 shrink-0">
                        {formatMoney(item.revenue)}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#2563EB]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                      <span>{item.sku}</span>
                      <span>
                        {item.qty} {item.unit} sold
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Box 2: Interactive Sales Graph (Hourly | By Day | Monthly | Yearly) */}
        <section className="lg:col-span-5 w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-4 lg:p-5 shadow-xs flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                {secondarySeries.title}
              </h3>
              <p className="text-xs text-slate-500">{secondarySeries.subtitle}</p>
            </div>

            <div
              role="group"
              aria-label="Secondary sales chart granularity"
              className="inline-flex flex-wrap items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200"
            >
              {(
                [
                  { id: 'hourly', label: 'Hourly' },
                  { id: 'daily', label: 'By Day' },
                  { id: 'monthly', label: 'Monthly' },
                  { id: 'yearly', label: 'Yearly' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSecondaryGranularity(tab.id)}
                  aria-pressed={secondaryGranularity === tab.id}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    secondaryGranularity === tab.id
                      ? 'bg-[#2563EB] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 flex flex-col justify-end">
            <SalesChartCanvas
              points={secondarySeries.points}
              chartStyle="bar"
              compactLabels={secondaryGranularity === 'daily' || secondaryGranularity === 'hourly'}
              showTopValues={secondaryGranularity === 'yearly'}
              axisLabel={
                secondaryGranularity === 'hourly'
                  ? 'Hour of Day'
                  : secondaryGranularity === 'daily'
                  ? 'Day of Month (Last 14 Days)'
                  : secondaryGranularity === 'monthly'
                  ? 'Month'
                  : 'Year'
              }
              heightClass="h-[215px]"
            />
          </div>
        </section>

        {/* Box 3: Total Sales (Amount) Big Hero Display */}
        <section className="lg:col-span-3 w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-4 lg:p-5 shadow-xs flex flex-col justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Total Sales (Amount)
            </h3>
            <p className="text-xs text-slate-500">Net of returns in selected period</p>
          </div>

          <div className="my-5 lg:my-6 flex flex-col items-center justify-center text-center">
            <div className="font-mono tabular-nums text-3xl sm:text-4xl xl:text-[38px] font-extrabold text-[#2563EB] tracking-tight leading-none">
              {formatDashMoney(periodicSummary.totalSales)}
            </div>
            {periodicSummary.refundsTotal > 0 && (
              <div className="mt-2 text-xs font-mono tabular-nums text-red-600">
                Refunds: -{formatDashMoney(periodicSummary.refundsTotal)}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-200">
            <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500">Receipts</div>
              <div className="font-mono tabular-nums text-sm font-bold text-slate-900">
                {periodicSummary.receiptCount}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500">Avg Basket</div>
              <div className="font-mono tabular-nums text-sm font-bold text-slate-900">
                {formatDashMoney(periodicSummary.avgBasket)}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500">Gross Profit</div>
              <div className="font-mono tabular-nums text-sm font-bold text-emerald-700">
                {formatDashMoney(periodicSummary.grossProfit)}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500">Margin %</div>
              <div className="font-mono tabular-nums text-sm font-bold text-slate-900">
                {periodicSummary.marginPct.toFixed(1)}%
              </div>
            </div>
            <div className="p-2 rounded-lg bg-amber-50/60 border border-amber-200">
              <div className="text-[11px] text-amber-800">Total Expenses</div>
              <div className="font-mono tabular-nums text-sm font-bold text-amber-700">
                {formatDashMoney(periodicSummary.totalExpenses)}
              </div>
            </div>
            <div
              className={`p-2 rounded-lg border ${
                periodicSummary.netProfit >= 0
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : 'bg-red-50/70 border-red-200'
              }`}
            >
              <div className="text-[11px] text-slate-600">Net Profit</div>
              <div
                className={`font-mono tabular-nums text-sm font-bold ${
                  periodicSummary.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {formatDashMoney(periodicSummary.netProfit)}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* ROW 4: TOP PRODUCT GROUPS (Donut Chart) + TOP CUSTOMERS (Top 5) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Top Product Groups */}
        <section className="lg:col-span-5 w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-4 lg:p-5 shadow-xs flex flex-col">
          <div className="mb-4">
            <h3 className="font-display text-base font-bold text-slate-900">
              Top Product Groups
            </h3>
            <p className="text-xs text-slate-500">
              Top selling product groups in selected period
            </p>
          </div>

          {periodicSummary.topProductGroups.length === 0 ? (
            <div className="flex-1 min-h-[190px] flex items-center justify-center text-sm text-slate-400">
              No data to display
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-5 flex-1">
              {/* Crisp SVG Donut */}
              <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
                <svg
                  viewBox="0 0 140 140"
                  className="w-full h-full -rotate-90"
                  role="img"
                  aria-label="Top product groups revenue distribution"
                >
                  <circle
                    cx="70"
                    cy="70"
                    r="52"
                    fill="none"
                    stroke="#F1F5F9"
                    strokeWidth="20"
                  />
                  {donutSegments.map((seg) => (
                    <circle
                      key={seg.categoryId}
                      cx="70"
                      cy="70"
                      r={seg.radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="20"
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                    />
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                  <span className="text-[10px] font-medium text-slate-500 uppercase tracking-wide">
                    Groups
                  </span>
                  <span className="font-mono tabular-nums text-base font-extrabold text-slate-900">
                    {periodicSummary.topProductGroups.length}
                  </span>
                </div>
              </div>

              {/* Category Legend */}
              <div className="flex-1 w-full space-y-2.5">
                {periodicSummary.topProductGroups.map((group) => (
                  <div
                    key={group.categoryId}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: group.color }}
                      />
                      <span className="font-medium text-slate-800 truncate">{group.name}</span>
                    </div>
                    <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                      <span className="text-slate-500">{group.sharePct.toFixed(1)}%</span>
                      <span className="font-bold text-slate-900">
                        {formatMoney(group.revenue)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Top Customers (Top 5) */}
        <section className="lg:col-span-7 w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-4 lg:p-5 shadow-xs flex flex-col">
          <div className="mb-4">
            <h3 className="font-display text-base font-bold text-slate-900">Top Customers</h3>
            <p className="text-xs text-slate-500">
              Lead customers in selected period (top 5)
            </p>
          </div>

          {periodicSummary.topCustomers.length === 0 ? (
            <div className="flex-1 min-h-[190px] flex items-center justify-center text-sm text-slate-400">
              No data to display
            </div>
          ) : (
            <div className="space-y-3.5 flex-1 justify-center flex flex-col">
              {periodicSummary.topCustomers.map((cust, idx) => {
                const widthPct = Math.max(
                  10,
                  Math.round((cust.revenue / Math.max(1, topCustomerMax)) * 100)
                );
                return (
                  <div key={cust.customerId} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded bg-slate-100 border border-slate-200 font-mono text-[11px] font-bold text-slate-700 flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-semibold text-slate-900 truncate">{cust.name}</span>
                        <span className="text-[11px] text-slate-500 font-mono tabular-nums shrink-0">
                          ({cust.visits} {cust.visits === 1 ? 'order' : 'orders'})
                        </span>
                      </div>
                      <span className="font-mono tabular-nums font-bold text-[#2563EB] shrink-0">
                        {formatMoney(cust.revenue)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#3B82F6]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* ROW 5: OPERATIONAL ALERTS (LOW-STOCK + EXPIRING SOON FEFO BATCHES) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-5 w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-4 lg:p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700" />
              <h3 className="font-display text-sm font-bold text-slate-900">
                Low-Stock Alerts ({lowStockProducts.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveManagementModule('documents')}
              className="text-xs text-[#2563EB] hover:underline font-semibold cursor-pointer"
            >
              Create Purchase →
            </button>
          </div>

          {lowStockProducts.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              All products are above minimum reorder thresholds.
            </div>
          ) : (
            <div className="space-y-2">
              {lowStockProducts.map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-lg bg-slate-50 border border-amber-200 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">{p.name}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {p.sku} · Min: {p.minStock} {p.unit}
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-bold text-amber-700 shrink-0">
                    {p.stockQty} {p.unit} left
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-7 w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-4 lg:p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2.5 lg:gap-3 mb-4">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-red-700" />
              <h3 className="font-display text-sm font-bold text-slate-900">
                Expiring Soon Batch Warnings (FEFO)
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: '7',
                    label: `≤ 7 Days (${expiryBuckets.expired.length + expiryBuckets.within7.length})`,
                  },
                  { id: '15', label: `8–15 Days (${expiryBuckets.within15.length})` },
                  { id: '30', label: `16–30 Days (${expiryBuckets.within30.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setExpiryBucket(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                    expiryBucket === tab.id
                      ? tab.id === '7'
                        ? 'bg-red-50 border border-red-200 text-red-700'
                        : 'bg-amber-50 border border-amber-200 text-amber-700'
                      : 'bg-slate-50 border border-slate-200 text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {displayedExpiring.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No active batches expiring in this window.
            </div>
          ) : (
            <div className="space-y-2">
              {displayedExpiring.map((batch) => {
                const prod = productById.get(batch.productId);
                return (
                  <div
                    key={batch.id}
                    className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {prod?.name ?? batch.productId}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                        Batch {batch.batchNumber} · Exp {batch.expiryDate} · Qty {batch.quantity}{' '}
                        {prod?.unit ?? 'pcs'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-mono tabular-nums text-xs font-bold ${
                          batch.daysRemaining <= 7 ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {batch.daysRemaining <= 0
                          ? 'EXPIRED'
                          : `${batch.daysRemaining}d left`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveManagementModule('stock-expiry')}
                        className="px-2.5 py-1 rounded bg-white hover:bg-amber-50 border border-slate-200 text-[11px] font-semibold text-amber-700 cursor-pointer"
                      >
                        Manage
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <GrafinoAIAdvisorPanel
        open={advisorOpen}
        initialTab={advisorTab}
        onClose={() => setAdvisorOpen(false)}
      />
    </div>
  );
};
