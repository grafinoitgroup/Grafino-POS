import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CopyCheck,
  Loader2,
  MessageSquare,
  PackageSearch,
  Send,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { deductShopAICreditsInMaster, normalizeShopCode } from '../../lib/firebase';
import type { AIAgentAction } from '../../types/pos';
import {
  AI_DISPLAY_NAME,
  askGrafinoBusinessAdvisor,
  getAICreditCost,
  getAIQuotaStatus,
  isAIConfiguredAndEnabled,
  runAICatalogHealthCheck,
  runAIReorderAndDeadStock,
  type AIDeadStockAlert,
  type AIDuplicateGroup,
  type AILossMakingItem,
  type AIMissingDataItem,
  type AIReorderAlert,
} from '../../utils/aiImportEngine';
import { formatMoney, roundMoney } from '../../utils/posEngine';
import { AIQuotaExceededModal } from '../modals/AIBulkImportModal';

export type AdvisorTabId = 'chat' | 'reorder' | 'health';

const QUICK_ASK_CHIPS = [
  'Aaj ka asli net profit kitna hai?',
  'Sab se zyada udhar kis par hai?',
  'Aaj ke top 5 items kaunse hain?',
] as const;

const QUICK_ACTION_CHIPS = [
  'Bijli ka bill 15000 cash add kar do',
  'Sab se zyada udhar wale ko WhatsApp reminder bhejo',
  'Low stock ka order supplier ko WhatsApp karo',
  'Damage stock minus karna hai',
] as const;

const CONFIRM_KEYWORDS = ['yes', 'y', 'haan', 'han', 'ji', 'ok', 'confirm', 'done'];
const CANCEL_KEYWORDS = ['no', 'n', 'nahi', 'na', 'cancel'];
const PENDING_ACTION_PROMPT_SUFFIX =
  "\n\nConfirm karne ke liye 'Yes' (ya 'Haan') likhein, ya cancel karne ke liye 'No' (ya 'Nahi') likhein.";

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

interface GrafinoAIAdvisorCardProps {
  onOpenTab: (tab: AdvisorTabId) => void;
}

/**
 * Clean, minimalist Dashboard entry card for Grafino AI 2.0 Business Advisor.
 * Hidden automatically if AI is not enabled / configured.
 */
export const GrafinoAIAdvisorCard: React.FC<GrafinoAIAdvisorCardProps> = ({ onOpenTab }) => {
  const { aiConfig } = usePOS();
  const aiEnabled = isAIConfiguredAndEnabled(aiConfig);
  if (!aiEnabled) return null;

  const chatCost = getAICreditCost(aiConfig, 'chat_advisor');
  const reorderCost = getAICreditCost(aiConfig, 'reorder_insights');
  const healthCost = getAICreditCost(aiConfig, 'catalog_audit');
  const quota = getAIQuotaStatus(aiConfig, 'chat_advisor');

  return (
    <section
      aria-label={`${AI_DISPLAY_NAME} Business Advisor`}
      className="bg-white border border-indigo-200/80 rounded-xl p-4 shadow-xs"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                {AI_DISPLAY_NAME} Business Advisor
              </h3>
              <span
                className={`text-[11px] font-mono font-semibold tabular-nums ${
                  quota.tone === 'exhausted'
                    ? 'text-red-600'
                    : quota.tone === 'low'
                    ? 'text-amber-700'
                    : 'text-indigo-700'
                }`}
              >
                {quota.remainingCredits} / {quota.monthlyCredits} credits left
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Ask business questions in Roman Urdu, Urdu, or English, detect low &amp; dead stock, or audit catalog errors.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="advisor-open-chat"
            onClick={() => onOpenTab('chat')}
            className="h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span>AI Chat ({chatCost} Cr)</span>
          </button>
          <button
            type="button"
            data-testid="advisor-open-reorder"
            onClick={() => onOpenTab('reorder')}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <PackageSearch className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>Reorder &amp; Dead Stock ({reorderCost} Cr)</span>
          </button>
          <button
            type="button"
            data-testid="advisor-open-health"
            onClick={() => onOpenTab('health')}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
            <span>Catalog Health ({healthCost} Cr)</span>
          </button>
        </div>
      </div>
    </section>
  );
};

interface GrafinoAIAdvisorPanelProps {
  open: boolean;
  initialTab?: AdvisorTabId;
  onClose: () => void;
}

