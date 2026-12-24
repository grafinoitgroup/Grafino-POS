import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Banknote,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  MessageCircle,
  Plus,
  Printer,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type {
  AroniumDocument,
  Entity,
  InvoicePaymentSplit,
  InvoicePaymentSplitMethod,
  PaymentMethod,
  PaymentSplit,
  ReceiptPaperSize,
} from '../../types/pos';
import {
  calculateCartTotals,
  calculatePaymentSummary,
  formatMoney,
  roundMoney,
} from '../../utils/posEngine';
import {
  GRAFINO_POWERED_BY_LINE,
  buildReceiptWhatsAppMessage,
  buildWhatsAppShareUrl,
  executeReceiptDirectPrint,
  saveReceiptAsA4Pdf,
} from '../../utils/receiptPrinter';
import { getSavedBluetoothPrinter, isCapacitorNative } from '../../utils/printerBridge';
import { addDaysIsoDate } from '../../utils/udharEngine';
import { A4InvoiceView, ThermalReceipt80mm } from '../print/ReceiptPrintViews';

interface PaymentModalProps {
  initialMethod?: PaymentMethod;
  completedSale: AroniumDocument | null;
  onSaleCompleted: (sale: AroniumDocument) => void;
  onClose: () => void;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  initialMethod = 'cash',
  completedSale,
  onSaleCompleted,
  onClose,
}) => {
  const {
    cartItems,
    cartDiscount,
    priceTier,
    taxExempt,
    setTaxExempt,
    promotions,
    attachedCustomer,
    attachCustomer,
    customers,
    saveEntity,
    completeSale,
    activeBranch,
    settings,
    showToast,
  } = usePOS();

  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>(initialMethod);
  const [payments, setPayments] = useState<PaymentSplit[]>([]);
  const [splitMode, setSplitMode] = useState(false);
  const [splitCashInput, setSplitCashInput] = useState('');
  const [splitDigitalMethod, setSplitDigitalMethod] = useState<
    'easypaisa_jazzcash' | 'bank' | 'card'
  >('easypaisa_jazzcash');
  const [splitDigitalInput, setSplitDigitalInput] = useState('');
  const [splitUdharInput, setSplitUdharInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [printingReceipt, setPrintingReceipt] = useState(false);
  const [whatsAppPanelOpen, setWhatsAppPanelOpen] = useState(false);
  const [whatsAppPhone, setWhatsAppPhone] = useState('');
  const [showWhatsAppPreview, setShowWhatsAppPreview] = useState(false);
  const [copiedWhatsAppMsg, setCopiedWhatsAppMsg] = useState(false);
  const receiptPreviewRef = useRef<HTMLDivElement | null>(null);
  const autoPrintedDocIdRef = useRef<string | null>(null);

  // Udhar / Credit Customer inline selector & quick-add state
  const [localSelectedCustomer, setLocalSelectedCustomer] = useState<Entity | null>(null);
  const [showCustomerPicker, setShowCustomerPicker] = useState<boolean>(false);
  const [customerSearch, setCustomerSearch] = useState<string>('');
  const [showQuickAddCustomer, setShowQuickAddCustomer] = useState<boolean>(false);
  const [newCustName, setNewCustName] = useState<string>('');
  const [newCustPhone, setNewCustPhone] = useState<string>('');
  const [newCustAddress, setNewCustAddress] = useState<string>('');
  const [newCustLimit, setNewCustLimit] = useState<string>('1000');
  const [savingCustomer, setSavingCustomer] = useState<boolean>(false);

  // Promised payment date & note for Credit / Udhar
  const [promiseDate, setPromiseDate] = useState<string>(() => addDaysIsoDate(7));
  const [promiseNote, setPromiseNote] = useState<string>('');

  const effectiveCustomer = useMemo(() => {
    if (attachedCustomer) return attachedCustomer;
    if (localSelectedCustomer) {
      return customers.find((c) => c.id === localSelectedCustomer.id) ?? localSelectedCustomer;
    }
    return null;
  }, [attachedCustomer, localSelectedCustomer, customers]);

  useEffect(() => {
    setSelectedMethod(initialMethod);
    if (initialMethod === 'credit' && !attachedCustomer) {
      setShowCustomerPicker(true);
    }
  }, [initialMethod, attachedCustomer]);

  const liveTotals = useMemo(
    () =>
      calculateCartTotals(
        cartItems,
        cartDiscount,
        priceTier,
        taxExempt,
        promotions
      ),
    [cartItems, cartDiscount, priceTier, taxExempt, promotions]
  );

  const summary = useMemo(
    () => calculatePaymentSummary(liveTotals.grandTotal, payments),
    [liveTotals.grandTotal, payments]
  );

  const [tenderInput, setTenderInput] = useState<string>(liveTotals.grandTotal.toFixed(2));

  useEffect(() => {
    setTenderInput(summary.remainingDue > 0 ? summary.remainingDue.toFixed(2) : '0.00');
  }, [summary.remainingDue]);

  useEffect(() => {
    if (!completedSale) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') return;
      if (e.key === 'Enter') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [completedSale, onClose]);

  const enabledMethods = useMemo(() => {
    const configured = settings.customPaymentMethods?.filter((m) => m.enabled) ?? [];
    if (configured.length > 0) {
      return configured.map((m) =>
        m.code === 'credit' ? { ...m, name: 'Credit / Udhar', requiresCustomer: true } : m
      );
    }
    return [
      { id: 'pm-cash', code: 'cash', name: 'Cash', enabled: true, isBuiltIn: true },
      { id: 'pm-card', code: 'card', name: 'Credit / Debit Card', enabled: true, isBuiltIn: true },
      { id: 'pm-mobile', code: 'mobile', name: 'Mobile Wallet', enabled: true, isBuiltIn: true },
      {
        id: 'pm-credit',
        code: 'credit',
        name: 'Credit / Udhar',
        enabled: true,
        isBuiltIn: true,
        requiresCustomer: true,
      },
      {
        id: 'pm-loyalty',
        code: 'loyalty',
        name: 'Loyalty Points',
        enabled: true,
        isBuiltIn: true,
        requiresCustomer: true,
      },
    ];
  }, [settings.customPaymentMethods]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    const list = customers.filter((c) => c.isCustomer);
    if (!q) return list;
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  const pointValue = settings.loyaltyPointValue || 0.05;
  const maxLoyaltyCashValue = effectiveCustomer
    ? roundMoney(effectiveCustomer.loyaltyPoints * pointValue)
    : 0;
  const availableCreditRoom = effectiveCustomer
    ? roundMoney(Math.max(0, effectiveCustomer.creditLimit - effectiveCustomer.creditBalance))
    : 0;

  const splitCashAmt = roundMoney(Math.max(0, Number.parseFloat(splitCashInput) || 0));
  const splitDigitalAmt = roundMoney(Math.max(0, Number.parseFloat(splitDigitalInput) || 0));
  const splitUdharAmt = roundMoney(Math.max(0, Number.parseFloat(splitUdharInput) || 0));
  const splitTotalAllocated = roundMoney(splitCashAmt + splitDigitalAmt + splitUdharAmt);
  const splitRemaining = roundMoney(liveTotals.grandTotal - splitTotalAllocated);
  const splitIsExactMatch =
    liveTotals.grandTotal > 0 &&
    splitTotalAllocated > 0 &&
    Math.abs(splitRemaining) <= 0.01;
  const splitNeedsCustomer = splitMode && splitUdharAmt > 0.005 && !effectiveCustomer;

  const alreadyAllocatedCredit = splitMode
    ? splitUdharAmt
    : roundMoney(
        payments.filter((p) => p.method === 'credit').reduce((s, p) => s + p.amount, 0)
      );
  const alreadyAllocatedLoyalty = roundMoney(
    payments.filter((p) => p.method === 'loyalty').reduce((s, p) => s + p.amount, 0)
  );
  const hasCreditIntent =
    (!splitMode && selectedMethod === 'credit') || alreadyAllocatedCredit > 0.005;

  const getMethodIcon = (code: string) => {
    if (code === 'cash') return Banknote;
    if (code === 'card') return CreditCard;
    if (code === 'mobile') return Smartphone;
    if (code === 'credit') return BookOpen;
    if (code === 'loyalty') return Award;
    return Wallet;
  };

  const handleSelectCustomerInline = (cust: Entity) => {
    setLocalSelectedCustomer(cust);
    attachCustomer(cust.id);
    setShowCustomerPicker(false);
    setShowQuickAddCustomer(false);
    setValidationError(null);
  };

  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCustName.trim();
    const phone = newCustPhone.trim();
    if (!name) {
      setValidationError('Please enter the customer name.');
      return;
    }
    if (!phone) {
      setValidationError('Please enter the customer phone number for Udhar tracking.');
      return;
    }
    const parsedLimit = Math.max(0, Number.parseFloat(newCustLimit) || 1000);
    setSavingCustomer(true);
    setValidationError(null);
    try {
      const created: Entity = {
        id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name,
        code: `UDH-${String(customers.length + 101).padStart(4, '0')}`,
        phone,
        email: '',
        address: newCustAddress.trim() || undefined,
        isCustomer: true,
        isSupplier: false,
        defaultTier: priceTier,
        creditLimit: parsedLimit,
        creditBalance: 0,
        loyaltyPoints: 0,
        creditHistory: [],
      };
      await saveEntity(created);
      setLocalSelectedCustomer(created);
      attachCustomer(created.id);
      setNewCustName('');
      setNewCustPhone('');
      setNewCustAddress('');
      setNewCustLimit('1000');
      setShowQuickAddCustomer(false);
      setShowCustomerPicker(false);
    } finally {
      setSavingCustomer(false);
    }
  };

  const validateAndBuildSplit = (method: PaymentMethod, amount: number): PaymentSplit | null => {
    setValidationError(null);
    const clean = roundMoney(amount);
    if (clean <= 0) {
      setValidationError(`Enter an amount greater than ${formatMoney(0)}.`);
      return null;
    }

    const methodDef = enabledMethods.find((m) => m.code === method);
    if (
      (method === 'credit' || method === 'loyalty' || methodDef?.requiresCustomer) &&
      !effectiveCustomer
    ) {
      setShowCustomerPicker(true);
      setValidationError(
        method === 'credit'
          ? 'Select an existing customer or add a new customer below before recording Credit / Udhar.'
          : 'Select a customer first to redeem Loyalty Points.'
      );
      return null;
    }

    if (method === 'credit' && effectiveCustomer) {
      const remainingCreditRoom = roundMoney(availableCreditRoom - alreadyAllocatedCredit);
      if (effectiveCustomer.creditLimit > 0 && clean > remainingCreditRoom + 0.001) {
        setValidationError(
          `Exceeds ${effectiveCustomer.name}'s available Udhar limit (${formatMoney(
            remainingCreditRoom
          )} available of ${formatMoney(effectiveCustomer.creditLimit)}).`
        );
        return null;
      }
    }

    let pointsRedeemed: number | undefined;
    if (method === 'loyalty' && effectiveCustomer) {
      const remainingLoyaltyVal = roundMoney(maxLoyaltyCashValue - alreadyAllocatedLoyalty);
      if (clean > remainingLoyaltyVal + 0.001) {
        setValidationError(
          `Available loyalty balance is ${formatMoney(remainingLoyaltyVal)} (${
            effectiveCustomer.loyaltyPoints
          } pts).`
        );
        return null;
      }
      pointsRedeemed = Math.ceil(clean / pointValue);
    }

    return {
      id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      method,
      label: method === 'credit' ? 'Credit / Udhar' : methodDef?.name ?? method,
      amount: clean,
      pointsRedeemed,
      reference:
        method === 'card'
          ? 'EMV TERMINAL'
          : method === 'mobile'
            ? 'NFC WALLET'
            : method === 'credit'
              ? `UDHAR · ${effectiveCustomer?.code ?? ''}${
                  promiseDate ? ` · Due ${promiseDate}` : ''
                }`
              : method === 'loyalty'
                ? `${pointsRedeemed ?? 0} PTS`
                : undefined,
      note: method === 'credit' && promiseNote.trim() ? promiseNote.trim() : undefined,
    };
  };

  const addPaymentSplit = (method: PaymentMethod, amount: number) => {
    const split = validateAndBuildSplit(method, amount);
    if (!split) return;
    setPayments((prev) => [...prev, split]);
  };

  const handleAddCurrentTender = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number.parseFloat(tenderInput);
    if (Number.isNaN(val) || val <= 0) return;
    addPaymentSplit(selectedMethod, val);
  };

  const handleQuickCash = (bill: number) => {
    setSelectedMethod('cash');
    addPaymentSplit('cash', bill);
  };

  const handlePutRemainingOnUdhar = () => {
    setSelectedMethod('credit');
    if (!effectiveCustomer) {
      setShowCustomerPicker(true);
      setValidationError('Select or add a customer first to put the remaining balance on Credit / Udhar.');
      return;
    }
    if (summary.remainingDue > 0) {
      addPaymentSplit('credit', summary.remainingDue);
    }
  };

  const handleFillSplitRemaining = (target: 'cash' | 'digital' | 'udhar') => {
    setValidationError(null);
    const otherSum =
      target === 'cash'
        ? roundMoney(splitDigitalAmt + splitUdharAmt)
        : target === 'digital'
          ? roundMoney(splitCashAmt + splitUdharAmt)
          : roundMoney(splitCashAmt + splitDigitalAmt);
    const fillVal = roundMoney(Math.max(0, liveTotals.grandTotal - otherSum));
    const formatted = fillVal > 0 ? fillVal.toFixed(2) : '';
    if (target === 'cash') setSplitCashInput(formatted);
    else if (target === 'digital') setSplitDigitalInput(formatted);
    else {
      setSplitUdharInput(formatted);
      if (fillVal > 0 && !effectiveCustomer) {
        setShowCustomerPicker(true);
      }
    }
  };

  const handleFinalize = async () => {
    setValidationError(null);
    let finalPayments: PaymentSplit[] = payments;
    let invoicePaymentSplits: InvoicePaymentSplit[] | undefined;

    if (splitMode) {
      if (!splitIsExactMatch) {
        setValidationError(
          splitRemaining > 0
            ? `Split payments are short by ${formatMoney(splitRemaining)}. Total Paid must equal Grand Total (${formatMoney(liveTotals.grandTotal)}).`
            : `Split payments exceed Grand Total by ${formatMoney(Math.abs(splitRemaining))}. Adjust amounts so Remaining is ${formatMoney(0)}.`
        );
        return;
      }

      if (splitUdharAmt > 0.005) {
        if (!effectiveCustomer) {
          setShowCustomerPicker(true);
          setValidationError('Select or add a customer before putting any split amount on Udhar.');
          return;
        }
        if (
          effectiveCustomer.creditLimit > 0 &&
          splitUdharAmt > availableCreditRoom + 0.01
        ) {
          setValidationError(
            `Udhar split (${formatMoney(splitUdharAmt)}) exceeds ${effectiveCustomer.name}'s available limit (${formatMoney(availableCreditRoom)}).`
          );
          return;
        }
      }

      const builtInvoiceSplits: InvoicePaymentSplit[] = [];
      const builtPayments: PaymentSplit[] = [];
      const ts = Date.now();

      if (splitCashAmt > 0.005) {
        builtInvoiceSplits.push({ method: 'cash', amount: splitCashAmt });
        builtPayments.push({
          id: `pay-split-cash-${ts}`,
          method: 'cash',
          label: 'Cash',
          amount: splitCashAmt,
        });
      }

      if (splitDigitalAmt > 0.005) {
        builtInvoiceSplits.push({ method: splitDigitalMethod, amount: splitDigitalAmt });
        const digitalPaymentMethod: PaymentMethod =
          splitDigitalMethod === 'card'
            ? 'card'
            : splitDigitalMethod === 'bank'
              ? 'bank_transfer'
              : 'mobile';
        const digitalLabel =
          splitDigitalMethod === 'card'
            ? 'Card'
            : splitDigitalMethod === 'bank'
              ? 'Bank Transfer'
              : 'EasyPaisa / JazzCash';
        builtPayments.push({
          id: `pay-split-digital-${ts}`,
          method: digitalPaymentMethod,
          label: digitalLabel,
          amount: splitDigitalAmt,
          reference:
            splitDigitalMethod === 'card'
              ? 'EMV TERMINAL'
              : splitDigitalMethod === 'bank'
                ? 'BANK TRANSFER'
                : 'EASYPAISA / JAZZCASH',
        });
      }

      if (splitUdharAmt > 0.005) {
        builtInvoiceSplits.push({ method: 'udhar', amount: splitUdharAmt });
        builtPayments.push({
          id: `pay-split-udhar-${ts}`,
          method: 'credit',
          label: 'Credit / Udhar',
          amount: splitUdharAmt,
          reference: `UDHAR · ${effectiveCustomer?.code ?? ''}${
            promiseDate ? ` · Due ${promiseDate}` : ''
          }`,
          note: promiseNote.trim() || undefined,
        });
      }

      invoicePaymentSplits = builtInvoiceSplits;
      finalPayments = builtPayments;
    } else {
      if (!summary.isSettled) {
        const val = Number.parseFloat(tenderInput);
        if (!Number.isNaN(val) && val > 0) {
          const split = validateAndBuildSplit(selectedMethod, val);
          if (!split) return;
          const candidate = [...payments, split];
          const candidateSummary = calculatePaymentSummary(liveTotals.grandTotal, candidate);
          if (!candidateSummary.isSettled) {
            setValidationError(
              `Still short by ${formatMoney(
                candidateSummary.remainingDue
              )}. Add another split or put the remaining balance on Credit / Udhar.`
            );
            return;
          }
          finalPayments = candidate;
        } else {
          return;
        }
      }

      if (finalPayments.length > 1) {
        const toSplitMethod = (m: PaymentMethod): InvoicePaymentSplitMethod => {
          if (m === 'cash') return 'cash';
          if (m === 'card') return 'card';
          if (m === 'bank_transfer') return 'bank';
          if (m === 'credit') return 'udhar';
          return 'easypaisa_jazzcash';
        };
        invoicePaymentSplits = finalPayments
          .filter((p) => p.amount > 0.005)
          .map((p) => ({ method: toSplitMethod(p.method), amount: roundMoney(p.amount) }));
      }
    }

    const usesCredit = finalPayments.some((p) => p.method === 'credit');
    if (usesCredit && !effectiveCustomer) {
      setShowCustomerPicker(true);
      setValidationError('A customer is required to complete a Credit / Udhar sale.');
      return;
    }

    setSubmitting(true);
    try {
      const sale = await completeSale(finalPayments, taxExempt, {
        dueDate: usesCredit ? promiseDate : undefined,
        promiseNote: usesCredit ? promiseNote : undefined,
        customerOverride: effectiveCustomer,
        paymentSplits: invoicePaymentSplits,
      });
      onSaleCompleted(sale);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Transaction failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const canFinalizeNow = useMemo(() => {
    if (splitMode) {
      return splitIsExactMatch && !splitNeedsCustomer;
    }
    if (summary.isSettled) return true;
    const val = Number.parseFloat(tenderInput);
    if (Number.isNaN(val) || val <= 0) return false;
    return roundMoney(summary.totalPaid + val) >= liveTotals.grandTotal;
  }, [splitMode, splitIsExactMatch, splitNeedsCustomer, summary, tenderInput, liveTotals.grandTotal]);

  const configuredPaperSize: ReceiptPaperSize = settings.receiptPaperSize || '80mm';
  const configuredPaperLabel =
    configuredPaperSize === '58mm'
      ? '58 mm'
      : configuredPaperSize === 'a4'
        ? 'A4'
        : '80 mm';
  const configuredPrinterLabel =
    settings.receiptPrinterId &&
    settings.receiptPrinterId !== 'pdf' &&
    settings.receiptPrinterId !== 'default'
      ? settings.receiptPrinterName ||
        settings.receiptPrinterId.replace(/^(win:|pc:|usb:)/, '')
      : typeof window !== 'undefined' && window.electronPOS?.isDesktop
        ? settings.receiptPrinterId === 'pdf'
          ? 'Save as PDF'
          : 'Default Windows Printer'
        : isCapacitorNative() && getSavedBluetoothPrinter()
          ? `Bluetooth: ${getSavedBluetoothPrinter()?.name}`
          : 'Browser Print';

  const handleDirectPrintReceipt = useCallback(async () => {
    if (!completedSale || printingReceipt) return;
    setPrintingReceipt(true);
    try {
      const svgEl = receiptPreviewRef.current?.querySelector('svg') ?? null;
      const result = await executeReceiptDirectPrint({
        document: completedSale,
        branch: activeBranch,
        settings,
        paperSize: configuredPaperSize,
        barcodeSvgEl: svgEl,
      });

      if (!result.ok) {
        showToast('error', result.error || 'Unable to print receipt.');
      } else if (result.mode === 'electron') {
        showToast(
          'success',
          `Receipt (${configuredPaperLabel}) printed silently to ${result.printerName}`
        );
      } else if (result.mode === 'bluetooth') {
        showToast(
          'success',
          `Receipt (${result.paperSize}) printed via Bluetooth to ${result.printerName}`
        );
      } else if (result.mode === 'browser-print') {
        showToast('success', `Prepared ${configuredPaperLabel} receipt for browser printing`);
      } else {
        showToast(
          'success',
          `Saved ${configuredPaperLabel} receipt PDF: ${result.filename}`
        );
      }
    } finally {
      setPrintingReceipt(false);
    }
  }, [
    completedSale,
    printingReceipt,
    activeBranch,
    settings,
    configuredPaperSize,
    configuredPaperLabel,
    showToast,
  ]);

  const handleSaveA4Pdf = useCallback(() => {
    if (!completedSale) return;
    const svgEl = receiptPreviewRef.current?.querySelector('svg') ?? null;
    const { filename } = saveReceiptAsA4Pdf({
      document: completedSale,
      branch: activeBranch,
      settings,
      barcodeSvgEl: svgEl,
    });
    showToast('success', `Saved A4 PDF: ${filename}`);
  }, [completedSale, activeBranch, settings, showToast]);

  // Pre-fill customer phone for WhatsApp share when sale completes
  useEffect(() => {
    if (!completedSale) {
      setWhatsAppPanelOpen(false);
      setShowWhatsAppPreview(false);
      setCopiedWhatsAppMsg(false);
      return;
    }
    const matchedCustomer = completedSale.customerId
      ? customers.find((c) => c.id === completedSale.customerId)
      : effectiveCustomer;
    setWhatsAppPhone(matchedCustomer?.phone?.trim() || '');
  }, [completedSale, customers, effectiveCustomer]);

  const whatsAppMessage = useMemo(() => {
    if (!completedSale) return '';
    const msg = buildReceiptWhatsAppMessage({
      document: completedSale,
      branch: activeBranch,
      settings,
    }).trim();
    return msg.endsWith(GRAFINO_POWERED_BY_LINE)
      ? msg
      : `${msg}\n${GRAFINO_POWERED_BY_LINE}`;
  }, [completedSale, activeBranch, settings]);

  const whatsAppShareUrl = useMemo(() => {
    if (!whatsAppMessage) return 'https://wa.me/';
    return buildWhatsAppShareUrl(whatsAppMessage, whatsAppPhone);
  }, [whatsAppMessage, whatsAppPhone]);

  const handleCopyWhatsAppMessage = useCallback(async () => {
    if (!whatsAppMessage) return;
    try {
      await navigator.clipboard.writeText(whatsAppMessage);
      setCopiedWhatsAppMsg(true);
      showToast('success', 'Billing receipt message copied for WhatsApp');
      window.setTimeout(() => setCopiedWhatsAppMsg(false), 1800);
    } catch {
      showToast('warning', 'Unable to copy automatically. Use Send on WhatsApp directly.');
    }
  }, [whatsAppMessage, showToast]);

  // Trigger silent direct print automatically if enabled in Settings
  useEffect(() => {
    if (!completedSale || !settings.autoPrintReceipt) return;
    if (autoPrintedDocIdRef.current === completedSale.id) return;
    autoPrintedDocIdRef.current = completedSale.id;
    const timer = window.setTimeout(() => {
      void handleDirectPrintReceipt();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [completedSale, settings.autoPrintReceipt, handleDirectPrintReceipt]);

  // --- Post-Sale Receipt Popup: Direct Print (Configured Printer & Size) + Save PDF (A4) ---
  if (completedSale) {
    const completedUdharAmt = roundMoney(
      completedSale.payments
        .filter((p) => p.method === 'credit')
        .reduce((s, p) => s + p.amount, 0)
    );
    return (
      <div
        className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Sale Completed Receipt"
      >
        <div
          className={`w-full h-[100dvh] rounded-none md:h-auto ${
            configuredPaperSize === 'a4' ? 'md:max-w-4xl' : 'md:max-w-xl'
          } bg-white border-0 md:border border-slate-200 md:rounded-xl overflow-hidden shadow-2xl flex flex-col md:max-h-[92vh] transition-all text-slate-900`}
        >
          <div className="no-print safe-top sticky top-0 z-10 shrink-0 px-4 py-3 md:px-5 md:py-3.5 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-slate-900 truncate">
                  {completedUdharAmt > 0 ? 'Udhar Sale Recorded' : 'Sale Settled'} ·{' '}
                  <span className="font-mono">{completedSale.documentNumber}</span>
                </h2>
                <p className="text-xs text-emerald-800 font-mono tabular-nums truncate">
                  Total {formatMoney(completedSale.grandTotal)}
                  {completedUdharAmt > 0
                    ? ` · Paid Now ${formatMoney(completedSale.totalPaid)} · Credit/Udhar ${formatMoney(
                        completedUdharAmt
                      )}${completedSale.dueDate ? ` (Promised ${completedSale.dueDate})` : ''}`
                    : ` · Change Due ${formatMoney(completedSale.changeDue)}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div
                data-testid="receipt-popup-printer-meta"
                className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-emerald-200 text-[11px] font-medium text-slate-700"
              >
                <Printer className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                <span className="max-w-[160px] truncate">{configuredPrinterLabel}</span>
                <span className="text-slate-300">|</span>
                <span className="font-mono font-bold text-slate-900">{configuredPaperLabel}</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close receipt preview"
                className="w-10 h-10 md:w-8 md:h-8 rounded-lg hover:bg-emerald-100 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div ref={receiptPreviewRef} className="p-4 md:p-5 overflow-y-auto flex-1 min-h-0 bg-slate-100">
            {configuredPaperSize === 'a4' ? (
              <A4InvoiceView
                document={completedSale}
                branch={activeBranch}
                settings={settings}
              />
            ) : (
              <ThermalReceipt80mm
                document={completedSale}
                branch={activeBranch}
                settings={settings}
                paperSize={configuredPaperSize}
              />
            )}
          </div>

          <div className="no-print sticky bottom-0 z-10 shrink-0 px-4 pt-3 pb-safe md:px-5 md:py-4 bg-white border-t border-slate-200 space-y-3">
            {whatsAppPanelOpen && (
              <div
                data-testid="whatsapp-share-panel"
                className="rounded-lg bg-emerald-50/70 border border-emerald-200 p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                    <MessageCircle className="w-4 h-4 text-[#25D366] shrink-0" />
                    <span>Share Billing Receipt &amp; Thank-You via WhatsApp</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowWhatsAppPreview((prev) => !prev)}
                    className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 underline underline-offset-2 cursor-pointer"
                  >
                    {showWhatsAppPreview ? 'Hide Message' : 'Preview Message'}
                  </button>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <input
                    type="tel"
                    data-testid="input-whatsapp-phone"
                    value={whatsAppPhone}
                    onChange={(e) => setWhatsAppPhone(e.target.value)}
                    placeholder="Customer WhatsApp (e.g. +923001234567) or leave blank"
                    className="flex-1 min-w-[200px] h-9 px-3 rounded-lg bg-white border border-emerald-300 text-xs font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-[#128C7E]"
                  />
                  <a
                    href={whatsAppShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="link-send-whatsapp"
                    onClick={() =>
                      showToast(
                        'success',
                        whatsAppPhone.trim()
                          ? `Opening WhatsApp for ${whatsAppPhone.trim()} with billing details`
                          : 'Opening WhatsApp with billing receipt & thank-you message'
                      )
                    }
                    className="h-9 px-3.5 rounded-lg bg-[#25D366] hover:bg-[#1FB859] text-white text-xs font-bold whitespace-nowrap inline-flex items-center justify-center gap-1.5 shadow-2xs transition-colors"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    <span>Send on WhatsApp</span>
                  </a>
                  <button
                    type="button"
                    data-testid="btn-copy-whatsapp-message"
                    onClick={() => void handleCopyWhatsAppMessage()}
                    className="h-9 px-3 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-300 text-xs font-semibold text-emerald-900 whitespace-nowrap inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copiedWhatsAppMsg ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                {showWhatsAppPreview && (
                  <pre className="max-h-36 overflow-y-auto rounded-md bg-white border border-emerald-200 p-2.5 text-[11px] font-mono text-slate-700 whitespace-pre-wrap leading-relaxed">
                    {whatsAppMessage}
                  </pre>
                )}
              </div>
            )}

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <button
                type="button"
                data-testid="btn-direct-print-receipt"
                disabled={printingReceipt}
                onClick={() => void handleDirectPrintReceipt()}
                className="flex-1 h-11 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-xs font-bold text-white whitespace-nowrap flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span>
                  {printingReceipt
                    ? 'Sending to Printer...'
                    : `Print Receipt (${configuredPaperLabel})`}
                </span>
              </button>
              <a
                href={whatsAppShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="btn-send-whatsapp-1tap"
                onClick={() =>
                  showToast(
                    'success',
                    whatsAppPhone.trim()
                      ? `Opening WhatsApp for ${whatsAppPhone.trim()}`
                      : 'Opening WhatsApp — select a contact to send receipt'
                  )
                }
                className="h-11 px-3.5 rounded-lg bg-[#25D366] hover:bg-[#1FB859] text-white text-xs font-bold whitespace-nowrap inline-flex items-center justify-center gap-1.5 shadow-2xs transition-colors"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>Send on WhatsApp</span>
              </a>
              <button
                type="button"
                data-testid="btn-whatsapp-receipt"
                aria-expanded={whatsAppPanelOpen}
                title="Edit WhatsApp number or preview message"
                onClick={() => setWhatsAppPanelOpen((prev) => !prev)}
                className={`h-11 px-2.5 rounded-lg border text-xs font-semibold whitespace-nowrap flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                  whatsAppPanelOpen
                    ? 'bg-emerald-100 border-emerald-400 text-emerald-900'
                    : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-[#075E54]'
                }`}
              >
                <span>Edit #</span>
              </button>
              <button
                type="button"
                data-testid="btn-save-receipt-a4-pdf"
                onClick={handleSaveA4Pdf}
                className="h-11 px-3.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-800 whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#2563EB] shrink-0" />
                <span>Save PDF (A4)</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-11 px-4 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white font-display font-bold text-sm whitespace-nowrap cursor-pointer"
              >
                New Sale (Enter)
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Order Payment"
    >
      <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-4xl bg-white border-0 md:border border-slate-200 md:rounded-xl overflow-hidden shadow-2xl text-slate-900 md:max-h-[94vh] flex flex-col">
        {/* Header */}
        <div className="safe-top sticky top-0 z-10 px-4 py-3 md:px-6 md:py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 md:gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base md:text-lg font-bold text-slate-900 truncate">
              Multi-Tender Checkout Settlement
            </h2>
            <p className="hidden md:block text-xs text-slate-500">
              Supports full payment, split tenders, and partial payment with remaining balance on{' '}
              <strong className="text-slate-700">Credit / Udhar</strong>.
            </p>
          </div>

          <div className="flex items-center gap-2 md:gap-3 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={taxExempt}
              onClick={() => setTaxExempt(!taxExempt)}
              className={`h-10 md:h-9 px-2.5 md:px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 md:gap-2 transition-colors cursor-pointer ${
                taxExempt
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span className="whitespace-nowrap">Tax Exempt: {taxExempt ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close payment modal"
              className="w-10 h-10 md:w-9 md:h-9 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-4 md:p-6 grid grid-cols-1 md:grid-cols-12 gap-4 md:gap-6 overflow-y-auto flex-1 min-h-0">
          {/* Left: Tender Methods, Inline Customer Udhar Panel & Amount Entry */}
          <div className="md:col-span-7 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {enabledMethods.map((m) => {
                const Icon = getMethodIcon(m.code);
                const isCredit = m.code === 'credit';
                const isSelected = !splitMode && selectedMethod === m.code;
                return (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`payment-method-${m.code}`}
                    onClick={() => {
                      setSplitMode(false);
                      setSelectedMethod(m.code);
                      setValidationError(null);
                      if ((m.code === 'credit' || m.code === 'loyalty') && !effectiveCustomer) {
                        setShowCustomerPicker(true);
                      }
                    }}
                    aria-pressed={isSelected}
                    className={`h-12 px-2.5 rounded-lg border font-display text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      isSelected
                        ? isCredit
                          ? 'bg-amber-50 border-amber-500 text-amber-900 shadow-xs'
                          : 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8]'
                        : isCredit
                          ? 'bg-amber-50/40 border-amber-200 text-amber-800 hover:bg-amber-50'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{m.name}</span>
                  </button>
                );
              })}

              {/* Dedicated Split Payment Mode Toggle */}
              <button
                type="button"
                data-testid="payment-method-split"
                aria-pressed={splitMode}
                onClick={() => {
                  const nextMode = !splitMode;
                  setSplitMode(nextMode);
                  setValidationError(null);
                  if (nextMode && !splitCashInput && !splitDigitalInput && !splitUdharInput) {
                    setSplitCashInput(liveTotals.grandTotal.toFixed(2));
                  }
                }}
                className={`h-12 px-2.5 rounded-lg border font-display text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  splitMode
                    ? 'bg-indigo-50 border-indigo-600 text-indigo-800 shadow-xs'
                    : 'bg-indigo-50/40 border-indigo-200 text-indigo-700 hover:bg-indigo-50'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4 shrink-0" />
                <span className="truncate">Split Payment</span>
              </button>
            </div>

            {/* Credit / Udhar & Loyalty Customer Panel */}
            {(hasCreditIntent || selectedMethod === 'loyalty') && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Users className="w-4 h-4 text-amber-700 shrink-0" />
                    <span className="text-xs font-bold text-slate-900">
                      {hasCreditIntent ? 'Credit / Udhar Customer Account' : 'Loyalty Customer'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {effectiveCustomer && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowCustomerPicker((v) => !v);
                          setShowQuickAddCustomer(false);
                        }}
                        className="px-2.5 py-1 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        {showCustomerPicker ? 'Hide List' : 'Change'}
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="payment-new-customer-btn"
                      onClick={() => {
                        setShowCustomerPicker(true);
                        setShowQuickAddCustomer((v) => !v);
                        setValidationError(null);
                      }}
                      className="px-2.5 py-1 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{showQuickAddCustomer ? 'Pick Existing' : '+ New Customer'}</span>
                    </button>
                  </div>
                </div>

                {/* Attached Customer Summary */}
                {effectiveCustomer && !showCustomerPicker && (
                  <div className="bg-white border border-amber-200/80 rounded-lg px-3 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        {effectiveCustomer.name}{' '}
                        <span className="font-mono font-normal text-slate-500">
                          ({effectiveCustomer.code})
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {effectiveCustomer.phone || 'No phone'}
                        {effectiveCustomer.address ? ` · ${effectiveCustomer.address}` : ''}
                      </div>
                    </div>
                    {hasCreditIntent ? (
                      <div className="text-right shrink-0">
                        <div className="text-[11px] text-slate-500">
                          Current Udhar:{' '}
                          <span className="font-mono font-semibold text-amber-700">
                            {formatMoney(effectiveCustomer.creditBalance)}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-emerald-700 font-semibold">
                          Avail. {formatMoney(availableCreditRoom - alreadyAllocatedCredit)} /{' '}
                          {formatMoney(effectiveCustomer.creditLimit)}
                        </div>
                      </div>
                    ) : (
                      <div className="text-right shrink-0 font-mono text-xs text-emerald-700 font-semibold">
                        {effectiveCustomer.loyaltyPoints} pts (
                        {formatMoney(maxLoyaltyCashValue - alreadyAllocatedLoyalty)})
                      </div>
                    )}
                  </div>
                )}

                {/* Inline Customer Selection OR Quick-Add Customer Form */}
                {(!effectiveCustomer || showCustomerPicker) && (
                  <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2.5">
                    {showQuickAddCustomer ? (
                      <form onSubmit={handleQuickAddCustomer} className="space-y-2.5">
                        <div className="text-xs font-bold text-slate-800">
                          Add New Customer for Credit / Udhar
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Customer Name *
                            </label>
                            <input
                              type="text"
                              required
                              placeholder="e.g. Ali Khan"
                              value={newCustName}
                              onChange={(e) => setNewCustName(e.target.value)}
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Phone Number *
                            </label>
                            <input
                              type="text"
                              required
                              placeholder="e.g. 0300-5551234"
                              value={newCustPhone}
                              onChange={(e) => setNewCustPhone(e.target.value)}
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Address / Area
                            </label>
                            <input
                              type="text"
                              placeholder="Street / Shop address"
                              value={newCustAddress}
                              onChange={(e) => setNewCustAddress(e.target.value)}
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Udhar Credit Limit (PKR)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="10"
                              value={newCustLimit}
                              onChange={(e) => setNewCustLimit(e.target.value)}
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setShowQuickAddCustomer(false)}
                            className="h-8 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={savingCustomer}
                            className="h-8 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
                          >
                            {savingCustomer ? 'Saving...' : 'Save & Attach Customer'}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={customerSearch}
                            onChange={(e) => setCustomerSearch(e.target.value)}
                            placeholder="Search customer by name, phone, or code..."
                            className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-[#2563EB]"
                          />
                        </div>
                        <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-lg">
                          {filteredCustomers.length === 0 ? (
                            <div className="p-3 text-center text-xs text-slate-500">
                              No matching customer found. Click <strong>+ New Customer</strong> above to create one.
                            </div>
                          ) : (
                            filteredCustomers.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => handleSelectCustomerInline(c)}
                                className="w-full px-3 py-2 text-left hover:bg-blue-50/70 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 truncate">
                                    {c.name}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {c.phone || c.code}
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className="text-[11px] font-mono font-semibold text-amber-700">
                                    Due {formatMoney(c.creditBalance)}
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-400">
                                    Limit {formatMoney(c.creditLimit)}
                                  </div>
                                </div>
                              </button>
                            ))
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Promised Payment Date & Note for Credit / Udhar */}
                {hasCreditIntent && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <label
                        htmlFor="udhar-promise-date"
                        className="flex items-center gap-1 text-[11px] font-semibold text-slate-700 mb-1"
                      >
                        <CalendarClock className="w-3.5 h-3.5 text-amber-700" />
                        <span>Promised Payment Date</span>
                      </label>
                      <input
                        id="udhar-promise-date"
                        type="date"
                        value={promiseDate}
                        onChange={(e) => setPromiseDate(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="udhar-promise-note"
                        className="block text-[11px] font-semibold text-slate-700 mb-1"
                      >
                        Promise / Udhar Note
                      </label>
                      <input
                        id="udhar-promise-note"
                        type="text"
                        placeholder="e.g. Promised to pay by Friday"
                        value={promiseNote}
                        onChange={(e) => setPromiseNote(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {splitMode ? (
              <div
                data-testid="split-payment-panel"
                className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Split Payment Breakdown
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Combine Cash, Digital (EasyPaisa / JazzCash / Bank / Card), and Udhar.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSplitCashInput('');
                      setSplitDigitalInput('');
                      setSplitUdharInput('');
                      setValidationError(null);
                    }}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 underline underline-offset-2 cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>

                {/* Cash Split */}
                <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="split-cash-input"
                      className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                    >
                      <Banknote className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Cash (PKR)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleFillSplitRemaining('cash')}
                      className="text-[11px] font-semibold text-[#2563EB] hover:underline cursor-pointer"
                    >
                      Fill Remaining
                    </button>
                  </div>
                  <input
                    id="split-cash-input"
                    data-testid="split-cash-input"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={splitCashInput}
                    onChange={(e) => {
                      setSplitCashInput(e.target.value);
                      setValidationError(null);
                    }}
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-300 font-mono tabular-nums text-base font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                {/* Digital Split (EasyPaisa/JazzCash, Bank, Card) */}
                <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="split-digital-input"
                      className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                    >
                      <Smartphone className="w-3.5 h-3.5 text-[#2563EB]" />
                      <span>Digital Payment (PKR)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleFillSplitRemaining('digital')}
                      className="text-[11px] font-semibold text-[#2563EB] hover:underline cursor-pointer"
                    >
                      Fill Remaining
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'easypaisa_jazzcash', label: 'EasyPaisa / JazzCash' },
                        { id: 'bank', label: 'Bank Transfer' },
                        { id: 'card', label: 'Card' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSplitDigitalMethod(opt.id)}
                        className={`h-8 px-2 rounded-md border text-[11px] font-semibold truncate cursor-pointer transition-colors ${
                          splitDigitalMethod === opt.id
                            ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8]'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <input
                    id="split-digital-input"
                    data-testid="split-digital-input"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={splitDigitalInput}
                    onChange={(e) => {
                      setSplitDigitalInput(e.target.value);
                      setValidationError(null);
                    }}
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-300 font-mono tabular-nums text-base font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                {/* Udhar Split */}
                <div className="bg-white border border-amber-200 rounded-lg p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="split-udhar-input"
                      className="text-xs font-semibold text-amber-900 flex items-center gap-1.5"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-amber-700" />
                      <span>Udhar / Credit (PKR)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleFillSplitRemaining('udhar')}
                      className="text-[11px] font-semibold text-amber-700 hover:underline cursor-pointer"
                    >
                      Put Remaining on Udhar
                    </button>
                  </div>
                  <input
                    id="split-udhar-input"
                    data-testid="split-udhar-input"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={splitUdharInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSplitUdharInput(val);
                      setValidationError(null);
                      if ((Number.parseFloat(val) || 0) > 0 && !effectiveCustomer) {
                        setShowCustomerPicker(true);
                      }
                    }}
                    className="w-full h-10 px-3 rounded-lg bg-amber-50/40 border border-amber-300 font-mono tabular-nums text-base font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-amber-500"
                  />
                  {splitNeedsCustomer && (
                    <div className="text-[11px] font-semibold text-amber-800">
                      Select or add a customer above to record the Udhar portion.
                    </div>
                  )}
                </div>

                {/* Live Split Validation Bar */}
                <div
                  className={`rounded-lg px-3 py-2 border flex flex-wrap items-center justify-between gap-2 text-xs font-semibold ${
                    splitIsExactMatch
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                      : splitRemaining < -0.01
                        ? 'bg-red-50 border-red-200 text-red-700'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  <span>
                    Total Paid:{' '}
                    <span className="font-mono tabular-nums font-bold">
                      {formatMoney(splitTotalAllocated)}
                    </span>
                  </span>
                  <span>
                    {splitIsExactMatch
                      ? 'Matched Grand Total — Ready to Complete Sale'
                      : splitRemaining > 0
                        ? `Remaining: ${formatMoney(splitRemaining)}`
                        : `Over by: ${formatMoney(Math.abs(splitRemaining))}`}
                  </span>
                </div>
              </div>
            ) : (
              <>
                <form onSubmit={handleAddCurrentTender} className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="payment-tender-input"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Tender Amount (PKR) -{' '}
                      <span className="text-[#2563EB]">
                        {enabledMethods.find((m) => m.code === selectedMethod)?.name ?? selectedMethod}
                      </span>
                    </label>
                    {summary.remainingDue > 0 && selectedMethod !== 'credit' && (
                      <button
                        type="button"
                        onClick={handlePutRemainingOnUdhar}
                        className="text-[11px] font-semibold text-amber-700 hover:text-amber-900 underline underline-offset-2 cursor-pointer"
                      >
                        Put Remaining ({formatMoney(summary.remainingDue)}) on Credit / Udhar
                      </button>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      id="payment-tender-input"
                      type="number"
                      step="0.01"
                      min="0"
                      value={tenderInput}
                      onChange={(e) => setTenderInput(e.target.value)}
                      className="flex-1 h-12 px-4 rounded-lg bg-white border border-slate-300 font-mono tabular-nums text-xl font-bold text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                    <button
                      type="submit"
                      className="h-12 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-xs font-semibold text-slate-800 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add Split</span>
                    </button>
                  </div>
                </form>

                <div>
                  <div className="text-xs font-medium text-slate-500 mb-2">
                    Quick Banknotes &amp; Exact Settlement
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => addPaymentSplit(selectedMethod, summary.remainingDue)}
                      disabled={summary.remainingDue <= 0}
                      className="h-10 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 disabled:opacity-40 border border-[#2563EB]/30 font-mono tabular-nums text-xs font-semibold text-[#1D4ED8] cursor-pointer"
                    >
                      Exact {formatMoney(summary.remainingDue)}
                    </button>
                    {[100, 500, 1000, 2000, 5000].map((bill) => (
                      <button
                        key={bill}
                        type="button"
                        onClick={() => handleQuickCash(bill)}
                        className="h-10 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 font-mono tabular-nums text-xs font-semibold text-slate-900 cursor-pointer"
                      >
                        Rs. {bill.toLocaleString('en-PK')}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {validationError && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium"
              >
                {validationError}
              </div>
            )}
          </div>

          {/* Right: Live Settlement Summary & Applied Splits */}
          <div className="md:col-span-5 bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-col justify-between space-y-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Subtotal / Tax</span>
                <span className="font-mono tabular-nums text-slate-800 font-medium">
                  {formatMoney(liveTotals.subtotalAfterItemDiscounts - liveTotals.cartDiscountAmount)}{' '}
                  + {formatMoney(liveTotals.taxTotal)}
                </span>
              </div>
              {liveTotals.totalSavings > 0 && (
                <div className="flex items-center justify-between text-xs text-emerald-700 font-medium">
                  <span>MRP & Promo Savings</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {formatMoney(liveTotals.totalSavings)}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Grand Total</span>
                <span
                  data-testid="payment-grand-total"
                  className="font-mono tabular-nums text-2xl font-extrabold text-slate-900"
                >
                  {formatMoney(liveTotals.grandTotal)}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-600">
                  {splitMode ? 'Total Paid (Cash + Digital)' : 'Cash / Card Paid Now'}
                </span>
                <span className="font-mono tabular-nums font-semibold text-emerald-700">
                  {formatMoney(
                    splitMode
                      ? roundMoney(splitCashAmt + splitDigitalAmt)
                      : roundMoney(summary.totalPaid - alreadyAllocatedCredit)
                  )}
                </span>
              </div>
              {alreadyAllocatedCredit > 0.005 && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-amber-800 font-medium">On Credit / Udhar</span>
                  <span className="font-mono tabular-nums font-bold text-amber-700">
                    {formatMoney(alreadyAllocatedCredit)}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  {splitMode
                    ? splitRemaining < -0.01
                      ? 'Over-Allocated'
                      : 'Remaining'
                    : summary.changeDue > 0
                      ? 'Change Due'
                      : 'Remaining to Allocate'}
                </span>
                <span
                  className={`font-mono tabular-nums text-lg font-bold ${
                    splitMode
                      ? splitIsExactMatch
                        ? 'text-emerald-700'
                        : splitRemaining < -0.01
                          ? 'text-red-600'
                          : 'text-amber-600'
                      : summary.changeDue > 0
                        ? 'text-emerald-700'
                        : summary.remainingDue > 0
                          ? 'text-amber-600'
                          : 'text-emerald-700'
                  }`}
                >
                  {splitMode
                    ? formatMoney(Math.abs(splitRemaining))
                    : summary.changeDue > 0
                      ? formatMoney(summary.changeDue)
                      : formatMoney(summary.remainingDue)}
                </span>
              </div>

              {splitMode ? (
                <div className="pt-2 border-t border-slate-200 space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500">Split Preview</div>
                  {splitCashAmt > 0.005 && (
                    <div className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded border bg-white border-slate-200 text-slate-800">
                      <span className="font-medium">Cash (Drawer)</span>
                      <span className="font-mono tabular-nums font-semibold">
                        {formatMoney(splitCashAmt)}
                      </span>
                    </div>
                  )}
                  {splitDigitalAmt > 0.005 && (
                    <div className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded border bg-white border-slate-200 text-slate-800">
                      <span className="font-medium">
                        {splitDigitalMethod === 'card'
                          ? 'Card'
                          : splitDigitalMethod === 'bank'
                            ? 'Bank Transfer'
                            : 'EasyPaisa / JazzCash'}
                      </span>
                      <span className="font-mono tabular-nums font-semibold">
                        {formatMoney(splitDigitalAmt)}
                      </span>
                    </div>
                  )}
                  {splitUdharAmt > 0.005 && (
                    <div className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded border bg-amber-50 border-amber-200 text-amber-900">
                      <span className="font-medium">
                        Udhar{effectiveCustomer ? ` (${effectiveCustomer.name})` : ''}
                      </span>
                      <span className="font-mono tabular-nums font-semibold">
                        {formatMoney(splitUdharAmt)}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                payments.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 space-y-1.5 max-h-40 overflow-y-auto">
                    <div className="text-[11px] font-semibold text-slate-500">Applied Splits</div>
                    {payments.map((p) => (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between text-xs px-2.5 py-1.5 rounded border ${
                          p.method === 'credit'
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-white border-slate-200 text-slate-800'
                        }`}
                      >
                        <span className="truncate pr-2 font-medium">{p.label || p.method}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono tabular-nums font-semibold">
                            {formatMoney(p.amount)}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${p.label || p.method} tender`}
                            onClick={() => setPayments((prev) => prev.filter((x) => x.id !== p.id))}
                            className="text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>

            <div className="hidden md:block space-y-2">
              {!splitMode && summary.remainingDue > 0 && payments.length > 0 && (
                <button
                  type="button"
                  onClick={handlePutRemainingOnUdhar}
                  className="w-full h-10 rounded-lg bg-amber-100 hover:bg-amber-200/80 border border-amber-300 text-amber-900 font-display font-semibold text-xs cursor-pointer transition-colors"
                >
                  Put Remaining {formatMoney(summary.remainingDue)} on Credit / Udhar
                </button>
              )}

              <button
                type="button"
                disabled={!canFinalizeNow || submitting}
                onClick={() => void handleFinalize()}
                className="w-full h-12 rounded-lg bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-45 disabled:cursor-not-allowed text-white font-display font-bold text-sm cursor-pointer transition-colors shadow-sm"
              >
                {submitting
                  ? 'Committing Transaction...'
                  : splitMode
                    ? 'Complete Split Sale'
                    : hasCreditIntent
                      ? 'Confirm & Save Udhar Sale'
                      : 'Complete Sale'}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Sticky Bottom Settlement Bar (< md) */}
        <div className="md:hidden sticky bottom-0 z-10 shrink-0 bg-white border-t border-slate-200 px-4 pt-2.5 pb-safe space-y-2 shadow-[0_-4px_16px_rgba(15,23,42,0.06)]">
          {!splitMode && summary.remainingDue > 0 && payments.length > 0 && (
            <button
              type="button"
              onClick={handlePutRemainingOnUdhar}
              className="w-full h-11 rounded-lg bg-amber-100 active:bg-amber-200 border border-amber-300 text-amber-900 font-display font-semibold text-xs cursor-pointer"
            >
              Put Remaining {formatMoney(summary.remainingDue)} on Credit / Udhar
            </button>
          )}
          <button
            type="button"
            disabled={!canFinalizeNow || submitting}
            onClick={() => void handleFinalize()}
            className="w-full min-h-[50px] rounded-xl bg-[#16A34A] active:bg-[#15803D] disabled:opacity-45 text-white font-display font-bold text-sm cursor-pointer shadow-sm"
          >
            {submitting
              ? 'Committing Transaction...'
              : splitMode
                ? `Complete Split Sale · ${formatMoney(liveTotals.grandTotal)}`
                : hasCreditIntent
                  ? `Confirm & Save Udhar Sale · ${formatMoney(liveTotals.grandTotal)}`
                  : `Complete Sale · ${formatMoney(liveTotals.grandTotal)}`}
          </button>
        </div>
      </div>
    </div>
  );
};
