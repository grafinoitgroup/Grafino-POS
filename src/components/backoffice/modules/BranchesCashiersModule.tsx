import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  GitBranch,
  KeyRound,
  Laptop,
  MapPin,
  Monitor,
  Phone,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import { getTrialDaysRemaining, isShopTrialExpired } from '../../../lib/firebase';
import type { ExpensePaymentMethod, StaffMember } from '../../../types/pos';
import { formatMoney, getDefaultPermissionsForRole } from '../../../utils/posEngine';
import { getTodayIsoDate } from '../../../utils/udharEngine';

const AUTO_CREATE_COUNTER_VALUE = '__AUTO_CREATE_COUNTER__';

export const BranchesCashiersModule: React.FC = () => {
  const {
    activeStore,
    activeCashier,
    boundShop,
    branches,
    staff,
    allStaff,
    expenses,
    attendanceRecords,
    activeStoreQuota,
    createStoreBranch,
    deleteStoreBranch,
    addCounterToBranch,
    removeCounterFromBranch,
    saveStaffMember,
    resetStaffPassword,
    deleteStaffMember,
    resetCashierDeviceLock,
    markStaffCheckIn,
    markStaffCheckOut,
    postStaffSalaryToExpense,
    showToast,
  } = usePOS();

  const roleKey = String(activeCashier?.role || '').trim().toLowerCase();
  const canViewPayroll =
    roleKey === 'owner' || roleKey === 'admin' || roleKey === 'super_admin';

  const [activeTab, setActiveTab] = useState<'structure' | 'payroll'>('structure');

  // Trial Status Banner Info
  const isTrialShop = boundShop?.licenseStatus === 'trial';
  const trialExpired = isShopTrialExpired(boundShop);
  const trialDaysLeft = getTrialDaysRemaining(boundShop);

  // New Branch Form State
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [branchPhone, setBranchPhone] = useState('');
  const [branchTax, setBranchTax] = useState('');
  const [registerCount, setRegisterCount] = useState<number>(1);
  const [creatingBranch, setCreatingBranch] = useState(false);

  // New Cashier Form State (1 Counter = 1 Cashier)
  const [cashierName, setCashierName] = useState('');
  const [cashierEmail, setCashierEmail] = useState('');
  const [cashierPassword, setCashierPassword] = useState('');
  const [cashierPin, setCashierPin] = useState('');
  const [cashierSalary, setCashierSalary] = useState('');
  const [cashierBranchId, setCashierBranchId] = useState<string>(branches[0]?.id ?? '');
  const [cashierRegisterId, setCashierRegisterId] = useState<string>('');
  const [creatingCashier, setCreatingCashier] = useState(false);

  // Payroll / Attendance State
  const todayIso = getTodayIsoDate();
  const [payrollMonth, setPayrollMonth] = useState<string>(todayIso.slice(0, 7));
  const [payableDrafts, setPayableDrafts] = useState<Record<string, string>>({});
  const [salaryMethodByStaff, setSalaryMethodByStaff] = useState<
    Record<string, ExpensePaymentMethod>
  >({});
  const [postingStaffId, setPostingStaffId] = useState<string | null>(null);
  const [markingStaffId, setMarkingStaffId] = useState<string | null>(null);

  // Reset Password / Edit Salary Modal State
  const [resetTarget, setResetTarget] = useState<StaffMember | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetNewPin, setResetNewPin] = useState('');
  const [resetSalary, setResetSalary] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resettingPassword, setResettingPassword] = useState(false);

  const storeCashiers = useMemo(
    () =>
      staff.filter((member) => {
        if ((member.role || '').toLowerCase() !== 'cashier') return false;
        if (!member.branchId) return true;
        if (branches.some((b) => b.id === member.branchId)) return true;
        return !member.storeId || member.storeId === activeStore.id;
      }),
    [staff, branches, activeStore.id]
  );

  // Map registerId -> assigned Cashier (1 Counter = 1 Cashier)
  const cashierByRegisterId = useMemo(() => {
    const map = new Map<string, StaffMember>();
    for (const c of storeCashiers) {
      if (c.registerId) map.set(c.registerId, c);
    }
    return map;
  }, [storeCashiers]);

  // All counters across the store
  const allStoreCounters = useMemo(
    () =>
      branches.flatMap((b) =>
        b.registers.map((r) => ({
          branchId: b.id,
          branchName: b.name,
          registerId: r.id,
          registerName: r.name,
          registerCode: r.code,
          assignedCashier: cashierByRegisterId.get(r.id) ?? null,
        }))
      ),
    [branches, cashierByRegisterId]
  );

  const effectiveCashierBranchId = useMemo(() => {
    if (branches.some((b) => b.id === cashierBranchId)) return cashierBranchId;
    return branches[0]?.id ?? '';
  }, [branches, cashierBranchId]);

  const availableCountersForSelectedBranch = useMemo(() => {
    const targetBranch = branches.find((b) => b.id === effectiveCashierBranchId);
    if (!targetBranch) return [];
    return targetBranch.registers.filter((r) => !cashierByRegisterId.has(r.id));
  }, [branches, effectiveCashierBranchId, cashierByRegisterId]);

  const effectiveCashierRegisterSelection = useMemo(() => {
    if (
      cashierRegisterId === AUTO_CREATE_COUNTER_VALUE &&
      activeStoreQuota.canCreateCounter
    ) {
      return AUTO_CREATE_COUNTER_VALUE;
    }
    if (availableCountersForSelectedBranch.some((r) => r.id === cashierRegisterId)) {
      return cashierRegisterId;
    }
    if (availableCountersForSelectedBranch[0]) {
      return availableCountersForSelectedBranch[0].id;
    }
    if (activeStoreQuota.canCreateCounter) {
      return AUTO_CREATE_COUNTER_VALUE;
    }
    return '';
  }, [
    cashierRegisterId,
    availableCountersForSelectedBranch,
    activeStoreQuota.canCreateCounter,
  ]);

  const activeLockedDevicesCount = useMemo(
    () => storeCashiers.filter((c) => Boolean(c.activeDeviceId)).length,
    [storeCashiers]
  );

  const branchPct = Math.min(
    100,
    Math.round((activeStoreQuota.usedBranches / Math.max(1, activeStoreQuota.maxBranches)) * 100)
  );
  const counterPct =
    activeStoreQuota.maxCounters > 0
      ? Math.min(
          100,
          Math.round((activeStoreQuota.usedCounters / activeStoreQuota.maxCounters) * 100)
        )
      : 100;
  const cashierPct =
    activeStoreQuota.maxCashiers > 0
      ? Math.min(
          100,
          Math.round((activeStoreQuota.usedCashiers / activeStoreQuota.maxCashiers) * 100)
        )
      : 100;

  const effectiveInitialCounters = Math.min(registerCount, activeStoreQuota.remainingCounters);

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStoreQuota.canCreateBranch) {
      showToast(
        'warning',
        `Branch quota reached (${activeStoreQuota.usedBranches}/${activeStoreQuota.maxBranches}). Ask Super Admin to increase your quota.`
      );
      return;
    }

    setCreatingBranch(true);
    try {
      const res = await createStoreBranch({
        name: branchName,
        code: branchCode,
        address: branchAddress,
        phone: branchPhone,
        taxNumber: branchTax,
        registerCount: effectiveInitialCounters,
      });
      if (res.ok) {
        setBranchName('');
        setBranchCode('');
        setBranchAddress('');
        setBranchPhone('');
        setBranchTax('');
        setRegisterCount(1);
      }
    } finally {
      setCreatingBranch(false);
    }
  };

  const handleCreateCashier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStoreQuota.canCreateCashier) {
      showToast(
        'warning',
        `Counter / Cashier quota reached (${activeStoreQuota.usedCashiers}/${activeStoreQuota.maxCashiers}). Ask Super Admin to increase your quota.`
      );
      return;
    }

    const cleanEmail = cashierEmail.trim().toLowerCase();
    if (
      !cashierName.trim() ||
      !cleanEmail ||
      !cashierPassword.trim() ||
      !/^\d{4}$/.test(cashierPin.trim())
    ) {
      showToast('warning', 'Enter cashier full name, email, password, and a 4-digit PIN.');
      return;
    }

    const emailTaken = allStaff.some(
      (u) => u.email && u.email.trim().toLowerCase() === cleanEmail
    );
    if (emailTaken) {
      showToast('error', `An account with email "${cleanEmail}" already exists.`);
      return;
    }

    setCreatingCashier(true);
    try {
      let targetRegisterId = effectiveCashierRegisterSelection;
      if (targetRegisterId === AUTO_CREATE_COUNTER_VALUE) {
        const added = await addCounterToBranch(effectiveCashierBranchId);
        if (!added.ok || !added.register) {
          if (added.error) showToast('error', added.error);
          return;
        }
        targetRegisterId = added.register.id;
      }

      if (!targetRegisterId) {
        showToast(
          'warning',
          'No free counter available on this branch. Free an unassigned counter or choose a branch with an open counter (1 Counter = 1 Cashier).'
        );
        return;
      }

      const parsedSalary = Number.parseFloat(cashierSalary);
      const newCashier: StaffMember = {
        id: `cashier-${Date.now().toString(36)}`,
        storeId: activeStore.id,
        branchId: effectiveCashierBranchId || branches[0]?.id || undefined,
        registerId: targetRegisterId,
        activeDeviceId: null,
        activeDeviceLabel: null,
        name: cashierName.trim(),
        email: cleanEmail,
        password: cashierPassword.trim(),
        role: 'cashier',
        pin: cashierPin.trim(),
        active: true,
        ...(Number.isFinite(parsedSalary) && parsedSalary > 0
          ? { monthlySalary: Math.round(parsedSalary) }
          : {}),
        permissions: getDefaultPermissionsForRole('cashier'),
      };
      const res = await saveStaffMember(newCashier);
      if (res.ok) {
        setCashierName('');
        setCashierEmail('');
        setCashierPassword('');
        setCashierPin('');
        setCashierSalary('');
        setCashierRegisterId('');
      }
    } finally {
      setCreatingCashier(false);
    }
  };

  const handleReassignCashierCounter = async (member: StaffMember, nextRegisterId: string) => {
    const matched = allStoreCounters.find((c) => c.registerId === nextRegisterId);
    if (!matched) return;
    await saveStaffMember({
      ...member,
      branchId: matched.branchId,
      registerId: matched.registerId,
    });
  };

  const payrollStaffList = useMemo(
    () =>
      staff.filter((m) => m.role !== 'super_admin' && m.active !== false),
    [staff]
  );

  const handleToggleTodayAttendance = async (member: StaffMember) => {
    const todayRec = attendanceRecords.find(
      (r) => r.staffId === member.id && r.date === todayIso
    );
    setMarkingStaffId(member.id);
    try {
      if (!todayRec) {
        await markStaffCheckIn(member);
        showToast('success', `Marked ${member.name} Present for today.`);
      } else if (!todayRec.checkOutAt) {
        await markStaffCheckOut(member.id);
        showToast('success', `Checked out ${member.name}.`);
      }
    } finally {
      setMarkingStaffId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Subtle Active Trial Banner */}
      {isTrialShop && !trialExpired && trialDaysLeft !== null && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-semibold">
            <CalendarClock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Free Trial · {trialDaysLeft} day{trialDaysLeft === 1 ? '' : 's'} remaining
            </span>
          </div>
          {boundShop?.trialEndsAt && (
            <span className="text-[11px] text-amber-700 font-mono">
              Ends {new Date(boundShop.trialEndsAt).toLocaleDateString()}
            </span>
          )}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Branches, Counters &amp; Cashiers Management
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage branches, dedicated counters, and cashier logins for{' '}
            <strong className="text-slate-700">{activeStore.name}</strong>. Rule:{' '}
            <strong className="text-slate-800">1 Counter = 1 Cashier</strong> ·{' '}
            <strong className="text-slate-800">1 Device Allowed to Login</strong> per Cashier.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-xs font-semibold text-[#1D4ED8]">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>1 Counter = 1 Cashier · 1 Active Device Lock</span>
        </div>
      </div>

      {/* Module Tabs (Attendance & Payroll visible to Owner/Admin only) */}
      {canViewPayroll && (
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('structure')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              activeTab === 'structure'
                ? 'border-[#2563EB] text-[#1D4ED8]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Branches &amp; Cashiers</span>
          </button>
          <button
            type="button"
            data-testid="tab-attendance-payroll"
            onClick={() => setActiveTab('payroll')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              activeTab === 'payroll'
                ? 'border-[#2563EB] text-[#1D4ED8]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>Attendance &amp; Payroll</span>
          </button>
        </div>
      )}

      {activeTab === 'payroll' && canViewPayroll ? (
        <section className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-4 lg:px-5 py-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#2563EB]" />
                <span>Staff Attendance &amp; Auto Payroll</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Auto-tracks daily check-in on sign-in/PIN unlock and check-out on shift close/logout. Post monthly salaries directly to Expenses with duplicate protection.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label
                htmlFor="payroll-month-input"
                className="text-xs font-semibold text-slate-600"
              >
                Month:
              </label>
              <input
                id="payroll-month-input"
                type="month"
                value={payrollMonth}
                onChange={(e) => {
                  setPayrollMonth(e.target.value);
                  setPayableDrafts({});
                }}
                className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div className="hidden md:block w-full overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] font-bold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">Staff Name</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Today</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap">Days Present</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Monthly Salary</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Calculated Payable</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Payment</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {payrollStaffList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 px-4 text-center text-slate-500">
                      No active staff members found for {activeStore.name}.
                    </td>
                  </tr>
                ) : (
                  payrollStaffList.map((member) => {
                    const monthAttendance = attendanceRecords.filter(
                      (r) =>
                        r.staffId === member.id &&
                        r.monthKey === payrollMonth &&
                        r.status !== 'absent'
                    );
                    const daysPresent = monthAttendance.reduce(
                      (sum, r) => sum + (r.status === 'half_day' ? 0.5 : 1),
                      0
                    );
                    const todayRecord = attendanceRecords.find(
                      (r) => r.staffId === member.id && r.date === todayIso
                    );
                    const baseSalary = Math.max(0, Number(member.monthlySalary) || 0);
                    const defaultPayable =
                      daysPresent > 0 && baseSalary > 0
                        ? Math.round((baseSalary / 30) * daysPresent)
                        : baseSalary;
                    const draftValue =
                      payableDrafts[member.id] !== undefined
                        ? payableDrafts[member.id]
                        : String(defaultPayable || '');
                    const paidExpense = expenses.find(
                      (exp) =>
                        exp.category === 'employee_salary' &&
                        exp.staffId === member.id &&
                        exp.monthKey === payrollMonth
                    );
                    const selectedMethod: ExpensePaymentMethod =
                      salaryMethodByStaff[member.id] ?? 'cash';

                    return (
                      <tr key={member.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{member.name}</div>
                          <div className="text-[11px] text-slate-400 uppercase font-medium">
                            {member.role}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {todayRecord ? (
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-medium text-emerald-700">
                                {todayRecord.checkOutAt
                                  ? `Out · ${todayRecord.hoursWorked ?? 0}h`
                                  : `In ${new Date(todayRecord.checkInAt).toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}`}
                              </span>
                              {!todayRecord.checkOutAt && (
                                <button
                                  type="button"
                                  disabled={markingStaffId === member.id}
                                  onClick={() => void handleToggleTodayAttendance(member)}
                                  className="h-7 px-2 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  Check Out
                                </button>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={markingStaffId === member.id}
                              onClick={() => void handleToggleTodayAttendance(member)}
                              className="h-7 px-2.5 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#1D4ED8] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Mark Present
                            </button>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-bold text-slate-800 tabular-nums whitespace-nowrap">
                          {daysPresent}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                          {baseSalary > 0 ? formatMoney(baseSalary) : 'Not set'}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              step="1"
                              disabled={Boolean(paidExpense)}
                              value={paidExpense ? String(paidExpense.amount) : draftValue}
                              onChange={(e) =>
                                setPayableDrafts((prev) => ({
                                  ...prev,
                                  [member.id]: e.target.value,
                                }))
                              }
                              placeholder="PKR"
                              aria-label={`Payable salary for ${member.name}`}
                              className="w-28 h-8 px-2 rounded-md border border-slate-300 bg-white font-mono text-xs text-slate-900 focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100 disabled:text-slate-500"
                            />
                            {!paidExpense && baseSalary > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPayableDrafts((prev) => ({
                                    ...prev,
                                    [member.id]: String(baseSalary),
                                  }))
                                }
                                className="text-[10px] font-semibold text-[#2563EB] hover:underline cursor-pointer"
                              >
                                Full
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <select
                            disabled={Boolean(paidExpense)}
                            value={paidExpense ? paidExpense.paymentMethod : selectedMethod}
                            onChange={(e) =>
                              setSalaryMethodByStaff((prev) => ({
                                ...prev,
                                [member.id]: e.target.value as ExpensePaymentMethod,
                              }))
                            }
                            aria-label={`Payment method for ${member.name}`}
                            className="h-8 px-2 rounded-md border border-slate-300 bg-white text-[11px] font-medium text-slate-800 focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100"
                          >
                            <option value="cash">Cash</option>
                            <option value="bank_transfer">Bank</option>
                            <option value="easypaisa_jazzcash">EasyPaisa / JazzCash</option>
                          </select>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {paidExpense ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                              <CheckCircle2 className="w-3 h-3" />
                              Paid
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                              Unpaid
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={Boolean(paidExpense) || postingStaffId === member.id}
                            onClick={async () => {
                              const amt = Number.parseFloat(draftValue);
                              if (!Number.isFinite(amt) || amt <= 0) {
                                showToast(
                                  'warning',
                                  `Enter a valid payable salary amount for ${member.name}.`
                                );
                                return;
                              }
                              setPostingStaffId(member.id);
                              try {
                                await postStaffSalaryToExpense(
                                  member.id,
                                  payrollMonth,
                                  amt,
                                  selectedMethod
                                );
                              } finally {
                                setPostingStaffId(null);
                              }
                            }}
                            className="h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-45 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Wallet className="w-3.5 h-3.5" />
                            <span>
                              {paidExpense
                                ? 'Posted'
                                : postingStaffId === member.id
                                ? 'Posting...'
                                : 'Post Salary to Expenses'}
                            </span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Attendance & Payroll Cards (< md) */}
          <div className="md:hidden space-y-2.5 p-3">
            {payrollStaffList.length === 0 ? (
              <div className="py-8 px-4 text-center text-xs text-slate-500">
                No active staff members found for {activeStore.name}.
              </div>
            ) : (
              payrollStaffList.map((member) => {
                const monthAttendance = attendanceRecords.filter(
                  (r) =>
                    r.staffId === member.id &&
                    r.monthKey === payrollMonth &&
                    r.status !== 'absent'
                );
                const daysPresent = monthAttendance.reduce(
                  (sum, r) => sum + (r.status === 'half_day' ? 0.5 : 1),
                  0
                );
                const todayRecord = attendanceRecords.find(
                  (r) => r.staffId === member.id && r.date === todayIso
                );
                const baseSalary = Math.max(0, Number(member.monthlySalary) || 0);
                const defaultPayable =
                  daysPresent > 0 && baseSalary > 0
                    ? Math.round((baseSalary / 30) * daysPresent)
                    : baseSalary;
                const draftValue =
                  payableDrafts[member.id] !== undefined
                    ? payableDrafts[member.id]
                    : String(defaultPayable || '');
                const paidExpense = expenses.find(
                  (exp) =>
                    exp.category === 'employee_salary' &&
                    exp.staffId === member.id &&
                    exp.monthKey === payrollMonth
                );
                const selectedMethod: ExpensePaymentMethod =
                  salaryMethodByStaff[member.id] ?? 'cash';

                return (
                  <div
                    key={member.id}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{member.name}</div>
                        <div className="text-[11px] uppercase font-medium text-slate-400">
                          {member.role} · {daysPresent} day(s) present
                        </div>
                      </div>
                      {paidExpense ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold shrink-0">
                          <CheckCircle2 className="w-3 h-3" />
                          Paid
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold shrink-0">
                          Unpaid
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 border border-slate-100">
                      <div className="text-[11px] text-slate-600">
                        Base:{' '}
                        <strong className="font-mono text-slate-900">
                          {baseSalary > 0 ? formatMoney(baseSalary) : 'Not set'}
                        </strong>
                      </div>
                      {todayRecord ? (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-medium text-emerald-700">
                            {todayRecord.checkOutAt
                              ? `Out · ${todayRecord.hoursWorked ?? 0}h`
                              : `In ${new Date(todayRecord.checkInAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}`}
                          </span>
                          {!todayRecord.checkOutAt && (
                            <button
                              type="button"
                              disabled={markingStaffId === member.id}
                              onClick={() => void handleToggleTodayAttendance(member)}
                              className="h-7 px-2 rounded border border-amber-300 bg-amber-50 text-amber-800 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Check Out
                            </button>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={markingStaffId === member.id}
                          onClick={() => void handleToggleTodayAttendance(member)}
                          className="h-7 px-2.5 rounded border border-blue-200 bg-blue-50 text-[#1D4ED8] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Mark Present
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] uppercase font-semibold text-slate-400 mb-1">
                          Payable
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="1"
                          disabled={Boolean(paidExpense)}
                          value={paidExpense ? String(paidExpense.amount) : draftValue}
                          onChange={(e) =>
                            setPayableDrafts((prev) => ({
                              ...prev,
                              [member.id]: e.target.value,
                            }))
                          }
                          placeholder="PKR"
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase font-semibold text-slate-400 mb-1">
                          Method
                        </label>
                        <select
                          disabled={Boolean(paidExpense)}
                          value={paidExpense ? paidExpense.paymentMethod : selectedMethod}
                          onChange={(e) =>
                            setSalaryMethodByStaff((prev) => ({
                              ...prev,
                              [member.id]: e.target.value as ExpensePaymentMethod,
                            }))
                          }
                          className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 disabled:bg-slate-100"
                        >
                          <option value="cash">Cash</option>
                          <option value="bank_transfer">Bank</option>
                          <option value="easypaisa_jazzcash">EasyPaisa / JazzCash</option>
                        </select>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(paidExpense) || postingStaffId === member.id}
                      onClick={async () => {
                        const amt = Number.parseFloat(draftValue);
                        if (!Number.isFinite(amt) || amt <= 0) {
                          showToast(
                            'warning',
                            `Enter a valid payable salary amount for ${member.name}.`
                          );
                          return;
                        }
                        setPostingStaffId(member.id);
                        try {
                          await postStaffSalaryToExpense(
                            member.id,
                            payrollMonth,
                            amt,
                            selectedMethod
                          );
                        } finally {
                          setPostingStaffId(null);
                        }
                      }}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-45 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      <span>
                        {paidExpense
                          ? 'Salary Posted'
                          : postingStaffId === member.id
                            ? 'Posting...'
                            : 'Post Salary to Expenses'}
                      </span>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>
      ) : (
        <>
      {/* Super Admin Quota Overview Strip (3 Cards) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
        {/* Branch Quota Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <GitBranch className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>Branch Quota</span>
              </div>
              <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
                <span className="text-2xl font-display font-bold text-slate-900">
                  {activeStoreQuota.usedBranches} / {activeStoreQuota.maxBranches}
                </span>
                <span className="text-xs text-slate-500">branches</span>
              </div>
            </div>
            <span
              className={`text-[11px] font-bold tabular-nums px-2 py-0.5 rounded border ${
                activeStoreQuota.canCreateBranch
                  ? 'bg-blue-50 border-blue-200 text-[#1D4ED8]'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {activeStoreQuota.canCreateBranch
                ? `${activeStoreQuota.remainingBranches} Left`
                : 'Limit Reached'}
            </span>
          </div>
          <div className="mt-3 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                !activeStoreQuota.canCreateBranch
                  ? 'bg-red-500'
                  : branchPct >= 80
                    ? 'bg-amber-500'
                    : 'bg-[#2563EB]'
              }`}
              style={{ width: `${branchPct}%` }}
            />
          </div>
          {!activeStoreQuota.canCreateBranch && (
            <div className="mt-2 flex items-center gap-1 text-[11px] font-medium text-red-700">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Ask Super Admin to increase branch quota.</span>
            </div>
          )}
        </div>

        {/* Counter Quota Card (1 Counter = 1 Cashier) */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <Monitor className="w-3.5 h-3.5 text-indigo-600" />
                <span>Counter Quota (1:1)</span>
              </div>
              <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
                <span className="text-2xl font-display font-bold text-slate-900">
                  {activeStoreQuota.usedCounters} / {activeStoreQuota.maxCounters}
                </span>
                <span className="text-xs text-slate-500">counters</span>
              </div>
            </div>
            <span
              className={`text-[11px] font-bold tabular-nums px-2 py-0.5 rounded border ${
                activeStoreQuota.canCreateCounter
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {activeStoreQuota.canCreateCounter
                ? `${activeStoreQuota.remainingCounters} Left`
                : 'Limit Reached'}
            </span>
          </div>
          <div className="mt-3 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                !activeStoreQuota.canCreateCounter
                  ? 'bg-red-500'
                  : counterPct >= 80
                    ? 'bg-amber-500'
                    : 'bg-indigo-600'
              }`}
              style={{ width: `${counterPct}%` }}
            />
          </div>
          <div className="mt-2 text-[11px] text-slate-500">
            1 Counter = 1 Cashier across all branches
          </div>
        </div>

        {/* Cashier Quota & 1-Device Lock Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <Users className="w-3.5 h-3.5 text-emerald-600" />
                <span>Cashiers & Device Locks</span>
              </div>
              <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
                <span className="text-2xl font-display font-bold text-slate-900">
                  {activeStoreQuota.usedCashiers} / {activeStoreQuota.maxCashiers}
                </span>
                <span className="text-xs text-slate-500">cashiers</span>
              </div>
            </div>
            <span
              className={`text-[11px] font-bold tabular-nums px-2 py-0.5 rounded border ${
                activeStoreQuota.canCreateCashier
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {activeStoreQuota.canCreateCashier
                ? `${activeStoreQuota.remainingCashiers} Left`
                : 'Limit Reached'}
            </span>
          </div>
          <div className="mt-3 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                !activeStoreQuota.canCreateCashier
                  ? 'bg-red-500'
                  : cashierPct >= 80
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              }`}
              style={{ width: `${cashierPct}%` }}
            />
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-600">
            <Laptop className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
            <span>
              <strong className="tabular-nums">{activeLockedDevicesCount}</strong> active device
              {activeLockedDevicesCount === 1 ? '' : 's'} locked (max 1 device per cashier)
            </span>
          </div>
        </div>
      </section>

      {/* Section 1: Branches & Dedicated Counters */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Create Branch Form */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Building2 className="w-4 h-4 text-[#2563EB]" />
              <span>Create New Branch</span>
            </div>
            <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
              {activeStoreQuota.usedBranches}/{activeStoreQuota.maxBranches} used
            </span>
          </div>

          <form onSubmit={handleCreateBranch} className="p-4 space-y-3 text-xs">
            {!activeStoreQuota.canCreateBranch && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Branch Quota Limit Reached</div>
                  <div className="mt-0.5 text-amber-800">
                    You have used all {activeStoreQuota.maxBranches} allowed branch slots. Ask the
                    Super Admin to expand your branch limit.
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Branch Name *</label>
                <input
                  type="text"
                  required
                  disabled={!activeStoreQuota.canCreateBranch}
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  placeholder="e.g. Airport Plaza Branch"
                  aria-label="New Branch Name"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100 disabled:text-slate-400"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Code</label>
                <input
                  type="text"
                  disabled={!activeStoreQuota.canCreateBranch}
                  value={branchCode}
                  onChange={(e) => setBranchCode(e.target.value)}
                  placeholder="BR-02"
                  aria-label="New Branch Code"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 font-mono placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Street Address *</label>
              <input
                type="text"
                required
                disabled={!activeStoreQuota.canCreateBranch}
                value={branchAddress}
                onChange={(e) => setBranchAddress(e.target.value)}
                placeholder="e.g. 500 Terminal Way, Suite 12"
                aria-label="New Branch Address"
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100 disabled:text-slate-400"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Phone</label>
                <input
                  type="text"
                  disabled={!activeStoreQuota.canCreateBranch}
                  value={branchPhone}
                  onChange={(e) => setBranchPhone(e.target.value)}
                  placeholder="(555) 300-1200"
                  aria-label="New Branch Phone"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Tax / VAT ID</label>
                <input
                  type="text"
                  disabled={!activeStoreQuota.canCreateBranch}
                  value={branchTax}
                  onChange={(e) => setBranchTax(e.target.value)}
                  placeholder="TAX-BR02"
                  aria-label="New Branch Tax Number"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 font-mono placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Counters ({activeStoreQuota.remainingCounters} max)
                </label>
                <input
                  type="number"
                  min={0}
                  max={activeStoreQuota.remainingCounters}
                  disabled={!activeStoreQuota.canCreateBranch || activeStoreQuota.remainingCounters === 0}
                  value={effectiveInitialCounters}
                  onChange={(e) =>
                    setRegisterCount(
                      Math.min(
                        activeStoreQuota.remainingCounters,
                        Math.max(0, Number.parseInt(e.target.value, 10) || 0)
                      )
                    )
                  }
                  aria-label="New Branch Register Count"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 font-semibold tabular-nums focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100"
                />
              </div>
            </div>

            {activeStoreQuota.canCreateBranch && activeStoreQuota.remainingCounters === 0 && (
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                All {activeStoreQuota.maxCounters} counter slots are currently allocated. This
                branch will start with <strong>0 counters</strong> until you free an unused counter
                or Super Admin raises your Counter/Cashier quota.
              </div>
            )}

            <button
              type="submit"
              disabled={!activeStoreQuota.canCreateBranch || creatingBranch}
              className={`w-full h-10 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                !activeStoreQuota.canCreateBranch
                  ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                  : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white cursor-pointer'
              }`}
            >
              <Plus className="w-4 h-4" />
              <span>
                {!activeStoreQuota.canCreateBranch
                  ? 'Branch Quota Reached'
                  : creatingBranch
                    ? 'Creating Branch...'
                    : 'Create Store Branch'}
              </span>
            </button>
          </form>
        </div>

        {/* Store Branches & 1:1 Counters List */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <MapPin className="w-4 h-4 text-[#2563EB]" />
              <span>Active Store Branches ({branches.length})</span>
            </div>
            <span className="text-[11px] text-slate-500">
              Each counter pairs 1-to-1 with 1 cashier
            </span>
          </div>

          <div className="divide-y divide-slate-200">
            {branches.map((branch) => {
              const assignedCashiers = storeCashiers.filter(
                (c) => c.branchId === branch.id || (!c.branchId && branch.id === branches[0]?.id)
              );
              return (
                <div key={branch.id} className="p-4 hover:bg-slate-50/70 transition-colors">
                  <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-2.5 sm:gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-slate-900">{branch.name}</h3>
                        {branch.code && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-semibold text-slate-700">
                            {branch.code}
                          </span>
                        )}
                        <span className="text-[11px] font-medium text-[#2563EB]">
                          · {branch.registers.length}{' '}
                          {branch.registers.length === 1 ? 'Counter' : 'Counters'} ·{' '}
                          {assignedCashiers.length}{' '}
                          {assignedCashiers.length === 1 ? 'Cashier' : 'Cashiers'}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          {branch.address}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          {branch.phone}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          Tax: {branch.taxNumber}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={!activeStoreQuota.canCreateCounter}
                        onClick={() => void addCounterToBranch(branch.id)}
                        title={
                          activeStoreQuota.canCreateCounter
                            ? 'Add 1 counter to this branch'
                            : `Counter limit reached (${activeStoreQuota.usedCounters}/${activeStoreQuota.maxCounters})`
                        }
                        className={`h-8 px-2.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 ${
                          activeStoreQuota.canCreateCounter
                            ? 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer'
                            : 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                        }`}
                      >
                        <Monitor className="w-3 h-3 text-[#2563EB]" />
                        <span>
                          {activeStoreQuota.canCreateCounter ? '+ Counter' : 'Counter Limit'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={branches.length <= 1}
                        onClick={() => void deleteStoreBranch(branch.id)}
                        title={
                          branches.length <= 1
                            ? 'At least 1 branch is required'
                            : `Remove ${branch.name}`
                        }
                        aria-label={`Delete branch ${branch.name}`}
                        className="h-8 w-8 rounded-md border border-slate-200 hover:bg-red-50 hover:border-red-200 text-red-600 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Dedicated Counters (1 Counter = 1 Cashier) */}
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {branch.registers.length === 0 ? (
                      <span className="text-[11px] text-slate-400 italic">
                        No counters assigned to this branch yet.
                      </span>
                    ) : (
                      branch.registers.map((reg) => {
                        const assigned = cashierByRegisterId.get(reg.id);
                        return (
                          <div
                            key={reg.id}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] ${
                              assigned
                                ? 'bg-blue-50/70 border-blue-200 text-slate-800'
                                : 'bg-slate-50 border-slate-200 text-slate-700'
                            }`}
                          >
                            <span className="font-mono font-semibold text-slate-900">
                              {reg.name}
                            </span>
                            <span className="text-slate-400">·</span>
                            {assigned ? (
                              <span className="font-semibold text-[#1D4ED8]">{assigned.name}</span>
                            ) : (
                              <>
                                <span className="text-slate-500">Open Slot</span>
                                <button
                                  type="button"
                                  onClick={() => void removeCounterFromBranch(branch.id, reg.id)}
                                  title="Remove unassigned counter to free quota slot"
                                  aria-label={`Remove unassigned counter ${reg.name}`}
                                  className="ml-0.5 text-slate-400 hover:text-red-600 cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 2: Store Cashiers Management (1 Counter = 1 Cashier & 1 Device Login Lock) */}
      <section className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-3.5 lg:px-5 py-3.5 lg:py-4 border-b border-slate-200 bg-slate-50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#2563EB]" />
                <span>
                  Store Cashiers ({storeCashiers.length} / {activeStoreQuota.maxCashiers})
                </span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Assign each cashier to <strong>1 dedicated counter</strong>. Each cashier can only
                be logged in on <strong>1 device at a time</strong> — use{' '}
                <strong>Reset Device</strong> if a cashier changes hardware.
              </p>
            </div>
          </div>

          {!activeStoreQuota.canCreateCashier && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                <strong>
                  Counter / Cashier Quota Limit Reached ({activeStoreQuota.usedCashiers}/
                  {activeStoreQuota.maxCashiers}).
                </strong>{' '}
                Remove an inactive cashier or contact Super Admin to increase your quota.
              </span>
            </div>
          )}

          <form
            onSubmit={handleCreateCashier}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 text-xs"
          >
            <input
              type="text"
              required
              disabled={!activeStoreQuota.canCreateCashier}
              value={cashierName}
              onChange={(e) => setCashierName(e.target.value)}
              placeholder="Cashier Full Name *"
              aria-label="New Cashier Full Name"
              className="lg:col-span-2 h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100"
            />
            <input
              type="email"
              required
              disabled={!activeStoreQuota.canCreateCashier}
              value={cashierEmail}
              onChange={(e) => setCashierEmail(e.target.value)}
              placeholder="Cashier Email *"
              aria-label="New Cashier Email"
              className="lg:col-span-2 h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100"
            />
            <input
              type="password"
              required
              disabled={!activeStoreQuota.canCreateCashier}
              value={cashierPassword}
              onChange={(e) => setCashierPassword(e.target.value)}
              placeholder="Password *"
              aria-label="New Cashier Password"
              className="lg:col-span-2 h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100"
            />
            <select
              disabled={!activeStoreQuota.canCreateCashier}
              value={effectiveCashierBranchId}
              onChange={(e) => {
                setCashierBranchId(e.target.value);
                setCashierRegisterId('');
              }}
              aria-label="Assign Cashier Branch"
              className="lg:col-span-2 h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 font-medium focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              disabled={!activeStoreQuota.canCreateCashier}
              value={effectiveCashierRegisterSelection}
              onChange={(e) => setCashierRegisterId(e.target.value)}
              aria-label="Assign Cashier Counter"
              className="lg:col-span-2 h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 font-medium focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100"
            >
              {availableCountersForSelectedBranch.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.code})
                </option>
              ))}
              {activeStoreQuota.canCreateCounter && (
                <option value={AUTO_CREATE_COUNTER_VALUE}>
                  + Auto-Create New Counter (1:1)
                </option>
              )}
              {availableCountersForSelectedBranch.length === 0 &&
                !activeStoreQuota.canCreateCounter && (
                  <option value="">No Free Counter on Branch</option>
                )}
            </select>
            <input
              type="text"
              required
              maxLength={4}
              pattern="\d{4}"
              disabled={!activeStoreQuota.canCreateCashier}
              value={cashierPin}
              onChange={(e) => setCashierPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="PIN"
              aria-label="New Cashier 4-Digit PIN"
              className="lg:col-span-1 h-9 px-2 rounded-lg border border-slate-300 bg-white text-slate-900 font-mono text-center focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100"
            />
            <input
              type="number"
              min={0}
              step="1"
              disabled={!activeStoreQuota.canCreateCashier}
              value={cashierSalary}
              onChange={(e) => setCashierSalary(e.target.value)}
              placeholder="Monthly Salary (PKR)"
              aria-label="Monthly Salary (PKR)"
              className="sm:col-span-1 lg:col-span-2 h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-900 font-mono focus:outline-none focus:border-[#2563EB] disabled:bg-slate-100"
            />
            <button
              type="submit"
              disabled={
                !activeStoreQuota.canCreateCashier ||
                creatingCashier ||
                !effectiveCashierRegisterSelection
              }
              className={`lg:col-span-1 h-9 px-2.5 rounded-lg font-semibold flex items-center justify-center gap-1 transition-colors ${
                !activeStoreQuota.canCreateCashier || !effectiveCashierRegisterSelection
                  ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                  : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white cursor-pointer'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {!activeStoreQuota.canCreateCashier
                  ? 'Full'
                  : creatingCashier
                    ? '...'
                    : 'Add'}
              </span>
            </button>
          </form>
        </div>

        <div className="hidden md:block w-full overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] font-bold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 whitespace-nowrap">Cashier</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Login Credentials</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Dedicated Counter (1:1)</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Device Login Lock (1 Max)</th>
                <th className="py-2.5 px-3 whitespace-nowrap">PIN</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {storeCashiers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-slate-500">
                    No cashier accounts created yet for {activeStore.name}. Add your first cashier
                    above.
                  </td>
                </tr>
              ) : (
                storeCashiers.map((cashier) => {
                  const selectableCounters = allStoreCounters.filter(
                    (c) => !c.assignedCashier || c.assignedCashier.id === cashier.id
                  );

                  return (
                    <tr key={cashier.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">{cashier.name}</td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-[#2563EB]">{cashier.email ?? '—'}</div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                          <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">
                            ••••••••
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(cashier);
                              setResetNewPassword('');
                              setResetNewPin('');
                              setResetSalary(
                                cashier.monthlySalary ? String(cashier.monthlySalary) : ''
                              );
                              setResetError(null);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold text-[11px] cursor-pointer"
                          >
                            <KeyRound className="w-3 h-3 text-[#2563EB]" />
                            <span>Edit / Reset</span>
                          </button>
                        </div>
                        {cashier.monthlySalary ? (
                          <div className="mt-1 text-[11px] font-mono text-slate-500">
                            Salary: {formatMoney(cashier.monthlySalary)}/mo
                          </div>
                        ) : null}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <select
                          value={cashier.registerId ?? ''}
                          onChange={(e) =>
                            void handleReassignCashierCounter(cashier, e.target.value)
                          }
                          aria-label={`Counter for ${cashier.name}`}
                          className="h-8 px-2.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:border-[#2563EB]"
                        >
                          {!cashier.registerId && (
                            <option value="">Unassigned Counter</option>
                          )}
                          {selectableCounters.map((c) => (
                            <option key={c.registerId} value={c.registerId}>
                              {c.branchName} · {c.registerName} ({c.registerCode})
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {cashier.activeDeviceId ? (
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold text-[11px]">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                              1/1 Active · {cashier.activeDeviceLabel || cashier.activeDeviceId}
                            </span>
                            <button
                              type="button"
                              onClick={() => void resetCashierDeviceLock(cashier.id)}
                              className="h-7 px-2 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reset Device</span>
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-slate-500 font-medium text-[11px]">
                            <Laptop className="w-3.5 h-3.5 text-slate-400" />
                            0/1 Device · Ready to Login
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 font-mono font-semibold text-slate-500 whitespace-nowrap">
                        ••••
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void deleteStaffMember(cashier.id)}
                          aria-label={`Remove cashier ${cashier.name}`}
                          className="p-1.5 rounded hover:bg-red-50 text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cashiers Cards (< md) */}
        <div className="md:hidden space-y-2.5 p-3">
          {storeCashiers.length === 0 ? (
            <div className="py-8 px-4 text-center text-xs text-slate-500">
              No cashier accounts created yet for {activeStore.name}. Add your first cashier above.
            </div>
          ) : (
            storeCashiers.map((cashier) => {
              const selectableCounters = allStoreCounters.filter(
                (c) => !c.assignedCashier || c.assignedCashier.id === cashier.id
              );
              const assignedCounter = allStoreCounters.find(
                (c) => c.registerId === cashier.registerId
              );

              return (
                <div
                  key={cashier.id}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 truncate">
                        {cashier.name}
                      </div>
                      <div className="font-mono text-[11px] text-[#2563EB] truncate mt-0.5">
                        {cashier.email ?? '—'}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-bold text-slate-600 shrink-0">
                      PIN ••••
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {assignedCounter ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-bold text-[#1D4ED8]">
                        <Monitor className="w-3 h-3" />
                        {assignedCounter.branchName} · {assignedCounter.registerName}
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800">
                        Unassigned Counter
                      </span>
                    )}
                    {cashier.monthlySalary ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-50 border border-slate-200 font-mono text-[10px] font-semibold text-slate-700">
                        {formatMoney(cashier.monthlySalary)}/mo
                      </span>
                    ) : null}
                  </div>

                  <div>
                    <label className="block text-[10px] uppercase font-semibold text-slate-400 mb-1">
                      Assigned Branch &amp; Counter
                    </label>
                    <select
                      value={cashier.registerId ?? ''}
                      onChange={(e) =>
                        void handleReassignCashierCounter(cashier, e.target.value)
                      }
                      aria-label={`Counter for ${cashier.name}`}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:border-[#2563EB]"
                    >
                      {!cashier.registerId && (
                        <option value="">Unassigned Counter</option>
                      )}
                      {selectableCounters.map((c) => (
                        <option key={c.registerId} value={c.registerId}>
                          {c.branchName} · {c.registerName} ({c.registerCode})
                        </option>
                      ))}
                    </select>
                  </div>

                  {cashier.activeDeviceId ? (
                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-emerald-800 font-semibold text-[11px] min-w-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                        <span className="truncate">
                          1/1 Active · {cashier.activeDeviceLabel || cashier.activeDeviceId}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void resetCashierDeviceLock(cashier.id)}
                        className="h-7 px-2.5 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset Device</span>
                      </button>
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-1.5 text-slate-500 font-medium text-[11px]">
                      <Laptop className="w-3.5 h-3.5 text-slate-400" />
                      <span>0/1 Device · Ready to Login</span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setResetTarget(cashier);
                        setResetNewPassword('');
                        setResetNewPin('');
                        setResetSalary(
                          cashier.monthlySalary ? String(cashier.monthlySalary) : ''
                        );
                        setResetError(null);
                      }}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white active:bg-slate-100 text-slate-800 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#2563EB]" />
                      <span>Edit / Reset</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteStaffMember(cashier.id)}
                      className="min-h-[40px] px-3 rounded-lg border border-red-200 bg-red-50 active:bg-red-100 text-red-700 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
        </>
      )}

      {resetTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Reset Cashier Password"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-sm text-slate-900">
                  Reset Password — {resetTarget.name}
                </h3>
                <p className="text-xs text-slate-500 font-mono mt-0.5">{resetTarget.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setResetError(null);
                setResettingPassword(true);
                try {
                  const parsedSal = Number.parseFloat(resetSalary);
                  if (resetNewPassword.trim()) {
                    const res = await resetStaffPassword(
                      resetTarget.id,
                      resetNewPassword,
                      resetNewPin || undefined
                    );
                    if (!res.ok) {
                      setResetError(res.error ?? 'Failed to reset password.');
                      return;
                    }
                  }
                  const nextSalary =
                    Number.isFinite(parsedSal) && parsedSal > 0
                      ? Math.round(parsedSal)
                      : undefined;
                  if (nextSalary !== resetTarget.monthlySalary) {
                    await saveStaffMember({
                      ...resetTarget,
                      monthlySalary: nextSalary,
                    });
                  }
                  setResetTarget(null);
                } finally {
                  setResettingPassword(false);
                }
              }}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  New Password (min 6 chars, optional if only updating salary)
                </label>
                <input
                  type="password"
                  minLength={6}
                  value={resetNewPassword}
                  onChange={(e) => setResetNewPassword(e.target.value)}
                  placeholder="Leave blank to keep current password"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  New 4-Digit PIN (optional)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={resetNewPin}
                  onChange={(e) => setResetNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="Leave blank to keep current PIN"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900 focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Monthly Salary (PKR)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={resetSalary}
                  onChange={(e) => setResetSalary(e.target.value)}
                  placeholder="e.g. 25000"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900 focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              {resetError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {resetError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resettingPassword}
                  className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {resettingPassword ? 'Saving...' : 'Save New Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