function getDateKeyLocal(isoOrDate: string): string {
  const dt = new Date(isoOrDate);
  if (Number.isNaN(dt.getTime())) return isoOrDate.slice(0, 10);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const GrafinoAIAdvisorPanel: React.FC<GrafinoAIAdvisorPanelProps> = ({
  open,
  initialTab = 'chat',
  onClose,
}) => {
  const {
    aiConfig,
    activeStore,
    activeCashier,
    boundShopCode,
    documents,
    expenses,
    products,
    categories,
    entities,
    executeAIAgentAction,
    showToast,
  } = usePOS();

  const roleKey = String(activeCashier?.role || '').trim().toLowerCase();
  const canExecuteActions =
    roleKey === 'owner' || roleKey === 'admin' || roleKey === 'super_admin';

  const [activeTab, setActiveTab] = useState<AdvisorTabId>(initialTab);
  const [quotaModalOpen, setQuotaModalOpen] = useState(false);

  // Sync tab whenever the panel opens with a specific initialTab
  React.useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  // Chat state (text-only)
  const [questionInput, setQuestionInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pendingAction, setPendingAction] = useState<AIAgentAction | null>(null);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Reorder & Dead-Stock state
  const [reorderLoading, setReorderLoading] = useState(false);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const [reorderResult, setReorderResult] = useState<{
    summary: string;
    reorderAlerts: AIReorderAlert[];
    deadStockAlerts: AIDeadStockAlert[];
  } | null>(null);

  // Catalog Health Check state
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthResult, setHealthResult] = useState<{
    summary: string;
    lossMakingItems: AILossMakingItem[];
    duplicateGroups: AIDuplicateGroup[];
    missingDataItems: AIMissingDataItem[];
  } | null>(null);

  const chatCost = getAICreditCost(aiConfig, 'chat_advisor');
  const reorderCost = getAICreditCost(aiConfig, 'reorder_insights');
  const healthCost = getAICreditCost(aiConfig, 'catalog_audit');
  const quotaStatus = useMemo(() => getAIQuotaStatus(aiConfig, 'chat_advisor'), [aiConfig]);

  const categoryNameById = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  // Compact aggregated live POS summary for Chat Advisor
  const liveDataBundle = useMemo(() => {
    const now = new Date();
    const todayKey = getDateKeyLocal(now.toISOString());
    const monthPrefix = todayKey.slice(0, 7);
    const nowMs = now.getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    let todaySales = 0;
    let todayRefunds = 0;
    let todayGrossProfit = 0;
    let todayReceipts = 0;
    let monthSales = 0;
    let monthRefunds = 0;
    let monthGrossProfit = 0;
    let monthReceipts = 0;

    const todayProductMap = new Map<string, { name: string; qty: number; revenue: number }>();
    const monthProductMap = new Map<string, { name: string; qty: number; revenue: number }>();
    const sold30Map = new Map<string, number>();
    const sold60Map = new Map<string, number>();
    const lastSaleMsMap = new Map<string, number>();

    for (const doc of documents) {
      if (doc.status !== 'completed') continue;
      if (doc.type !== '200' && doc.type !== '220') continue;

      const docDateKey = getDateKeyLocal(doc.createdAt);
      const docMs = new Date(doc.createdAt).getTime();
      const daysAgo = Number.isFinite(docMs) ? Math.max(0, (nowMs - docMs) / dayMs) : 999;
      const isSale = doc.type === '200';
      const sign = isSale ? 1 : -1;

      if (docDateKey === todayKey) {
        if (isSale) {
          todaySales += doc.grandTotal || 0;
          todayReceipts += 1;
        } else {
          todayRefunds += doc.grandTotal || 0;
        }
        todayGrossProfit += sign * (doc.grossProfit || 0);
      }

      if (docDateKey.startsWith(monthPrefix)) {
        if (isSale) {
          monthSales += doc.grandTotal || 0;
          monthReceipts += 1;
        } else {
          monthRefunds += doc.grandTotal || 0;
        }
        monthGrossProfit += sign * (doc.grossProfit || 0);
      }

      if (isSale && Array.isArray(doc.items)) {
        for (const item of doc.items) {
          const pid = item.productId || item.sku || item.name;
          const qty = Math.max(0, Number(item.quantity) || 0);
          const rev = Math.max(0, Number(item.lineTotal ?? item.unitPrice * qty) || 0);

          if (docDateKey === todayKey) {
            const cur = todayProductMap.get(pid) ?? { name: item.name, qty: 0, revenue: 0 };
            cur.qty += qty;
            cur.revenue += rev;
            todayProductMap.set(pid, cur);
          }
          if (docDateKey.startsWith(monthPrefix)) {
            const cur = monthProductMap.get(pid) ?? { name: item.name, qty: 0, revenue: 0 };
            cur.qty += qty;
            cur.revenue += rev;
            monthProductMap.set(pid, cur);
          }
          if (daysAgo <= 30) {
            sold30Map.set(pid, (sold30Map.get(pid) ?? 0) + qty);
          }
          if (daysAgo <= 60) {
            sold60Map.set(pid, (sold60Map.get(pid) ?? 0) + qty);
          }
          if (Number.isFinite(docMs)) {
            const prevLast = lastSaleMsMap.get(pid) ?? 0;
            if (docMs > prevLast) lastSaleMsMap.set(pid, docMs);
          }
        }
      }
    }

    let todayExpenses = 0;
    let monthExpenses = 0;
    for (const exp of expenses) {
      const key = exp.date || '';
      if (key === todayKey) todayExpenses += Number(exp.amount) || 0;
      if ((exp.monthKey || key.slice(0, 7)) === monthPrefix) {
        monthExpenses += Number(exp.amount) || 0;
      }
    }

    const todayNetSales = roundMoney(todaySales - todayRefunds);
    const monthNetSales = roundMoney(monthSales - monthRefunds);
    const todayNetProfit = roundMoney(todayGrossProfit - todayExpenses);
    const monthNetProfit = roundMoney(monthGrossProfit - monthExpenses);

    const topTodayProducts = Array.from(todayProductMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5)
      .map((p) => ({ name: p.name, qty: p.qty, revenuePKR: roundMoney(p.revenue) }));

    const topMonthProducts = Array.from(monthProductMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5)
      .map((p) => ({ name: p.name, qty: p.qty, revenuePKR: roundMoney(p.revenue) }));

    const customersWithUdhar = entities
      .filter((e) => e.isCustomer && (e.creditBalance || 0) > 0)
      .sort((a, b) => (b.creditBalance || 0) - (a.creditBalance || 0))
      .slice(0, 20)
      .map((e) => ({
        id: e.id,
        name: e.name,
        phone: e.phone || '',
        balance: roundMoney(e.creditBalance || 0),
      }));

    const topUdhar = customersWithUdhar.slice(0, 10).map((e) => ({
      name: e.name,
      phone: e.phone,
      balancePKR: e.balance,
    }));

    const compactProductsForAgent = products
      .filter((p) => p.active)
      .slice(0, 150)
      .map((p) => ({
        id: p.id,
        name: p.name,
        salePrice: roundMoney(p.retailPrice),
        costPrice: roundMoney(p.costPrice),
        stock: p.stockQty,
      }));

    const totalUdhar = roundMoney(
      entities
        .filter((e) => e.isCustomer && (e.creditBalance || 0) > 0)
        .reduce((sum, e) => sum + (e.creditBalance || 0), 0)
    );

    const inventoryEntries = products
      .filter((p) => p.active)
      .map((p) => {
        const sold30 = sold30Map.get(p.id) ?? 0;
        const sold60 = sold60Map.get(p.id) ?? 0;
        const lastMs = lastSaleMsMap.get(p.id);
        const daysSinceLastSale = lastMs
          ? Math.max(0, Math.floor((nowMs - lastMs) / dayMs))
          : 90;
        return {
          productId: p.id,
          sku: p.sku,
          name: p.name,
          category: categoryNameById.get(p.categoryId) ?? '',
          unit: p.unit,
          stockQty: p.stockQty,
          minStock: p.minStock,
          costPrice: roundMoney(p.costPrice),
          retailPrice: roundMoney(p.retailPrice),
          soldLast30Days: sold30,
          soldLast60Days: sold60,
          daysSinceLastSale,
          stockValuePKR: roundMoney(Math.max(0, p.stockQty) * Math.max(0, p.costPrice)),
        };
      });

    const lowStock = inventoryEntries
      .filter((p) => p.stockQty <= p.minStock)
      .sort((a, b) => a.stockQty - b.stockQty)
      .slice(0, 15);

    const deadStock = inventoryEntries
      .filter((p) => p.stockQty > 0 && p.soldLast60Days === 0)
      .sort((a, b) => b.stockValuePKR - a.stockValuePKR)
      .slice(0, 15);

    const compactSuppliers = entities
      .filter((e) => e.isSupplier)
      .slice(0, 30)
      .map((e) => ({
        id: e.id,
        name: e.name,
        phone: e.phone || '',
      }));

    const lowStockProducts = inventoryEntries
      .filter((p) => p.stockQty <= p.minStock)
      .sort((a, b) => a.stockQty - b.stockQty)
      .slice(0, 25)
      .map((p) => ({
        id: p.productId,
        name: p.name,
        stock: p.stockQty,
        minStock: p.minStock,
      }));

    const shopSummaryJson = {
      shopName: activeStore?.name || 'Shop',
      currency: 'PKR',
      today: {
        date: todayKey,
        receipts: todayReceipts,
        netSalesPKR: todayNetSales,
        refundsPKR: roundMoney(todayRefunds),
        grossProfitPKR: roundMoney(todayGrossProfit),
        expensesPKR: roundMoney(todayExpenses),
        netProfitPKR: todayNetProfit,
        topProducts: topTodayProducts,
      },
      thisMonth: {
        month: monthPrefix,
        receipts: monthReceipts,
        netSalesPKR: monthNetSales,
        refundsPKR: roundMoney(monthRefunds),
        grossProfitPKR: roundMoney(monthGrossProfit),
        expensesPKR: roundMoney(monthExpenses),
        netProfitPKR: monthNetProfit,
        topProducts: topMonthProducts,
      },
      udhar: {
        totalReceivablePKR: totalUdhar,
        topCustomers: topUdhar,
      },
      customersWithUdhar,
      suppliers: compactSuppliers,
      products: compactProductsForAgent,
      lowStockProducts,
      inventoryStats: {
        totalActiveProducts: inventoryEntries.length,
        lowStockCount: inventoryEntries.filter((p) => p.stockQty <= p.minStock).length,
        lowStockSample: lowStock,
        deadStock60DaysCount: inventoryEntries.filter(
          (p) => p.stockQty > 0 && p.soldLast60Days === 0
        ).length,
        deadStockSample: deadStock,
      },
    };

    // Prioritize low stock, fast movers, and idle stock for the reorder endpoint
    const prioritizedInventory = [...inventoryEntries]
      .sort((a, b) => {
        const score = (x: typeof a) =>
          (x.stockQty <= x.minStock ? 1000 : 0) +
          (x.soldLast60Days === 0 && x.stockQty > 0 ? 500 : 0) +
          x.soldLast30Days;
        return score(b) - score(a);
      })
      .slice(0, 120);

    const catalogSummary = products.slice(0, 220).map((p) => ({
      productId: p.id,
      sku: p.sku,
      name: p.name,
      categoryId: p.categoryId || '',
      categoryName: categoryNameById.get(p.categoryId) ?? '',
      costPrice: roundMoney(p.costPrice),
      salePrice: roundMoney(p.retailPrice),
      wholesalePrice: roundMoney(p.wholesalePrice),
      stockQty: p.stockQty,
      active: p.active,
    }));

    return { shopSummaryJson, prioritizedInventory, catalogSummary };
  }, [documents, expenses, products, entities, categoryNameById, activeStore?.name]);

  const deductCredits = async (amount: number) => {
    const shopCode = normalizeShopCode(
      boundShopCode || activeStore?.shopCode || activeStore?.code || ''
    );
    if (!shopCode) return;
    await deductShopAICreditsInMaster(shopCode, amount, aiConfig, activeStore);
  };

  const handleSendChat = async (presetQuestion?: string) => {
    const q = (presetQuestion ?? questionInput).trim();
    if (!q || chatLoading) return;

    const nowTime = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    if (pendingAction) {
      const normalizedReply = q.toLowerCase();

      if (CONFIRM_KEYWORDS.includes(normalizedReply)) {
        const userMsg: ChatMessage = {
          id: `u-${Date.now()}`,
          role: 'user',
          text: q,
          timestamp: nowTime(),
        };
        setMessages((prev) => [...prev, userMsg]);
        if (!presetQuestion) setQuestionInput('');
        setChatError(null);

        const actionToRun = pendingAction;
        setPendingAction(null);

        if (!canExecuteActions) {
          const msg = 'Only Owner or Admin accounts can execute Grafino AI Agent actions.';
          showToast('warning', msg);
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: msg,
              timestamp: nowTime(),
            },
          ]);
          setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
          return;
        }

        setChatLoading(true);
        try {
          const result = await executeAIAgentAction(actionToRun);
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: result.ok
                ? `Done! Action execute ho gaya: ${result.message}`
                : `Action execute nahi ho saka: ${result.message}`,
              timestamp: nowTime(),
            },
          ]);
        } catch (err) {
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: `Action execute nahi ho saka: ${
                err instanceof Error ? err.message : 'Unexpected error.'
              }`,
              timestamp: nowTime(),
            },
          ]);
        } finally {
          setChatLoading(false);
          setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
        }
        return;
      }

      if (CANCEL_KEYWORDS.includes(normalizedReply)) {
        const userMsg: ChatMessage = {
          id: `u-${Date.now()}`,
          role: 'user',
          text: q,
          timestamp: nowTime(),
        };
        setPendingAction(null);
        setMessages((prev) => [
          ...prev,
          userMsg,
          {
            id: `a-${Date.now() + 1}`,
            role: 'assistant',
            text: 'Theek hai, action cancel kar diya gaya hai.',
            timestamp: nowTime(),
          },
        ]);
        if (!presetQuestion) setQuestionInput('');
        setChatError(null);
        setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
        return;
      }

      // User typed a completely new question — clear pending action and continue normally
      setPendingAction(null);
    }

    if (quotaStatus.remainingCredits < chatCost) {
      setQuotaModalOpen(true);
      return;
    }

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: q,
      timestamp: nowTime(),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!presetQuestion) setQuestionInput('');
    setChatError(null);
    setChatLoading(true);

    try {
      const res = await askGrafinoBusinessAdvisor(q, liveDataBundle.shopSummaryJson, aiConfig);
      if (!res.ok) {
        if (res.status === 402) {
          setQuotaModalOpen(true);
        }
        setChatError(res.error);
        return;
      }

      await deductCredits(res.creditsRequired);

      const validAction = res.proposedAction ?? null;
      setPendingAction(validAction);
      const replyText = validAction ? `${res.answer}${PENDING_ACTION_PROMPT_SUFFIX}` : res.answer;

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: replyText,
          timestamp: nowTime(),
        },
      ]);
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      setChatError(
        err instanceof Error
          ? err.message
          : `${AI_DISPLAY_NAME} could not respond. No credits were deducted.`
      );
    } finally {
      setChatLoading(false);
    }
  };

  const handleRunReorderAnalysis = async () => {
    if (reorderLoading) return;
    if (quotaStatus.remainingCredits < reorderCost) {
      setQuotaModalOpen(true);
      return;
    }

    setReorderError(null);
    setReorderLoading(true);
    try {
      const res = await runAIReorderAndDeadStock(liveDataBundle.prioritizedInventory, aiConfig);
      if (!res.ok) {
        if (res.status === 402) {
          setQuotaModalOpen(true);
        }
        setReorderError(res.error);
        return;
      }

      await deductCredits(res.creditsRequired);
      setReorderResult({
        summary: res.summary,
        reorderAlerts: res.reorderAlerts,
        deadStockAlerts: res.deadStockAlerts,
      });
      showToast(
        'success',
        `Reorder & Dead-Stock scan complete (${res.creditsRequired} credits used).`
      );
    } catch (err) {
      setReorderError(
        err instanceof Error
          ? err.message
          : 'Could not run reorder & dead-stock scan. No credits were deducted.'
      );
    } finally {
      setReorderLoading(false);
    }
  };

  const handleRunHealthCheck = async () => {
    if (healthLoading) return;
    if (quotaStatus.remainingCredits < healthCost) {
      setQuotaModalOpen(true);
      return;
    }

    setHealthError(null);
    setHealthLoading(true);
    try {
      const res = await runAICatalogHealthCheck(liveDataBundle.catalogSummary, aiConfig);
      if (!res.ok) {
        if (res.status === 402) {
          setQuotaModalOpen(true);
        }
        setHealthError(res.error);
        return;
      }

      await deductCredits(res.creditsRequired);
      setHealthResult({
        summary: res.summary,
        lossMakingItems: res.lossMakingItems,
        duplicateGroups: res.duplicateGroups,
        missingDataItems: res.missingDataItems,
      });
      showToast(
        'success',
        `Catalog Health Check complete (${res.creditsRequired} credits used).`
      );
    } catch (err) {
      setHealthError(
        err instanceof Error
          ? err.message
          : 'Could not run catalog health check. No credits were deducted.'
      );
    } finally {
      setHealthLoading(false);
    }
  };

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex justify-end"
        role="dialog"
        aria-modal="true"
        aria-label={`${AI_DISPLAY_NAME} Business Advisor`}
      >
        <div
          className="flex-1 hidden sm:block"
          onClick={onClose}
          aria-hidden="true"
        />
        <div className="w-full sm:max-w-2xl h-[100dvh] bg-white border-l border-slate-200 shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="safe-top sticky top-0 z-10 px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display font-bold text-sm text-slate-900 truncate">
                  {AI_DISPLAY_NAME} Business Advisor
                </h2>
                <p className="text-[11px] font-mono tabular-nums text-slate-500">
                  {quotaStatus.remainingCredits} / {quotaStatus.monthlyCredits} credits remaining
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Business Advisor"
              className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 3 Tabs */}
          <div
            role="tablist"
            aria-label="Business Advisor tools"
            className="px-4 sm:px-5 pt-2.5 border-b border-slate-200 bg-white flex flex-nowrap overflow-x-auto no-scrollbar gap-1 shrink-0"
          >
            {(
              [
                {
                  id: 'chat' as const,
                  label: `AI Chat (${chatCost} Cr)`,
                  Icon: MessageSquare,
                },
                {
                  id: 'reorder' as const,
                  label: `Reorder & Dead Stock (${reorderCost} Cr)`,
                  Icon: PackageSearch,
                },
                {
                  id: 'health' as const,
                  label: `Catalog Health Check (${healthCost} Cr)`,
                  Icon: ShieldAlert,
                },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(id)}
                  className={`px-3 py-2 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-indigo-600 text-indigo-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab Body */}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* TAB 1: TEXT-ONLY AI CHAT */}
            {activeTab === 'chat' && (
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                  {/* Quick-Ask Roman Urdu Chips */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Quick Questions (Roman Urdu)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {QUICK_ASK_CHIPS.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          disabled={chatLoading}
                          onClick={() => void handleSendChat(chip)}
                          className="px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-xs font-medium text-slate-700 hover:text-indigo-700 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  </div>

                  {messages.length === 0 && !chatLoading && (
                    <div className="py-10 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4">
                      <MessageSquare className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                      <div className="text-xs font-semibold text-slate-700">
                        Ask anything about your live shop sales, profit, expenses, or Udhar
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Write in Roman Urdu, Urdu, or English. Each reply costs {chatCost} credit.
                      </p>
                    </div>
                  )}

                  <div className="space-y-3">
                    {messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${
                          msg.role === 'user' ? 'items-end' : 'items-start'
                        } gap-2`}
                      >
                        <div
                          className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                            msg.role === 'user'
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-100 text-slate-800 border border-slate-200/80'
                          }`}
                        >
                          <div>{msg.text}</div>
                          <div
                            className={`mt-1 text-[10px] font-mono ${
                              msg.role === 'user' ? 'text-indigo-200' : 'text-slate-400'
                            }`}
                          >
                            {msg.role === 'assistant' ? `${AI_DISPLAY_NAME} · ` : ''}
                            {msg.timestamp}
                          </div>
                        </div>
                      </div>
                    ))}

                    {chatLoading && (
                      <div className="flex justify-start">
                        <div className="rounded-xl px-3.5 py-2.5 bg-slate-100 border border-slate-200/80 text-xs text-slate-600 inline-flex items-center gap-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                          <span>Analyzing live shop data...</span>
                        </div>
                      </div>
                    )}
                    <div ref={messagesEndRef} />
                  </div>

                  {chatError && (
                    <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                      {chatError}
                    </div>
                  )}
                </div>

                {/* Quick-Action Roman Urdu Chips + Text-only input footer (NO voice / mic) */}
                <div className="sticky bottom-0 z-10 border-t border-slate-200 bg-slate-50 shrink-0 pb-safe">
                  <div className="px-4 pt-2.5 pb-1 flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5">
                    {QUICK_ACTION_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        data-touch-exempt="true"
                        disabled={chatLoading}
                        onClick={() => void handleSendChat(chip)}
                        className="px-2.5 py-1.5 sm:py-1 rounded-md bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-200 text-[11px] font-medium text-slate-700 hover:text-emerald-700 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        ⚡ {chip}
                      </button>
                    ))}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSendChat();
                    }}
                    className="px-4 pb-3 pt-2 flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={questionInput}
                      onChange={(e) => setQuestionInput(e.target.value)}
                      placeholder={
                        pendingAction
                          ? "Type 'Yes' (Haan) to confirm or 'No' (Nahi) to cancel..."
                          : 'Ask a question or give a command in Roman Urdu, Urdu, or English...'
                      }
                      disabled={chatLoading}
                      className="flex-1 min-w-0 h-11 sm:h-10 px-3.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      type="submit"
                      disabled={chatLoading || !questionInput.trim()}
                      className="h-11 sm:h-10 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {chatLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>Send</span>
                    </button>
                  </form>
                </div>
              </div>
            )}

            {/* TAB 2: SMART REORDER & DEAD-STOCK DETECTOR */}
            {activeTab === 'reorder' && (
              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-900">
                      Smart Reorder &amp; Dead-Stock Detector
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Spots fast-moving low-stock items to reorder and idle 45–60+ day stock tying up cash.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="run-reorder-scan-btn"
                    onClick={() => void handleRunReorderAnalysis()}
                    disabled={reorderLoading}
                    className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {reorderLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <PackageSearch className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {reorderLoading
                        ? 'Scanning...'
                        : `Run Analysis (${reorderCost} Credits)`}
                    </span>
                  </button>
                </div>

                {reorderError && (
                  <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">
                    {reorderError}
                  </div>
                )}

                {!reorderResult && !reorderLoading && (
                  <div className="py-12 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                    Click <strong>Run Analysis</strong> to generate Reorder Alerts and Dead-Stock Clearance tips.
                  </div>
                )}

                {reorderResult && (
                  <div className="space-y-5">
                    <div className="p-3 rounded-lg bg-indigo-50/70 border border-indigo-200 text-indigo-950 font-medium">
                      {reorderResult.summary}
                    </div>

                    {/* Table A: Reorder Alerts */}
                    <div className="space-y-2">
                      <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                        <span>Reorder Alerts ({reorderResult.reorderAlerts.length})</span>
                      </h3>
                      {reorderResult.reorderAlerts.length === 0 ? (
                        <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-slate-500 text-center">
                          No urgent reorder alerts detected.
                        </div>
                      ) : (
                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                              <tr>
                                <th className="py-2 px-3 font-semibold">Product</th>
                                <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">
                                  In Stock
                                </th>
                                <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">
                                  Order Qty
                                </th>
                                <th className="py-2 px-3 font-semibold">Reason</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {reorderResult.reorderAlerts.map((item, idx) => (
                                <tr key={`${item.productId || item.name}-${idx}`}>
                                  <td className="py-2.5 px-3">
                                    <div className="font-semibold text-slate-900">{item.name}</div>
                                    <div className="flex items-center gap-1.5 mt-0.5">
                                      {item.sku && (
                                        <span className="font-mono text-[10px] text-slate-400">
                                          {item.sku}
                                        </span>
                                      )}
                                      <span
                                        className={`text-[10px] font-bold uppercase ${
                                          item.urgency === 'high'
                                            ? 'text-red-600'
                                            : item.urgency === 'medium'
                                            ? 'text-amber-700'
                                            : 'text-slate-500'
                                        }`}
                                      >
                                        {item.urgency}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                                    {item.currentStock} {item.unit}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-indigo-700 whitespace-nowrap">
                                    +{item.suggestedOrderQty} {item.unit}
                                  </td>
                                  <td className="py-2.5 px-3 text-slate-600">{item.reason}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* Table B: Dead Stock Alerts */}
                    <div className="space-y-2">
                      <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                        <TrendingDown className="w-4 h-4 text-rose-600" />
                        <span>Dead-Stock Alerts ({reorderResult.deadStockAlerts.length})</span>
                      </h3>
                      {reorderResult.deadStockAlerts.length === 0 ? (
                        <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-slate-500 text-center">
                          No idle dead-stock items detected.
                        </div>
                      ) : (
                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                              <tr>
                                <th className="py-2 px-3 font-semibold">Product</th>
                                <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">
                                  Idle
                                </th>
                                <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">
                                  Tied Value
                                </th>
                                <th className="py-2 px-3 font-semibold">Clearance Tip</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {reorderResult.deadStockAlerts.map((item, idx) => (
                                <tr key={`${item.productId || item.name}-${idx}`}>
                                  <td className="py-2.5 px-3">
                                    <div className="font-semibold text-slate-900">{item.name}</div>
                                    <div className="font-mono text-[10px] text-slate-400">
                                      {item.currentStock} {item.unit} on hand
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-600 whitespace-nowrap">
                                    {item.daysIdle}d
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-800 whitespace-nowrap">
                                    {formatMoney(item.stockValue)}
                                  </td>
                                  <td className="py-2.5 px-3 text-slate-600">
                                    {item.clearanceTip}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: AI CATALOG HEALTH CHECK */}
            {activeTab === 'health' && (
              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-900">AI Catalog Health Check</div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Finds loss-making prices, likely duplicate product names, and missing cost/category fields.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="run-health-scan-btn"
                    onClick={() => void handleRunHealthCheck()}
                    disabled={healthLoading}
                    className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {healthLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldAlert className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {healthLoading
                        ? 'Auditing...'
                        : `Scan Catalog (${healthCost} Credits)`}
                    </span>
                  </button>
                </div>

                {healthError && (
                  <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">
                    {healthError}
                  </div>
                )}

                {!healthResult && !healthLoading && (
                  <div className="py-12 text-center rounded-xl border border-dashed border-slate-200 text-slate-500">
                    Click <strong>Scan Catalog</strong> to check your {products.length} products for pricing and duplicate issues.
                  </div>
                )}

                {healthResult && (
                  <div className="space-y-5">
                    <div className="p-3 rounded-lg bg-indigo-50/70 border border-indigo-200 text-indigo-950 font-medium">
                      {healthResult.summary}
                    </div>

                    {/* 1. Loss-Making Items */}
                    <div className="space-y-2">
                      <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-red-600" />
                        <span>
                          Loss-Making / Inverted Pricing ({healthResult.lossMakingItems.length})
                        </span>
                      </h3>
                      {healthResult.lossMakingItems.length === 0 ? (
                        <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200 text-emerald-800">
                          No loss-making products detected.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {healthResult.lossMakingItems.map((item, idx) => (
                            <div
                              key={`${item.productId || item.name}-${idx}`}
                              className="p-3 rounded-lg bg-rose-50/60 border border-rose-200 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-900">{item.name}</span>
                                <span className="font-mono tabular-nums text-[11px] font-semibold text-rose-700 whitespace-nowrap">
                                  Cost {formatMoney(item.costPrice)} · Sale {formatMoney(item.salePrice)}
                                </span>
                              </div>
                              <div className="text-rose-800">{item.issue}</div>
                              <div className="text-[11px] text-slate-600">
                                Fix: {item.suggestion}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 2. Likely Duplicates */}
                    <div className="space-y-2">
                      <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                        <CopyCheck className="w-4 h-4 text-amber-600" />
                        <span>
                          Likely Duplicate Products ({healthResult.duplicateGroups.length})
                        </span>
                      </h3>
                      {healthResult.duplicateGroups.length === 0 ? (
                        <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200 text-emerald-800">
                          No likely duplicate names found.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {healthResult.duplicateGroups.map((group, idx) => (
                            <div
                              key={`${group.primaryName}-${idx}`}
                              className="p-3 rounded-lg bg-amber-50/60 border border-amber-200 space-y-1"
                            >
                              <div className="font-bold text-slate-900">
                                {group.primaryName}{' '}
                                <span className="font-normal text-amber-800">
                                  vs {group.duplicateNames.join(', ')}
                                </span>
                              </div>
                              <div className="text-amber-900">{group.reason}</div>
                              <div className="text-[11px] text-slate-600">
                                Fix: {group.suggestion}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 3. Missing Cost / Category */}
                    <div className="space-y-2">
                      <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-slate-600" />
                        <span>
                          Missing Cost or Category ({healthResult.missingDataItems.length})
                        </span>
                      </h3>
                      {healthResult.missingDataItems.length === 0 ? (
                        <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200 text-emerald-800">
                          All scanned products have cost prices and valid categories.
                        </div>
                      ) : (
                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                              <tr>
                                <th className="py-2 px-3 font-semibold">Product</th>
                                <th className="py-2 px-3 font-semibold">Missing</th>
                                <th className="py-2 px-3 font-semibold">Suggestion</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {healthResult.missingDataItems.map((item, idx) => (
                                <tr key={`${item.productId || item.name}-${idx}`}>
                                  <td className="py-2 px-3 font-semibold text-slate-900">
                                    {item.name}
                                  </td>
                                  <td className="py-2 px-3 text-rose-700 font-medium">
                                    {item.missingFields.join(', ')}
                                  </td>
                                  <td className="py-2 px-3 text-slate-600">{item.suggestion}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {quotaModalOpen && (
        <AIQuotaExceededModal
          monthlyCredits={quotaStatus.monthlyCredits}
          usedCredits={quotaStatus.usedCredits}
          remainingCredits={quotaStatus.remainingCredits}
          onClose={() => setQuotaModalOpen(false)}
        />
      )}
    </>
  );
};
