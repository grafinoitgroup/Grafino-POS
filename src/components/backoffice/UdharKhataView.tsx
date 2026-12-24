import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  DollarSign,
  FileText,
  MessageCircle,
  Phone,
  Plus,
  Printer,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { Entity, PaymentMethod } from '../../types/pos';
import { canAccessBackOffice, formatMoney, roundMoney } from '../../utils/posEngine';
import { buildWhatsAppShareUrl } from '../../utils/receiptPrinter';
import {
  addDaysIsoDate,
  buildCustomerUdharSummary,
  getTodayIsoDate,
} from '../../utils/udharEngine';
import { BackOfficeHeader } from './BackOfficeHeader';

const UDHAR_REPAYMENT_METHODS: Array<{ id: PaymentMethod; label: string }> = [
  { id: 'cash', label: 'Cash' },
  { id: 'card', label: 'Credit / Debit Card' },
  { id: 'bank_transfer', label: 'Bank Transfer' },
  { id: 'jazzcash_easypaisa', label: 'JazzCash / EasyPaisa' },
];

export const UdharKhataView: React.FC = () => {
  const {
    customers,
    documents,
    saveEntity,
    receiveCreditPayment,
    activeBranch,
    activeCashier,
    settings,
    priceTier,
    drawerOpen,
    setActiveView,
    setActiveManagementModule,
  } = usePOS();

  const allowBackOffice = canAccessBackOffice(activeCashier);
  const todayIso = getTodayIsoDate();

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'due' | 'overdue'>('all');
  const [rightTab, setRightTab] = useState<'bills' | 'ledger'>('bills');
  const [showNewCustomerForm, setShowNewCustomerForm] = useState(false);
  const [mobileCustomerDrawerOpen, setMobileCustomerDrawerOpen] = useState(false);

  useEffect(() => {
    if (drawerOpen) setMobileCustomerDrawerOpen(false);
  }, [drawerOpen]);

  // New customer quick-add state
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newLimit, setNewLimit] = useState('1000');
  const [savingCustomer, setSavingCustomer] = useState(false);

  // Receive Udhar installment form state
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [targetDocId, setTargetDocId] = useState<string>('auto');
  const [payAmount, setPayAmount] = useState<string>('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [nextPromiseDate, setNextPromiseDate] = useState<string>(() => addDaysIsoDate(7));
  const [payNote, setPayNote] = useState<string>('');
  const [payReference, setPayReference] = useState<string>('');
  const [submittingPay, setSubmittingPay] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [printMode, setPrintMode] = useState(false);

  // Precompute Udhar summary for every customer
  const customerRows = useMemo(() => {
    return customers
      .filter((c) => c.isCustomer)
      .map((customer) => ({
        customer,
        summary: buildCustomerUdharSummary(customer, documents, todayIso),
      }))
      .sort((a, b) => {
        if (b.summary.remainingUdharDue !== a.summary.remainingUdharDue) {
          return b.summary.remainingUdharDue - a.summary.remainingUdharDue;
        }
        return a.customer.name.localeCompare(b.customer.name);
      });
  }, [customers, documents, todayIso]);

  const filteredCustomerRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customerRows.filter(({ customer, summary }) => {
      if (filterMode === 'due' && summary.remainingUdharDue <= 0.005) return false;
      if (filterMode === 'overdue' && summary.overdueAmount <= 0.005) return false;
      if (!q) return true;
      return (
        customer.name.toLowerCase().includes(q) ||
        customer.phone.toLowerCase().includes(q) ||
        customer.code.toLowerCase().includes(q)
      );
    });
  }, [customerRows, search, filterMode]);

  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    () => customerRows[0]?.customer.id ?? null
  );

  const selectedEntry = useMemo(() => {
    if (!selectedCustomerId) return customerRows[0] ?? null;
    return (
      customerRows.find((r) => r.customer.id === selectedCustomerId) ?? customerRows[0] ?? null
    );
  }, [customerRows, selectedCustomerId]);

  const portfolioTotals = useMemo(() => {
    let totalDue = 0;
    let totalOverdue = 0;
    let totalCollected = 0;
    let customersOwing = 0;
    for (const r of customerRows) {
      totalCollected = roundMoney(totalCollected + r.summary.totalCollected);
      if (r.summary.remainingUdharDue > 0.005) {
        customersOwing += 1;
        totalDue = roundMoney(totalDue + r.summary.remainingUdharDue);
      }
      if (r.summary.overdueAmount > 0.005) {
        totalOverdue = roundMoney(totalOverdue + r.summary.overdueAmount);
      }
    }
    return { totalDue, totalOverdue, totalCollected, customersOwing };
  }, [customerRows]);

  const openReceivePaymentForm = (docId: string = 'auto', defaultAmt?: number) => {
    if (!selectedEntry) return;
    setTargetDocId(docId);
    const amt =
      defaultAmt !== undefined ? defaultAmt : selectedEntry.summary.remainingUdharDue;
    setPayAmount(amt > 0 ? amt.toFixed(2) : '');
    setPayMethod('cash');
    setNextPromiseDate(addDaysIsoDate(7));
    setPayReference('');
    setPayNote('');
    setFormError(null);
    setShowPaymentForm(true);
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    const phone = newPhone.trim();
    if (!name || !phone) {
      setFormError('Customer name and phone number are required.');
      return;
    }
    setSavingCustomer(true);
    setFormError(null);
    try {
      const created: Entity = {
        id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name,
        code: `UDH-${String(customers.length + 101).padStart(4, '0')}`,
        phone,
        email: '',
        address: newAddress.trim() || undefined,
        isCustomer: true,
        isSupplier: false,
        defaultTier: priceTier,
        creditLimit: Math.max(0, Number.parseFloat(newLimit) || 1000),
        creditBalance: 0,
        loyaltyPoints: 0,
        creditHistory: [],
      };
      await saveEntity(created);
      setSelectedCustomerId(created.id);
      setNewName('');
      setNewPhone('');
      setNewAddress('');
      setNewLimit('1000');
      setShowNewCustomerForm(false);
    } finally {
      setSavingCustomer(false);
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    const amt = roundMoney(Number.parseFloat(payAmount));
    if (Number.isNaN(amt) || amt <= 0) {
      setFormError(`Enter a valid payment amount greater than ${formatMoney(0)}.`);
      return;
    }
    if (amt > selectedEntry.summary.remainingUdharDue + 0.01) {
      setFormError(
        `Amount exceeds remaining Udhar due (${formatMoney(
          selectedEntry.summary.remainingUdharDue
        )}).`
      );
      return;
    }

    const willHaveRemaining =
      roundMoney(selectedEntry.summary.remainingUdharDue - amt) > 0.005;

    setSubmittingPay(true);
    setFormError(null);
    try {
      await receiveCreditPayment(
        selectedEntry.customer.id,
        amt,
        payMethod,
        payNote.trim() || undefined,
        {
          targetDocumentId: targetDocId === 'auto' ? null : targetDocId,
          nextPromiseDate: willHaveRemaining ? nextPromiseDate : null,
          reference: payReference.trim() || undefined,
        }
      );
      setShowPaymentForm(false);
      setPayAmount('');
      setPayNote('');
      setPayReference('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to record payment.');
    } finally {
      setSubmittingPay(false);
    }
  };

  const handlePrintStatement = () => {
    setPrintMode(true);
    window.setTimeout(() => {
      window.print();
      setPrintMode(false);
    }, 120);
  };

  const selectedCustomer = selectedEntry?.customer ?? null;
  const selectedSummary = selectedEntry?.summary ?? null;

  const limitUsagePct =
    selectedCustomer && selectedCustomer.creditLimit > 0 && selectedSummary
      ? Math.min(
          100,
          Math.round((selectedSummary.remainingUdharDue / selectedCustomer.creditLimit) * 100)
        )
      : 0;

  return (
    <div
      data-testid="udhar-khata-screen"
      className="h-[100dvh] lg:h-screen w-full bg-[#F4F6F9] text-slate-900 flex flex-col overflow-hidden"
    >
      <div className="no-print">
        <BackOfficeHeader
          title="Customer Udhar / Credit Khata"
          subtitle="Track unpaid customer bills, collect partial installments, and update promised payment dates."
        />
        {/* Mobile / Tablet Quick-Switch Pill Bar (< lg) */}
        <div
          className="lg:hidden px-3 py-2 bg-white border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
          aria-label="Quick module switch"
        >
          {allowBackOffice && (
            <button
              type="button"
              data-touch-exempt="true"
              onClick={() => {
                setActiveManagementModule('dashboard');
                setActiveView('management');
              }}
              className="h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border bg-slate-50 text-slate-700 border-slate-200 active:bg-slate-100 cursor-pointer"
            >
              Dashboard
            </button>
          )}
          {allowBackOffice && (
            <button
              type="button"
              data-touch-exempt="true"
              onClick={() => {
                setActiveManagementModule('products');
                setActiveView('management');
              }}
              className="h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border bg-slate-50 text-slate-700 border-slate-200 active:bg-slate-100 cursor-pointer"
            >
              Products
            </button>
          )}
          <button
            type="button"
            data-touch-exempt="true"
            className="h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border bg-[#2563EB] text-white border-[#2563EB] shadow-2xs cursor-pointer"
          >
            Udhar / Khata
          </button>
          {allowBackOffice && (
            <button
              type="button"
              data-touch-exempt="true"
              onClick={() => {
                setActiveManagementModule('expenses');
                setActiveView('management');
              }}
              className="h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border bg-slate-50 text-slate-700 border-slate-200 active:bg-slate-100 cursor-pointer"
            >
              Expenses
            </button>
          )}
          {allowBackOffice && (
            <button
              type="button"
              data-touch-exempt="true"
              onClick={() => {
                setActiveManagementModule('reports');
                setActiveView('management');
              }}
              className="h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border bg-slate-50 text-slate-700 border-slate-200 active:bg-slate-100 cursor-pointer"
            >
              Reports
            </button>
          )}
        </div>
      </div>

      {/* Portfolio Summary Strip */}
      <div className="no-print px-3 py-2.5 lg:px-5 lg:py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 lg:gap-4 shrink-0">
        <div className="flex flex-wrap items-center gap-2 lg:gap-3 text-xs">
          <button
            type="button"
            onClick={() => setMobileCustomerDrawerOpen(true)}
            className="lg:hidden min-h-[40px] px-3 py-1.5 rounded-lg bg-[#EFF6FF] border border-[#2563EB]/30 text-[#1D4ED8] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Select Customer ({filteredCustomerRows.length})</span>
          </button>
          <div className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Customers Owing: </span>
            <strong className="font-mono text-slate-900">{portfolioTotals.customersOwing}</strong>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200">
            <span className="text-amber-800">Total Udhar Due: </span>
            <strong className="font-mono text-amber-900">
              {formatMoney(portfolioTotals.totalDue)}
            </strong>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200">
            <span className="text-emerald-800">Total Collected: </span>
            <strong className="font-mono text-emerald-900">
              {formatMoney(portfolioTotals.totalCollected)}
            </strong>
          </div>
          {portfolioTotals.totalOverdue > 0 && (
            <div className="px-3 py-1.5 rounded-lg bg-red-50 border border-red-200 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
              <span className="text-red-700 font-medium">Overdue: </span>
              <strong className="font-mono text-red-800">
                {formatMoney(portfolioTotals.totalOverdue)}
              </strong>
            </div>
          )}
        </div>
      </div>

      {/* Full-Screen Master-Detail Split Workspace */}
      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden relative">
        {/* Mobile Backdrop for Customer Drawer (< lg) */}
        {mobileCustomerDrawerOpen && (
          <div
            className="no-print fixed inset-0 z-40 bg-slate-900/45 backdrop-blur-[1px] lg:hidden"
            onClick={() => setMobileCustomerDrawerOpen(false)}
          />
        )}

        {/* Left Pane: Searchable Customer List + Quick-Add (Slide-over drawer < lg, fixed column lg+) */}
        <aside
          className={`no-print ${
            mobileCustomerDrawerOpen
              ? 'fixed inset-y-0 left-0 z-[45] w-80 max-w-[88vw] flex shadow-2xl'
              : 'hidden'
          } lg:static lg:z-auto lg:w-auto lg:max-w-none lg:shadow-none lg:flex lg:col-span-4 xl:col-span-3 bg-white border-r border-slate-200 flex-col min-h-0`}
        >
          <div className="lg:hidden safe-top px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between shrink-0 bg-slate-50">
            <span className="font-display text-xs font-bold text-slate-900">
              Select Customer ({filteredCustomerRows.length})
            </span>
            <button
              type="button"
              onClick={() => setMobileCustomerDrawerOpen(false)}
              aria-label="Close customer list"
              className="w-10 h-10 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-3.5 border-b border-slate-200 space-y-2.5 shrink-0">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search customer or phone..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowNewCustomerForm((v) => !v);
                  setFormError(null);
                }}
                className="h-9 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>New</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${customerRows.length})` },
                  { id: 'due', label: `Due (${portfolioTotals.customersOwing})` },
                  {
                    id: 'overdue',
                    label: `Overdue (${
                      customerRows.filter((r) => r.summary.overdueAmount > 0.005).length
                    })`,
                  },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterMode(f.id)}
                  className={`h-8 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                    filterMode === f.id
                      ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8]'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {showNewCustomerForm && (
              <form
                onSubmit={handleCreateCustomer}
                className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2"
              >
                <div className="text-xs font-bold text-slate-900">Quick-Add Customer</div>
                <input
                  type="text"
                  required
                  placeholder="Customer Name *"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full h-8 px-2.5 rounded border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                />
                <input
                  type="text"
                  required
                  placeholder="Phone Number *"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="w-full h-8 px-2.5 rounded border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Address"
                    value={newAddress}
                    onChange={(e) => setNewAddress(e.target.value)}
                    className="w-full h-8 px-2.5 rounded border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  />
                  <input
                    type="number"
                    min="0"
                    step="10"
                    placeholder="Limit (PKR)"
                    value={newLimit}
                    onChange={(e) => setNewLimit(e.target.value)}
                    className="w-full h-8 px-2.5 rounded border border-slate-300 bg-white font-mono text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div className="flex justify-end gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowNewCustomerForm(false)}
                    className="h-7 px-2.5 rounded border border-slate-200 bg-white text-[11px] font-medium text-slate-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingCustomer}
                    className="h-7 px-3 rounded bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    {savingCustomer ? 'Saving...' : 'Create Customer'}
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {filteredCustomerRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No customers match your filter.
              </div>
            ) : (
              filteredCustomerRows.map(({ customer, summary }) => {
                const isActive = selectedCustomer?.id === customer.id;
                const hasOverdue = summary.overdueAmount > 0.005;
                const hasDue = summary.remainingUdharDue > 0.005;
                const cleanBal = roundMoney(summary.remainingUdharDue);
                const formattedBal = Number.isInteger(cleanBal)
                  ? cleanBal.toLocaleString('en-PK')
                  : cleanBal.toLocaleString('en-PK', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    });
                const reminderUrl = hasDue
                  ? buildWhatsAppShareUrl(
                      `Assalam-o-Alaikum ${customer.name}, ${
                        settings.companyName || 'Grafino POS'
                      } ki taraf se yad-dihani: Aap ka mojooda Udhar balance Rs. ${formattedBal} hai. Shukriya!`,
                      customer.phone
                    )
                  : '';
                return (
                  <div
                    key={customer.id}
                    className={`w-full px-3.5 py-2.5 transition-colors flex items-center justify-between gap-2 ${
                      isActive
                        ? 'bg-[#EFF6FF] border-l-3 border-l-[#2563EB]'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCustomerId(customer.id);
                        setShowPaymentForm(false);
                        setFormError(null);
                        setMobileCustomerDrawerOpen(false);
                      }}
                      className="flex-1 min-w-0 text-left flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {customer.name}
                          </span>
                          {hasOverdue && (
                            <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-bold shrink-0">
                              Overdue
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                          <span className="font-mono">{customer.code}</span>
                          {customer.phone && <span className="truncate">· {customer.phone}</span>}
                        </div>
                        {summary.nextDueDate && hasDue && (
                          <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-1">
                            <CalendarClock className="w-3 h-3 text-amber-600" />
                            <span>Promised {summary.nextDueDate}</span>
                          </div>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`font-mono tabular-nums text-sm font-bold ${
                            hasDue
                              ? hasOverdue
                                ? 'text-red-700'
                                : 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {formatMoney(summary.remainingUdharDue)}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {summary.openInvoiceCount > 0
                            ? `${summary.openInvoiceCount} open bill${
                                summary.openInvoiceCount === 1 ? '' : 's'
                              }`
                            : 'Settled'}
                        </div>
                      </div>
                    </button>

                    {hasDue && (
                      <a
                        href={reminderUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        title={`Send WhatsApp Udhar Reminder to ${customer.name}`}
                        aria-label={`WhatsApp Reminder for ${customer.name}`}
                        className="no-print shrink-0 w-8 h-8 rounded-lg bg-emerald-50 hover:bg-[#25D366] border border-emerald-300 text-[#075E54] hover:text-white flex items-center justify-center transition-colors"
                      >
                        <MessageCircle className="w-4 h-4" />
                      </a>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Pane: Selected Customer Udhar Khata Detail */}
        <section className="lg:col-span-8 xl:col-span-9 flex flex-col min-h-0 overflow-hidden bg-[#F4F6F9]">
          {!selectedCustomer || !selectedSummary ? (
            <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
              Select a customer from the left to view their Credit / Udhar Khata.
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 lg:p-6 space-y-4 lg:space-y-5">
              {/* Printable Store Statement Banner */}
              {printMode && (
                <div className="bg-white border border-slate-200 rounded-lg p-4 mb-2">
                  <div className="font-display text-lg font-bold text-slate-900">
                    {settings.companyName} — Customer Udhar Statement
                  </div>
                  <div className="text-xs text-slate-600">
                    {activeBranch.name} · {activeBranch.address} · Printed {todayIso}
                  </div>
                </div>
              )}

              {/* Customer Header Card */}
              <div className="w-full max-w-full overflow-hidden bg-white border border-slate-200 rounded-xl p-3.5 lg:p-5 flex flex-wrap items-center justify-between gap-3 lg:gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 break-words min-w-0">
                      {selectedCustomer.name}
                    </h2>
                    <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-xs font-semibold text-slate-700 shrink-0">
                      {selectedCustomer.code}
                    </span>
                    {selectedSummary.overdueAmount > 0.005 && (
                      <span className="px-2 py-0.5 rounded bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center gap-1 max-w-full">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Overdue {formatMoney(selectedSummary.overdueAmount)}</span>
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 min-w-0">
                    <span className="flex items-center gap-1 min-w-0">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="break-all">{selectedCustomer.phone || 'No phone on file'}</span>
                    </span>
                    {selectedCustomer.address && (
                      <span className="break-words min-w-0">· {selectedCustomer.address}</span>
                    )}
                    <span className="whitespace-nowrap">
                      · Credit Limit:{' '}
                      <strong className="font-mono text-slate-800">
                        {formatMoney(selectedCustomer.creditLimit)}
                      </strong>
                    </span>
                  </div>
                  {selectedCustomer.creditLimit > 0 && (
                    <div className="mt-2.5 w-72 max-w-full">
                      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            limitUsagePct >= 90
                              ? 'bg-red-500'
                              : limitUsagePct >= 65
                                ? 'bg-amber-500'
                                : 'bg-[#2563EB]'
                          }`}
                          style={{ width: `${limitUsagePct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="no-print grid grid-cols-1 sm:flex sm:flex-wrap gap-2 lg:gap-2.5 w-full sm:w-auto shrink-0">
                  {selectedSummary.remainingUdharDue > 0.005 && (() => {
                    const cleanBal = roundMoney(selectedSummary.remainingUdharDue);
                    const formattedBal = Number.isInteger(cleanBal)
                      ? cleanBal.toLocaleString('en-PK')
                      : cleanBal.toLocaleString('en-PK', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        });
                    const waUrl = buildWhatsAppShareUrl(
                      `Assalam-o-Alaikum ${selectedCustomer.name}, ${
                        settings.companyName || 'Grafino POS'
                      } ki taraf se yad-dihani: Aap ka mojooda Udhar balance Rs. ${formattedBal} hai. Shukriya!`,
                      selectedCustomer.phone
                    );
                    return (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="udhar-whatsapp-reminder-btn"
                        className="h-10 min-h-[42px] md:min-h-0 px-3.5 rounded-lg bg-[#25D366] hover:bg-[#1FB859] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                      >
                        <MessageCircle className="w-4 h-4 shrink-0" />
                        <span>WhatsApp Reminder</span>
                      </a>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={handlePrintStatement}
                    className="h-10 min-h-[42px] md:min-h-0 px-3.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>Print Statement</span>
                  </button>
                  <button
                    type="button"
                    data-testid="udhar-receive-payment-btn"
                    disabled={selectedSummary.remainingUdharDue <= 0.005}
                    onClick={() => openReceivePaymentForm('auto')}
                    className="h-10 min-h-[42px] md:min-h-0 px-4 rounded-lg bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <DollarSign className="w-4 h-4 shrink-0" />
                    <span>Receive Udhar Payment</span>
                  </button>
                </div>
              </div>

              {/* 3 KPI Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Total Udhar Billed
                  </div>
                  <div className="mt-1 font-mono tabular-nums text-2xl font-extrabold text-slate-900">
                    {formatMoney(selectedSummary.totalUdharBilled)}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {selectedSummary.allUdharInvoices.length} Udhar invoice(s)
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Total Collected
                  </div>
                  <div className="mt-1 font-mono tabular-nums text-2xl font-extrabold text-emerald-700">
                    {formatMoney(selectedSummary.totalCollected)}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">Upfront + installments paid</div>
                </div>

                <div
                  className={`rounded-xl p-4 border ${
                    selectedSummary.remainingUdharDue > 0.005
                      ? 'bg-amber-50 border-amber-200'
                      : 'bg-emerald-50 border-emerald-200'
                  }`}
                >
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                    Remaining Udhar Due
                  </div>
                  <div
                    data-testid="udhar-selected-remaining"
                    className={`mt-1 font-mono tabular-nums text-2xl font-extrabold ${
                      selectedSummary.remainingUdharDue > 0.005
                        ? 'text-amber-800'
                        : 'text-emerald-700'
                    }`}
                  >
                    {formatMoney(selectedSummary.remainingUdharDue)}
                  </div>
                  <div className="text-xs text-slate-600 mt-1">
                    {selectedSummary.nextDueDate && selectedSummary.remainingUdharDue > 0.005
                      ? `Next promised date: ${selectedSummary.nextDueDate}`
                      : 'All bills settled'}
                  </div>
                </div>
              </div>

              {/* Receive Udhar Installment Form */}
              {showPaymentForm && selectedSummary.remainingUdharDue > 0.005 && (
                <form
                  onSubmit={handleSubmitPayment}
                  className="no-print bg-white border-2 border-[#2563EB]/30 rounded-xl p-5 space-y-4 shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Plus className="w-4 h-4 text-[#2563EB]" />
                      <h3 className="font-display text-sm font-bold text-slate-900">
                        Record Udhar Installment Payment
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPaymentForm(false)}
                      className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Apply to Invoice
                      </label>
                      <select
                        value={targetDocId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setTargetDocId(val);
                          if (val === 'auto') {
                            setPayAmount(selectedSummary.remainingUdharDue.toFixed(2));
                          } else {
                            const match = selectedSummary.openInvoices.find(
                              (i) => i.doc.id === val
                            );
                            if (match) setPayAmount(match.status.remainingDue.toFixed(2));
                          }
                        }}
                        className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                      >
                        <option value="auto">
                          Auto FIFO (Oldest Open Bills — Total{' '}
                          {formatMoney(selectedSummary.remainingUdharDue)})
                        </option>
                        {selectedSummary.openInvoices.map(({ doc, status }) => (
                          <option key={doc.id} value={doc.id}>
                            {doc.documentNumber} · Due {formatMoney(status.remainingDue)}
                            {doc.dueDate ? ` (Promised ${doc.dueDate})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="udhar-pay-amount"
                        className="block text-[11px] font-semibold text-slate-700 mb-1"
                      >
                        Amount Received (PKR) *
                      </label>
                      <input
                        id="udhar-pay-amount"
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={selectedSummary.remainingUdharDue}
                        required
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono text-sm font-bold text-slate-900 focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Payment Method
                      </label>
                      <select
                        value={payMethod}
                        onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                        className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                      >
                        {UDHAR_REPAYMENT_METHODS.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Next Promised Date (if partial)
                      </label>
                      <input
                        type="date"
                        value={nextPromiseDate}
                        onChange={(e) => setNextPromiseDate(e.target.value)}
                        className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Reference #
                      </label>
                      <input
                        type="text"
                        placeholder="Receipt / TXN ID"
                        value={payReference}
                        onChange={(e) => setPayReference(e.target.value)}
                        className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Note / Customer Promise
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Paid half today, promised rest next Monday"
                        value={payNote}
                        onChange={(e) => setPayNote(e.target.value)}
                        className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  </div>

                  {formError && (
                    <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                      {formError}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="text-xs text-slate-500">
                      {Number.parseFloat(payAmount) > 0 &&
                      roundMoney(
                        selectedSummary.remainingUdharDue - Number.parseFloat(payAmount)
                      ) > 0.005 ? (
                        <span>
                          Remaining after this payment:{' '}
                          <strong className="font-mono text-amber-700">
                            {formatMoney(
                              roundMoney(
                                selectedSummary.remainingUdharDue -
                                  Number.parseFloat(payAmount)
                              )
                            )}
                          </strong>
                        </span>
                      ) : (
                        <span className="text-emerald-700 font-medium flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Will settle customer&apos;s Udhar balance in full</span>
                        </span>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={submittingPay}
                      data-testid="udhar-confirm-payment-btn"
                      className="h-10 px-5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer"
                    >
                      {submittingPay ? 'Saving...' : 'Confirm Payment'}
                    </button>
                  </div>
                </form>
              )}

              {/* Sub-Tabs: Udhar Bills vs Chronological Ledger */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="no-print px-3 lg:px-4 pt-3 border-b border-slate-200 flex items-center gap-2 bg-slate-50/70 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setRightTab('bills')}
                    className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      rightTab === 'bills'
                        ? 'border-[#2563EB] text-[#2563EB]'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Udhar Bills ({selectedSummary.allUdharInvoices.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightTab('ledger')}
                    className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      rightTab === 'ledger'
                        ? 'border-[#2563EB] text-[#2563EB]'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Udhar Khata Ledger ({selectedSummary.ledgerEntries.length})</span>
                  </button>
                </div>

                {rightTab === 'bills' ? (
                  <>
                    {/* Mobile Udhar Bills Cards (< md) */}
                    <div className="md:hidden divide-y divide-slate-100">
                      {selectedSummary.allUdharInvoices.length === 0 ? (
                        <div className="py-10 px-4 text-center text-xs text-slate-500">
                          No Udhar sales invoices recorded for {selectedCustomer.name} yet.
                        </div>
                      ) : (
                        selectedSummary.allUdharInvoices.map(({ doc, status }) => (
                          <div key={doc.id} className="w-full max-w-full overflow-hidden p-3.5 space-y-2.5">
                            <div className="flex items-start justify-between gap-2 min-w-0">
                              <div className="min-w-0">
                                <div className="font-mono font-bold text-xs text-slate-900 break-all">
                                  {doc.documentNumber}
                                </div>
                                <div className="mt-0.5 text-[11px] font-mono text-slate-500">
                                  Sale: {doc.createdAt.slice(0, 10)}
                                  {doc.dueDate ? ` · Due: ${doc.dueDate}` : ''}
                                </div>
                              </div>
                              <span
                                className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                                  status.displayStatus === 'Paid'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : status.displayStatus === 'Overdue'
                                      ? 'bg-red-100 text-red-700'
                                      : status.displayStatus === 'Partial'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {status.displayStatus}
                              </span>
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-xs bg-slate-50 rounded-lg p-2.5 border border-slate-200/80">
                              <div className="min-w-0">
                                <div className="text-[10px] font-semibold text-slate-500">Total</div>
                                <div className="font-mono font-semibold text-slate-900 tabular-nums truncate">
                                  {formatMoney(status.grandTotal)}
                                </div>
                              </div>
                              <div className="min-w-0">
                                <div className="text-[10px] font-semibold text-slate-500">Paid</div>
                                <div className="font-mono font-semibold text-emerald-700 tabular-nums truncate">
                                  {formatMoney(status.collectedAmount)}
                                </div>
                              </div>
                              <div className="min-w-0 text-right">
                                <div className="text-[10px] font-semibold text-slate-500">Balance</div>
                                <div className="font-mono font-bold text-amber-700 tabular-nums truncate">
                                  {formatMoney(status.remainingDue)}
                                </div>
                              </div>
                            </div>

                            <div className="no-print flex justify-end">
                              {status.remainingDue > 0.005 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openReceivePaymentForm(doc.id, status.remainingDue)
                                  }
                                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#EFF6FF] active:bg-blue-100 border border-[#2563EB]/30 text-[#1D4ED8] text-xs font-bold cursor-pointer"
                                >
                                  Collect Payment
                                </button>
                              ) : (
                                <span className="text-[11px] text-emerald-600 font-semibold">
                                  Settled
                                </span>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    {/* Desktop Udhar Bills Table (md+ unchanged) */}
                    <div className="hidden md:block">
                      <div className="w-full overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              <th className="py-2.5 px-4 whitespace-nowrap">Invoice #</th>
                              <th className="py-2.5 px-3 whitespace-nowrap">Sale Date</th>
                              <th className="py-2.5 px-3 whitespace-nowrap">Promised Date</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">Bill Total</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">Paid</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">Remaining</th>
                              <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                              <th className="no-print py-2.5 px-4 text-right whitespace-nowrap">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-xs">
                            {selectedSummary.allUdharInvoices.length === 0 ? (
                              <tr>
                                <td colSpan={8} className="py-10 text-center text-slate-500">
                                  No Udhar sales invoices recorded for {selectedCustomer.name} yet.
                                </td>
                              </tr>
                            ) : (
                              selectedSummary.allUdharInvoices.map(({ doc, status }) => (
                                <tr key={doc.id} className="hover:bg-slate-50/80">
                                  <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                                    {doc.documentNumber}
                                  </td>
                                  <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">
                                    {doc.createdAt.slice(0, 10)}
                                  </td>
                                  <td className="py-3 px-3 font-mono text-slate-700 whitespace-nowrap">
                                    {doc.dueDate || '—'}
                                  </td>
                                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                                    {formatMoney(status.grandTotal)}
                                  </td>
                                  <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                                    {formatMoney(status.collectedAmount)}
                                  </td>
                                  <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-amber-700 whitespace-nowrap">
                                    {formatMoney(status.remainingDue)}
                                  </td>
                                  <td className="py-3 px-3 whitespace-nowrap">
                                    <span
                                      className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${
                                        status.displayStatus === 'Paid'
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : status.displayStatus === 'Overdue'
                                            ? 'bg-red-100 text-red-700'
                                            : status.displayStatus === 'Partial'
                                              ? 'bg-amber-100 text-amber-800'
                                              : 'bg-slate-200 text-slate-700'
                                      }`}
                                    >
                                      {status.displayStatus}
                                    </span>
                                  </td>
                                  <td className="no-print py-3 px-4 text-right whitespace-nowrap">
                                    {status.remainingDue > 0.005 ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openReceivePaymentForm(doc.id, status.remainingDue)
                                        }
                                        className="px-3 py-1 rounded-md bg-[#EFF6FF] hover:bg-blue-100 border border-[#2563EB]/30 text-[#1D4ED8] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                                      >
                                        Collect
                                      </button>
                                    ) : (
                                      <span className="text-[11px] text-emerald-600 font-medium whitespace-nowrap">
                                        Settled
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    {/* Mobile Udhar Khata Ledger Cards (< md) */}
                    <div className="md:hidden divide-y divide-slate-100">
                      {selectedSummary.ledgerEntries.length === 0 ? (
                        <div className="py-10 px-4 text-center text-xs text-slate-500">
                          No ledger entries yet for {selectedCustomer.name}.
                        </div>
                      ) : (
                        selectedSummary.ledgerEntries.map((entry) => (
                          <div key={entry.id} className="w-full max-w-full overflow-hidden p-3.5 space-y-2">
                            <div className="flex items-start justify-between gap-2 min-w-0">
                              <div className="min-w-0">
                                <div className="font-mono font-bold text-xs text-slate-900 break-all">
                                  {entry.documentNumber}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {entry.date}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="text-[10px] font-semibold uppercase text-slate-400">
                                  Balance
                                </div>
                                <div className="font-mono font-bold text-xs text-slate-900 tabular-nums whitespace-nowrap">
                                  {formatMoney(entry.runningBalance)}
                                </div>
                              </div>
                            </div>
                            <div className="text-xs text-slate-700 break-words">
                              {entry.description}
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-xs font-mono tabular-nums">
                              <span className="text-amber-700 font-semibold">
                                {entry.udharAmount > 0 ? `+${formatMoney(entry.udharAmount)}` : ''}
                              </span>
                              <span className="text-emerald-700 font-semibold">
                                {entry.paidAmount > 0 ? `-${formatMoney(entry.paidAmount)}` : ''}
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    {/* Desktop Udhar Khata Ledger Table (md+ unchanged) */}
                    <div className="hidden md:block">
                      <div className="w-full overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              <th className="py-2.5 px-4 whitespace-nowrap">Date</th>
                              <th className="py-2.5 px-3 whitespace-nowrap">Invoice / Ref</th>
                              <th className="py-2.5 px-3">Description</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">+ Udhar Bill</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">- Paid</th>
                              <th className="py-2.5 px-4 text-right whitespace-nowrap">Running Balance</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-xs">
                            {selectedSummary.ledgerEntries.length === 0 ? (
                              <tr>
                                <td colSpan={6} className="py-10 text-center text-slate-500">
                                  No ledger entries yet for {selectedCustomer.name}.
                                </td>
                              </tr>
                            ) : (
                              selectedSummary.ledgerEntries.map((entry) => (
                                <tr key={entry.id} className="hover:bg-slate-50/80">
                                  <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                                    {entry.date}
                                  </td>
                                  <td className="py-3 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                                    {entry.documentNumber}
                                  </td>
                                  <td className="py-3 px-3 text-slate-700">{entry.description}</td>
                                  <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700 font-semibold whitespace-nowrap">
                                    {entry.udharAmount > 0 ? `+${formatMoney(entry.udharAmount)}` : '—'}
                                  </td>
                                  <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 font-semibold whitespace-nowrap">
                                    {entry.paidAmount > 0 ? `-${formatMoney(entry.paidAmount)}` : '—'}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                                    {formatMoney(entry.runningBalance)}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
