import React, { useMemo, useRef, useState } from 'react';
import {
  Building,
  Calendar,
  Camera,
  Edit3,
  Loader2,
  Plus,
  ReceiptText,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import { deductShopAICreditsInMaster, normalizeShopCode } from '../../../lib/firebase';
import type {
  ExpenseCategory,
  ExpensePaymentMethod,
  ExpenseRecord,
} from '../../../types/pos';
import {
  extractExpenseFromImage,
  getAICreditCost,
  getAIQuotaStatus,
  isAIConfiguredAndEnabled,
  readFileAsBase64,
  resolveMediaMimeType,
} from '../../../utils/aiImportEngine';
import { formatMoney } from '../../../utils/posEngine';

const CATEGORY_META: Record<
  ExpenseCategory,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  employee_salary: {
    label: 'Employee Salary',
    shortLabel: 'Salary',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  shop_rent: {
    label: 'Shop Rent',
    shortLabel: 'Shop Rent',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
  },
  godam_rent: {
    label: 'Godam / Warehouse Rent',
    shortLabel: 'Godam Rent',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  utilities: {
    label: 'Utilities (Electricity / Gas / Internet)',
    shortLabel: 'Utilities',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  maintenance: {
    label: 'Maintenance & Repairs',
    shortLabel: 'Maintenance',
    badgeClass: 'bg-orange-50 text-orange-700 border-orange-200',
  },
  transport: {
    label: 'Transport / Loading',
    shortLabel: 'Transport',
    badgeClass: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  },
  misc: {
    label: 'Tea / Refreshments / Misc',
    shortLabel: 'Misc',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  other: {
    label: 'Other Expense',
    shortLabel: 'Other',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

const CATEGORY_OPTIONS: ExpenseCategory[] = [
  'employee_salary',
  'shop_rent',
  'godam_rent',
  'utilities',
  'maintenance',
  'transport',
  'misc',
  'other',
];

const PAYMENT_METHOD_LABELS: Record<ExpensePaymentMethod, string> = {
  cash: 'Cash',
  bank_transfer: 'Bank Transfer',
  easypaisa_jazzcash: 'EasyPaisa / JazzCash',
  cheque: 'Cheque',
};

const PAYMENT_METHOD_OPTIONS: ExpensePaymentMethod[] = [
  'cash',
  'bank_transfer',
  'easypaisa_jazzcash',
  'cheque',
];

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getCurrentMonthKey(): string {
  return getTodayDateString().slice(0, 7);
}

function formatMonthLabel(monthKey: string): string {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return monthKey;
  const [yStr, mStr] = monthKey.split('-');
  const year = Number.parseInt(yStr, 10);
  const monthIdx = Number.parseInt(mStr, 10) - 1;
  const date = new Date(year, monthIdx, 1);
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function formatShortMonthLabel(monthKey: string): string {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return monthKey;
  const [yStr, mStr] = monthKey.split('-');
  const year = Number.parseInt(yStr, 10);
  const monthIdx = Number.parseInt(mStr, 10) - 1;
  const date = new Date(year, monthIdx, 1);
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function buildRecentMonthKeys(count = 12): string[] {
  const keys: string[] = [];
  const now = new Date();
  for (let i = 0; i < count; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return keys;
}

export const ExpensesModule: React.FC = () => {
  const {
    expenses,
    staff,
    activeBranch,
    activeCashier,
    shopQuotas,
    aiConfig,
    activeStore,
    boundShopCode,
    showToast,
    addExpense,
    updateExpense,
    deleteExpense,
  } = usePOS();

  const normalizedRole = (activeCashier?.role || '').toLowerCase();
  const isOwnerOrAdmin =
    normalizedRole === 'owner' ||
    normalizedRole === 'admin' ||
    normalizedRole === 'super_admin';

  const aiEnabled = isAIConfiguredAndEnabled(aiConfig);
  const expenseScanCost = getAICreditCost(aiConfig, 'expense_scan');
  const expenseScanQuota = getAIQuotaStatus(aiConfig, 'expense_scan');
  const billFileInputRef = useRef<HTMLInputElement | null>(null);
  const [scanningBill, setScanningBill] = useState(false);

  const currentMonth = useMemo(() => getCurrentMonthKey(), []);
  const [monthFilter, setMonthFilter] = useState<string>(currentMonth);
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [category, setCategory] = useState<ExpenseCategory>('employee_salary');
  const [selectedStaffId, setSelectedStaffId] = useState<string>('');
  const [customEmployeeName, setCustomEmployeeName] = useState<string>('');
  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [dateInput, setDateInput] = useState(getTodayDateString);
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>('cash');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<ExpenseRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const monthOptions = useMemo(() => {
    const set = new Set<string>(buildRecentMonthKeys(12));
    for (const exp of expenses) {
      const mk = exp.monthKey || exp.date?.slice(0, 7);
      if (mk && /^\d{4}-\d{2}$/.test(mk)) {
        set.add(mk);
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [expenses]);

  const sortedStaff = useMemo(() => {
    return [...staff].sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [staff]);

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return expenses.filter((exp) => {
      const expMonth = exp.monthKey || exp.date?.slice(0, 7) || '';
      if (monthFilter !== 'all' && expMonth !== monthFilter) {
        return false;
      }
      if (categoryFilter !== 'all' && exp.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const catLabel = CATEGORY_META[exp.category]?.label.toLowerCase() ?? '';
      const pmLabel = PAYMENT_METHOD_LABELS[exp.paymentMethod]?.toLowerCase() ?? '';
      return (
        exp.title.toLowerCase().includes(q) ||
        (exp.staffName ?? '').toLowerCase().includes(q) ||
        (exp.notes ?? '').toLowerCase().includes(q) ||
        (exp.referenceNo ?? '').toLowerCase().includes(q) ||
        exp.date.toLowerCase().includes(q) ||
        catLabel.includes(q) ||
        pmLabel.includes(q)
      );
    });
  }, [expenses, monthFilter, categoryFilter, searchQuery]);

  const kpiStats = useMemo(() => {
    let total = 0;
    let salaries = 0;
    let salaryCount = 0;
    let rent = 0;
    let rentCount = 0;
    let utilitiesAndOther = 0;
    let otherCount = 0;

    for (const exp of filteredExpenses) {
      const amt = Number(exp.amount) || 0;
      total += amt;
      if (exp.category === 'employee_salary') {
        salaries += amt;
        salaryCount += 1;
      } else if (exp.category === 'shop_rent' || exp.category === 'godam_rent') {
        rent += amt;
        rentCount += 1;
      } else {
        utilitiesAndOther += amt;
        otherCount += 1;
      }
    }

    return {
      total,
      totalCount: filteredExpenses.length,
      salaries,
      salaryCount,
      rent,
      rentCount,
      utilitiesAndOther,
      otherCount,
    };
  }, [filteredExpenses]);

  const buildSalaryAutoTitle = (employeeName: string, dateVal: string): string => {
    const cleanName = employeeName.trim();
    if (!cleanName) return '';
    const monthStr = formatShortMonthLabel((dateVal || getTodayDateString()).slice(0, 7));
    return `Salary - ${cleanName} (${monthStr})`;
  };

  const openAddModal = () => {
    const today = getTodayDateString();
    setEditingExpense(null);
    setCategory('employee_salary');
    setSelectedStaffId('');
    setCustomEmployeeName('');
    setTitle('');
    setAmountInput('');
    setDateInput(today);
    setPaymentMethod('cash');
    setReferenceNo('');
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (exp: ExpenseRecord) => {
    setEditingExpense(exp);
    setCategory(exp.category);
    if (exp.category === 'employee_salary') {
      if (exp.staffId && staff.some((s) => s.id === exp.staffId)) {
        setSelectedStaffId(exp.staffId);
        setCustomEmployeeName('');
      } else if (exp.staffName) {
        setSelectedStaffId('__custom__');
        setCustomEmployeeName(exp.staffName);
      } else {
        setSelectedStaffId('');
        setCustomEmployeeName('');
      }
    } else {
      setSelectedStaffId('');
      setCustomEmployeeName('');
    }
    setTitle(exp.title);
    setAmountInput(String(exp.amount));
    setDateInput(exp.date || getTodayDateString());
    setPaymentMethod(exp.paymentMethod);
    setReferenceNo(exp.referenceNo ?? '');
    setNotes(exp.notes ?? '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleCategoryChange = (nextCategory: ExpenseCategory) => {
    setCategory(nextCategory);
    setFormError(null);
    if (nextCategory !== 'employee_salary') {
      setSelectedStaffId('');
      setCustomEmployeeName('');
    }
  };

  const handleStaffSelectChange = (value: string) => {
    setSelectedStaffId(value);
    if (value === '__custom__') {
      if (customEmployeeName.trim()) {
        setTitle(buildSalaryAutoTitle(customEmployeeName, dateInput));
      }
      return;
    }
    setCustomEmployeeName('');
    const found = staff.find((s) => s.id === value);
    if (found) {
      setTitle(buildSalaryAutoTitle(found.name, dateInput));
    }
  };

  const handleCustomEmployeeNameChange = (value: string) => {
    setCustomEmployeeName(value);
    if (category === 'employee_salary') {
      setTitle(value.trim() ? buildSalaryAutoTitle(value, dateInput) : '');
    }
  };

  const handleDateChange = (nextDate: string) => {
    setDateInput(nextDate);
    if (category === 'employee_salary' && !editingExpense) {
      const empName =
        selectedStaffId === '__custom__'
          ? customEmployeeName.trim()
          : staff.find((s) => s.id === selectedStaffId)?.name ?? '';
      if (empName && (!title.trim() || title.startsWith(`Salary - ${empName}`))) {
        setTitle(buildSalaryAutoTitle(empName, nextDate));
      }
    }
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsedAmount = Number.parseFloat(amountInput);
    const cleanTitle = title.trim();

    if (!cleanTitle) {
      setFormError('Please enter an expense title.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('Please enter a valid expense amount greater than 0.');
      return;
    }

    const safeDate = dateInput.trim() || getTodayDateString();
    const safeMonthKey = safeDate.slice(0, 7);

    let resolvedStaffId: string | undefined;
    let resolvedStaffName: string | undefined;
    if (category === 'employee_salary') {
      if (selectedStaffId === '__custom__') {
        resolvedStaffName = customEmployeeName.trim() || undefined;
      } else if (selectedStaffId) {
        const matched = staff.find((s) => s.id === selectedStaffId);
        resolvedStaffId = matched?.id;
        resolvedStaffName = matched?.name;
      }
    }

    setSaving(true);
    try {
      if (editingExpense) {
        const updated = await updateExpense(editingExpense.id, {
          category,
          title: cleanTitle,
          amount: parsedAmount,
          date: safeDate,
          monthKey: safeMonthKey,
          paymentMethod,
          staffId: resolvedStaffId ?? '',
          staffName: resolvedStaffName ?? '',
          referenceNo: referenceNo.trim(),
          notes: notes.trim(),
        });
        if (updated) {
          setModalOpen(false);
          setEditingExpense(null);
        }
      } else {
        const created = await addExpense({
          category,
          title: cleanTitle,
          amount: parsedAmount,
          date: safeDate,
          monthKey: safeMonthKey,
          paymentMethod,
          staffId: resolvedStaffId,
          staffName: resolvedStaffName,
          branchId: activeBranch.id,
          referenceNo: referenceNo.trim() || undefined,
          notes: notes.trim() || undefined,
        });
        if (created) {
          setModalOpen(false);
        }
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save expense record.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteExpense(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const triggerBillScanPicker = () => {
    if (scanningBill) return;
    if (!aiEnabled) {
      showToast('warning', 'Grafino AI 2.0 is not enabled or missing an API key.');
      return;
    }
    if (expenseScanQuota.remainingCredits < expenseScanCost) {
      showToast(
        'warning',
        `Insufficient AI credits. Scanning an expense bill requires ${expenseScanCost} credits (${expenseScanQuota.remainingCredits} remaining).`
      );
      return;
    }
    billFileInputRef.current?.click();
  };

  const handleBillFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const mimeType = resolveMediaMimeType(file);
    if (!mimeType) {
      showToast('error', 'Please upload a valid bill photo (JPG, PNG, WEBP) or PDF file.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast('error', 'File is too large. Please upload a bill smaller than 10 MB.');
      return;
    }
    if (expenseScanQuota.remainingCredits < expenseScanCost) {
      showToast(
        'warning',
        `Insufficient AI credits. Scanning an expense bill requires ${expenseScanCost} credits (${expenseScanQuota.remainingCredits} remaining).`
      );
      return;
    }

    setScanningBill(true);
    setFormError(null);
    try {
      const base64 = await readFileAsBase64(file);
      const res = await extractExpenseFromImage(base64, mimeType, aiConfig);
      if (!res.ok) {
        if (modalOpen && !editingExpense) {
          setFormError(res.error);
        }
        showToast('error', res.error);
        return;
      }

      const shopCode = normalizeShopCode(
        boundShopCode || activeStore?.shopCode || activeStore?.code || ''
      );
      if (shopCode) {
        await deductShopAICreditsInMaster(
          shopCode,
          res.creditsRequired,
          aiConfig,
          activeStore
        );
      }

      setEditingExpense(null);
      setCategory(res.expense.category);
      setSelectedStaffId('');
      setCustomEmployeeName('');
      setTitle(res.expense.title);
      setAmountInput(String(res.expense.amount));
      setDateInput(res.expense.date || getTodayDateString());
      setPaymentMethod(res.expense.paymentMethod);
      setReferenceNo(res.expense.referenceNo);
      setNotes(res.expense.notes);
      setFormError(null);
      setModalOpen(true);
      showToast(
        'success',
        `Bill scanned (${res.creditsRequired} credits used). Please review details and click Save Expense.`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to read the uploaded expense bill. No credits were deducted.';
      showToast('error', msg);
    } finally {
      setScanningBill(false);
    }
  };

  const activePeriodLabel =
    monthFilter === 'all' ? 'All Months' : formatMonthLabel(monthFilter);

  return (
    <div className="space-y-4">
      <input
        ref={billFileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="hidden"
        onChange={(e) => void handleBillFileSelected(e)}
      />

      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold text-slate-900">
            Shop Expenses (Salaries, Rent &amp; Overhead)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track employee salaries, shop &amp; godam rent, utilities, maintenance, and operating
            overhead for {activePeriodLabel}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {aiEnabled && (
            <button
              type="button"
              data-testid="scan-expense-bill-btn"
              onClick={triggerBillScanPicker}
              disabled={scanningBill || shopQuotas.isStorageFull}
              className="h-10 min-h-[42px] md:min-h-0 px-3.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-60 text-indigo-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {scanningBill ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Camera className="w-4 h-4 shrink-0" />
              )}
              <span>
                {scanningBill
                  ? 'Scanning Bill...'
                  : `Scan Expense Bill (AI · ${expenseScanCost} Credits)`}
              </span>
            </button>
          )}
          <button
            type="button"
            data-testid="add-expense-btn"
            onClick={openAddModal}
            className="h-10 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Add Expense</span>
          </button>
        </div>
      </div>

      {shopQuotas.isStorageFull && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
          Storage limit reached ({shopQuotas.estimatedStorageMB.toFixed(2)} /{' '}
          {shopQuotas.maxStorageMB} MB). Contact your POS Administrator to upgrade storage before
          adding new expenses.
        </div>
      )}

      {/* 4 Responsive KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Total Expenses
            </span>
            <span className="w-8 h-8 rounded-lg bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 font-display text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpiStats.total)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {kpiStats.totalCount} {kpiStats.totalCount === 1 ? 'entry' : 'entries'} ·{' '}
            {activePeriodLabel}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Employee Salaries
            </span>
            <span className="w-8 h-8 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 font-display text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpiStats.salaries)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {kpiStats.salaryCount} salary {kpiStats.salaryCount === 1 ? 'payout' : 'payouts'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Shop &amp; Godam Rent
            </span>
            <span className="w-8 h-8 rounded-lg bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
              <Building className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 font-display text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpiStats.rent)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {kpiStats.rentCount} rent {kpiStats.rentCount === 1 ? 'payment' : 'payments'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Utilities &amp; Other
            </span>
            <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <Wrench className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 font-display text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpiStats.utilitiesAndOther)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {kpiStats.otherCount} overhead {kpiStats.otherCount === 1 ? 'expense' : 'expenses'}
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          {/* Month Filter */}
          <div className="md:col-span-3 relative">
            <Calendar className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
            <select
              aria-label="Filter by month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:border-[#2563EB] focus:bg-white cursor-pointer"
            >
              <option value="all">All Months</option>
              {monthOptions.map((mk) => (
                <option key={mk} value={mk}>
                  {formatMonthLabel(mk)} ({mk})
                </option>
              ))}
            </select>
          </div>

          {/* Category Filter */}
          <div className="md:col-span-4">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as ExpenseCategory | 'all')}
              className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:border-[#2563EB] focus:bg-white cursor-pointer"
            >
              <option value="all">All Categories</option>
              {CATEGORY_OPTIONS.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_META[cat].label}
                </option>
              ))}
            </select>
          </div>

          {/* Search Input */}
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, employee, reference #, or notes..."
              aria-label="Search expenses"
              className="w-full h-9 pl-9 pr-8 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:bg-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded hover:bg-slate-200 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Responsive Expenses Table */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
        {filteredExpenses.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <ReceiptText className="w-6 h-6" />
            </div>
            <h3 className="font-display font-bold text-sm text-slate-800">No expenses found</h3>
            <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
              {expenses.length === 0
                ? 'Start recording staff salaries, shop & godam rent, utility bills, and daily operating overhead.'
                : 'No expense records match your selected month, category, or search filter.'}
            </p>
            <div className="mt-4 flex items-center justify-center gap-2">
              {(monthFilter !== 'all' || categoryFilter !== 'all' || searchQuery) &&
                expenses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMonthFilter('all');
                      setCategoryFilter('all');
                      setSearchQuery('');
                    }}
                    className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Show All Expenses
                  </button>
                )}
              <button
                type="button"
                onClick={openAddModal}
                className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Expense</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Mobile Expense Cards (< md) */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredExpenses.map((exp) => {
                const catInfo = CATEGORY_META[exp.category] ?? CATEGORY_META.other;
                return (
                  <div
                    key={exp.id}
                    className="w-full max-w-full overflow-hidden p-3.5 space-y-2.5"
                  >
                    {/* Top row: Expense Title (left) & full Rs. Amount (right) */}
                    <div className="flex items-start justify-between gap-3 min-w-0">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-sm text-slate-900 break-words leading-snug">
                          {exp.title}
                        </div>
                        {(exp.staffName || exp.referenceNo) && (
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                            {exp.staffName && (
                              <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                                <UserCheck className="w-3 h-3 shrink-0" />
                                <span>{exp.staffName}</span>
                              </span>
                            )}
                            {exp.referenceNo && (
                              <span className="font-mono break-all">
                                Ref: {exp.referenceNo}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="font-mono font-bold text-sm text-slate-900 whitespace-nowrap tabular-nums shrink-0">
                        {formatMoney(exp.amount)}
                      </div>
                    </div>

                    {/* Middle row: Category badge, Date & Payment Method */}
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border font-semibold ${catInfo.badgeClass}`}
                      >
                        {catInfo.shortLabel}
                      </span>
                      <span className="font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {exp.date}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-medium text-slate-700 whitespace-nowrap">
                        {PAYMENT_METHOD_LABELS[exp.paymentMethod] ?? exp.paymentMethod}
                      </span>
                    </div>

                    {/* Bottom row: Notes (if any) & actions */}
                    {(exp.notes || isOwnerOrAdmin) && (
                      <div className="flex items-start justify-between gap-2 pt-2 border-t border-slate-100">
                        <div className="min-w-0 flex-1 text-xs text-slate-500 break-words">
                          {exp.notes ? exp.notes : ''}
                        </div>
                        <div className="inline-flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditModal(exp)}
                            aria-label={`Edit ${exp.title}`}
                            className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white active:bg-slate-100 text-slate-700 inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5 shrink-0" />
                            <span>Edit</span>
                          </button>
                          {isOwnerOrAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(exp)}
                              aria-label={`Delete ${exp.title}`}
                              className="min-h-[38px] px-3 rounded-lg border border-rose-200 bg-rose-50 active:bg-rose-100 text-rose-700 inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    {!exp.notes && !isOwnerOrAdmin && (
                      <div className="flex justify-end pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => openEditModal(exp)}
                          aria-label={`Edit ${exp.title}`}
                          className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white active:bg-slate-100 text-slate-700 inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5 shrink-0" />
                          <span>Edit</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Non-truncated Mobile Filtered Total Footer */}
              <div className="w-full max-w-full overflow-hidden p-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
                <div className="min-w-0 text-xs font-semibold text-slate-600">
                  Filtered Total
                  <span className="ml-1 text-[11px] font-normal text-slate-500">
                    ({filteredExpenses.length}{' '}
                    {filteredExpenses.length === 1 ? 'record' : 'records'})
                  </span>
                </div>
                <div className="font-mono text-sm font-bold text-slate-900 whitespace-nowrap tabular-nums shrink-0">
                  {formatMoney(kpiStats.total)}
                </div>
              </div>
            </div>

            {/* Desktop Expenses Table (md+ unchanged) */}
            <div className="hidden md:block">
              <div className="w-full overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4 whitespace-nowrap">Date</th>
                      <th className="py-3 px-4 whitespace-nowrap">Category</th>
                      <th className="py-3 px-4">Title / Employee</th>
                      <th className="py-3 px-4 whitespace-nowrap">Payment Method</th>
                      <th className="py-3 px-4">Notes</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Amount (PKR)</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredExpenses.map((exp) => {
                      const catInfo = CATEGORY_META[exp.category] ?? CATEGORY_META.other;
                      return (
                        <tr
                          key={exp.id}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap tabular-nums">
                            {exp.date}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${catInfo.badgeClass}`}
                            >
                              {catInfo.shortLabel}
                            </span>
                          </td>
                          <td className="py-3 px-4 min-w-[200px]">
                            <div className="font-semibold text-slate-900">{exp.title}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                              {exp.staffName && (
                                <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                                  <UserCheck className="w-3 h-3 shrink-0" />
                                  {exp.staffName}
                                </span>
                              )}
                              {exp.referenceNo && (
                                <span className="font-mono text-slate-500">
                                  Ref: {exp.referenceNo}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-slate-700 font-medium whitespace-nowrap">
                            {PAYMENT_METHOD_LABELS[exp.paymentMethod] ?? exp.paymentMethod}
                          </td>
                          <td className="py-3 px-4 text-slate-500 max-w-[240px]">
                            {exp.notes ? (
                              <span className="line-clamp-2">{exp.notes}</span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 whitespace-nowrap tabular-nums">
                            {formatMoney(exp.amount)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openEditModal(exp)}
                                aria-label={`Edit ${exp.title}`}
                                title="Edit expense"
                                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 inline-flex items-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(exp)}
                                aria-label={`Delete ${exp.title}`}
                                title="Delete expense"
                                className="h-8 w-8 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50 border-t border-slate-200 text-xs font-bold text-slate-900">
                      <td colSpan={5} className="py-3 px-4 text-right text-slate-600">
                        Filtered Total ({filteredExpenses.length}{' '}
                        {filteredExpenses.length === 1 ? 'record' : 'records'})
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-sm font-bold text-slate-900 whitespace-nowrap tabular-nums">
                        {formatMoney(kpiStats.total)}
                      </td>
                      <td className="py-3 px-4" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Expense Modal (Full-screen sheet on mobile < md, centered modal on desktop) */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingExpense ? 'Edit Expense' : 'Add Expense'}
        >
          <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-h-[90vh] md:max-w-xl md:rounded-xl bg-white border-0 md:border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="safe-top sticky top-0 z-10 px-4 md:px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
                  <Wallet className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display font-bold text-sm text-slate-900 truncate">
                    {editingExpense ? 'Edit Expense Record' : 'Add New Expense'}
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    Saved directly to your shop&apos;s private database
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="w-9 h-9 md:w-8 md:h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Form Body */}
            <form onSubmit={handleSaveExpense} className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                {formError && (
                  <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-medium">
                    {formError}
                  </div>
                )}

                {!editingExpense && aiEnabled && (
                  <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-start gap-2 min-w-0">
                      <Sparkles className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="font-semibold text-indigo-950">
                          Auto-fill from Bill Photo or PDF
                        </div>
                        <p className="text-[11px] text-indigo-800/80">
                          Upload a utility bill, rent receipt, or invoice to pre-fill fields before
                          saving ({expenseScanQuota.remainingCredits} credits left).
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={triggerBillScanPicker}
                      disabled={scanningBill || shopQuotas.isStorageFull}
                      className="h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {scanningBill ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Camera className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {scanningBill
                          ? 'Scanning...'
                          : `Scan Bill (${expenseScanCost} Credits)`}
                      </span>
                    </button>
                  </div>
                )}

                {/* Category Selector */}
                <div>
                  <label
                    htmlFor="expense-category"
                    className="block font-semibold text-slate-700 mb-1.5"
                  >
                    Expense Category
                  </label>
                  <select
                    id="expense-category"
                    value={category}
                    onChange={(e) => handleCategoryChange(e.target.value as ExpenseCategory)}
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-medium focus:outline-none focus:border-[#2563EB] focus:bg-white cursor-pointer"
                  >
                    {CATEGORY_OPTIONS.map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_META[cat].label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Employee Salary Quick Picker */}
                {category === 'employee_salary' && (
                  <div className="p-3.5 rounded-xl bg-blue-50/60 border border-blue-200/80 space-y-2.5">
                    <div>
                      <label
                        htmlFor="expense-staff-select"
                        className="block font-semibold text-blue-950 mb-1"
                      >
                        Select Employee (Auto-fills Salary Title)
                      </label>
                      <select
                        id="expense-staff-select"
                        value={selectedStaffId}
                        onChange={(e) => handleStaffSelectChange(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg bg-white border border-blue-200 text-slate-900 font-medium focus:outline-none focus:border-[#2563EB] cursor-pointer"
                      >
                        <option value="">-- Choose staff member (optional) --</option>
                        {sortedStaff.map((member) => (
                          <option key={member.id} value={member.id}>
                            {member.name} ({member.role.toUpperCase()}
                            {member.active ? '' : ' · Inactive'})
                          </option>
                        ))}
                        <option value="__custom__">+ Type Custom Employee Name</option>
                      </select>
                    </div>

                    {selectedStaffId === '__custom__' && (
                      <div>
                        <label
                          htmlFor="expense-custom-employee"
                          className="block font-semibold text-blue-950 mb-1"
                        >
                          Employee Name
                        </label>
                        <input
                          id="expense-custom-employee"
                          type="text"
                          value={customEmployeeName}
                          onChange={(e) => handleCustomEmployeeNameChange(e.target.value)}
                          placeholder="e.g. Ali Hassan (Helper / Guard / Driver)"
                          className="w-full h-9 px-3 rounded-lg bg-white border border-blue-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Title */}
                <div>
                  <label
                    htmlFor="expense-title"
                    className="block font-semibold text-slate-700 mb-1.5"
                  >
                    Title <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="expense-title"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={
                      category === 'employee_salary'
                        ? 'e.g. Salary - Ali (Dec 2026)'
                        : category === 'shop_rent'
                          ? 'e.g. Main Shop Monthly Rent'
                          : category === 'godam_rent'
                            ? 'e.g. Godam / Warehouse Rent'
                            : 'e.g. Electricity Bill (LESCO / K-Electric)'
                    }
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                </div>

                {/* Amount & Date */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="expense-amount"
                      className="block font-semibold text-slate-700 mb-1.5"
                    >
                      Amount (PKR) <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="expense-amount"
                      type="number"
                      min="1"
                      step="any"
                      required
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder="0.00"
                      className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono font-bold text-slate-900 placeholder:text-slate-400 tabular-nums focus:outline-none focus:border-[#2563EB] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="expense-date"
                      className="block font-semibold text-slate-700 mb-1.5"
                    >
                      Expense Date <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="expense-date"
                      type="date"
                      required
                      value={dateInput}
                      onChange={(e) => handleDateChange(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 tabular-nums focus:outline-none focus:border-[#2563EB] focus:bg-white"
                    />
                  </div>
                </div>

                {/* Payment Method & Reference # */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="expense-payment-method"
                      className="block font-semibold text-slate-700 mb-1.5"
                    >
                      Payment Method
                    </label>
                    <select
                      id="expense-payment-method"
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)}
                      className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-medium focus:outline-none focus:border-[#2563EB] focus:bg-white cursor-pointer"
                    >
                      {PAYMENT_METHOD_OPTIONS.map((pm) => (
                        <option key={pm} value={pm}>
                          {PAYMENT_METHOD_LABELS[pm]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="expense-reference"
                      className="block font-semibold text-slate-700 mb-1.5"
                    >
                      Reference / Receipt # <span className="text-slate-400 font-normal">(optional)</span>
                    </label>
                    <input
                      id="expense-reference"
                      type="text"
                      value={referenceNo}
                      onChange={(e) => setReferenceNo(e.target.value)}
                      placeholder="e.g. Bill #4512 / Slip #09"
                      className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:bg-white"
                    />
                  </div>
                </div>

                {/* Notes */}
                <div>
                  <label
                    htmlFor="expense-notes"
                    className="block font-semibold text-slate-700 mb-1.5"
                  >
                    Notes <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <textarea
                    id="expense-notes"
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Add landlord details, meter reading, salary advance adjustments, etc."
                    className="w-full p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:bg-white resize-none"
                  />
                </div>
              </div>

              {/* Modal Footer */}
              <div className="sticky bottom-0 z-10 px-4 md:px-5 pt-3 pb-safe md:py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-10 min-h-[42px] md:min-h-0 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || (!editingExpense && shopQuotas.isStorageFull)}
                  className="h-10 min-h-[42px] md:min-h-0 px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                >
                  {saving
                    ? 'Saving...'
                    : editingExpense
                      ? 'Save Changes'
                      : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Delete Expense"
        >
          <div className="w-full max-w-sm rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="p-5">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mb-3">
                <Trash2 className="w-5 h-5" />
              </div>
              <h3 className="font-display font-bold text-base text-slate-900">
                Delete Expense Record?
              </h3>
              <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                Are you sure you want to permanently remove{' '}
                <span className="font-semibold text-slate-900">{deleteTarget.title}</span> (
                <span className="font-mono font-bold text-slate-900">
                  {formatMoney(deleteTarget.amount)}
                </span>
                )? This action cannot be undone.
              </p>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={deleting}
                className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Delete Expense'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
