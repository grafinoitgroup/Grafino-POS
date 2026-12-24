import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  Building2,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Cpu,
  Database,
  Edit3,
  Eye,
  EyeOff,
  Flame,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import {
  deleteShopFromMaster,
  getTrialDaysRemaining,
  isShopTrialExpired,
  parseClientFirebaseConfigJson,
  removeDeviceFromShop,
  testClientFirebaseConnection,
} from '../../lib/firebase';
import type {
  AIConfig,
  AIModelId,
  ClientFirebaseConfig,
  LicenseStatus,
  StoreTenant,
} from '../../types/pos';
import {
  AI_DISPLAY_NAME,
  AI_MODEL_OPTIONS,
  getAIQuotaStatus,
  getCurrentQuotaMonth,
  normalizeAIConfig,
} from '../../utils/aiImportEngine';
import { getStoreQuotaUsage } from '../../utils/posEngine';
import { IncreaseAIQuotaModal } from '../modals/IncreaseAIQuotaModal';

const SHOP_CODE_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function generateSecureShopCode(existingStores: StoreTenant[]): string {
  const used = new Set(
    existingStores.map((s) => (s.shopCode || s.code || '').trim().toUpperCase())
  );
  const maxUnbiasedByte = 256 - (256 % SHOP_CODE_CHARSET.length); // 252

  const randomSegment = (length: number): string => {
    const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
    let out = '';
    while (out.length < length) {
      if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
        const buf = new Uint8Array(length * 2);
        cryptoObj.getRandomValues(buf);
        for (let i = 0; i < buf.length && out.length < length; i++) {
          if (buf[i] < maxUnbiasedByte) {
            out += SHOP_CODE_CHARSET[buf[i] % SHOP_CODE_CHARSET.length];
          }
        }
      } else {
        out += SHOP_CODE_CHARSET[Math.floor(Math.random() * SHOP_CODE_CHARSET.length)];
      }
    }
    return out;
  };

  for (let attempt = 0; attempt < 32; attempt++) {
    const candidate = `GRF-${randomSegment(4)}-${randomSegment(4)}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  return `GRF-${randomSegment(4)}-${randomSegment(4)}`;
}

const LICENSE_STATUS_OPTIONS: Array<{ value: LicenseStatus; label: string }> = [
  { value: 'active', label: 'Active' },
  { value: 'trial', label: 'Trial' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'expired', label: 'Expired' },
];

function getLicenseBadgeStyle(status: LicenseStatus): { dot: string; text: string; label: string } {
  switch (status) {
    case 'trial':
      return { dot: 'bg-blue-500', text: 'text-blue-700', label: 'Trial' };
    case 'suspended':
      return { dot: 'bg-red-500', text: 'text-red-600', label: 'Suspended' };
    case 'expired':
      return { dot: 'bg-amber-500', text: 'text-amber-700', label: 'Expired' };
    case 'active':
    default:
      return { dot: 'bg-emerald-500', text: 'text-emerald-700', label: 'Active' };
  }
}

interface ShopPlanPreset {
  name: string;
  badge: string;
  maxOwners: number;
  maxCashiers: number;
  maxDevices: number;
  maxStorageMB: number;
}

const SHOP_PLAN_PRESETS: ShopPlanPreset[] = [
  {
    name: 'Starter',
    badge: '0.5 GB',
    maxOwners: 1,
    maxCashiers: 2,
    maxDevices: 3,
    maxStorageMB: 500,
  },
  {
    name: 'Business',
    badge: '0.8 GB',
    maxOwners: 2,
    maxCashiers: 5,
    maxDevices: 6,
    maxStorageMB: 800,
  },
  {
    name: 'Full Spark',
    badge: '1 GB',
    maxOwners: 3,
    maxCashiers: 10,
    maxDevices: 10,
    maxStorageMB: 1024,
  },
];

function matchShopPlanName(
  maxOwners: number,
  maxCashiers: number,
  maxDevices: number,
  maxStorageMB: number
): string {
  const matched = SHOP_PLAN_PRESETS.find(
    (p) =>
      p.maxOwners === maxOwners &&
      p.maxCashiers === maxCashiers &&
      p.maxDevices === maxDevices &&
      p.maxStorageMB === maxStorageMB
  );
  return matched ? matched.name : 'Custom';
}

export const SuperAdminView: React.FC = () => {
  const {
    stores,
    allBranches,
    allStaff,
    adminEmail,
    masterProjectId,
    licenseLogs,
    createStoreWithOwner,
    toggleStoreStatus,
    updateStoreLicenseAndFirebase,
    resetStoreAIMonthlyUsage,
    manageShopDevice,
    enterStoreAsSuperAdmin,
    logoutCompletely,
    showToast,
  } = usePOS();

  // Create Store Form State
  const [storeName, setStoreName] = useState('');
  const [storeCode, setStoreCode] = useState(() => generateSecureShopCode(stores));
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerPin, setOwnerPin] = useState('1234');
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus>('active');
  const [trialExpiryDate, setTrialExpiryDate] = useState<string>('');
  const [supportWhatsApp, setSupportWhatsApp] = useState<string>('+923001234567');
  const [planName, setPlanName] = useState<string>('Starter');
  const [maxBranches, setMaxBranches] = useState<number>(3);
  const [maxOwners, setMaxOwners] = useState<number>(1);
  const [maxCashiers, setMaxCashiers] = useState<number>(2);
  const [maxDevices, setMaxDevices] = useState<number>(3);
  const [maxStorageMB, setMaxStorageMB] = useState<number>(500);
  const [clientConfigText, setClientConfigText] = useState('');
  const [testingCreateConn, setTestingCreateConn] = useState(false);
  const [createConnStatus, setCreateConnStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{
    storeName: string;
    shopCode: string;
    ownerEmail: string;
    ownerPassword: string;
    maxBranches: number;
    maxCashiers: number;
    maxDevices: number;
    clientProjectId?: string;
  } | null>(null);

  // Reveal Password State per Store
  const [revealedStoreIds, setRevealedStoreIds] = useState<Record<string, boolean>>({});

  // Edit Shop, Licensing, Client Firebase & Devices Modal State
  const [editingStoreId, setEditingStoreId] = useState<string | null>(null);
  const editingStore = useMemo(
    () => (editingStoreId ? stores.find((s) => s.id === editingStoreId) ?? null : null),
    [editingStoreId, stores]
  );
  const [editOwnerName, setEditOwnerName] = useState('');
  const [editOwnerEmail, setEditOwnerEmail] = useState('');
  const [editOwnerPassword, setEditOwnerPassword] = useState('');
  const [editLicenseStatus, setEditLicenseStatus] = useState<LicenseStatus>('active');
  const [editTrialExpiryDate, setEditTrialExpiryDate] = useState<string>('');
  const [editSupportWhatsApp, setEditSupportWhatsApp] = useState<string>('+923001234567');
  const [editPlanName, setEditPlanName] = useState<string>('Starter');
  const [editMaxBranches, setEditMaxBranches] = useState<number>(3);
  const [editMaxOwners, setEditMaxOwners] = useState<number>(1);
  const [editMaxCashiers, setEditMaxCashiers] = useState<number>(2);
  const [editMaxDevices, setEditMaxDevices] = useState<number>(3);
  const [editMaxStorageMB, setEditMaxStorageMB] = useState<number>(500);
  const [focusQuotasOnOpen, setFocusQuotasOnOpen] = useState(false);
  const editQuotasSectionRef = useRef<HTMLDivElement | null>(null);
  const [editClientConfigText, setEditClientConfigText] = useState('');
  const [testingEditConn, setTestingEditConn] = useState(false);
  const [editConnStatus, setEditConnStatus] = useState<{ ok: boolean; message: string } | null>(
    null
  );
  const [editFormError, setEditFormError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Grafino AI 2.0 Edit State + Increase Quota Modal State
  const [editAIEnabled, setEditAIEnabled] = useState<boolean>(false);
  const [editAIApiKey, setEditAIApiKey] = useState<string>('');
  const [editAIModel, setEditAIModel] = useState<AIModelId>('gemini-3.5-flash-lite');
  const [editAIAllowOverride, setEditAIAllowOverride] = useState<boolean>(false);
  const [editAIMonthlyCredits, setEditAIMonthlyCredits] = useState<number>(100);
  const [editAICreditsPerAction, setEditAICreditsPerAction] = useState<number>(5);
  const [resettingAIUsage, setResettingAIUsage] = useState<boolean>(false);
  const [quotaModalStoreId, setQuotaModalStoreId] = useState<string | null>(null);
  const quotaModalStore = useMemo(
    () => (quotaModalStoreId ? stores.find((s) => s.id === quotaModalStoreId) ?? null : null),
    [quotaModalStoreId, stores]
  );

  // Delete Shop Confirmation Modal State
  const [deletingStore, setDeletingStore] = useState<StoreTenant | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deletingShop, setDeletingShop] = useState(false);
  const [deleteShopError, setDeleteShopError] = useState<string | null>(null);

  // Quick Kick / Remove Device Confirmation State
  const [confirmKickDeviceId, setConfirmKickDeviceId] = useState<string | null>(null);
  const [kickingDeviceId, setKickingDeviceId] = useState<string | null>(null);

  // Keep auto-generated code unique when stores list loads from Master DB
  useEffect(() => {
    setStoreCode((prev) => {
      const taken = stores.some(
        (s) => (s.shopCode || s.code).toUpperCase() === prev.trim().toUpperCase()
      );
      return !prev.trim() || taken ? generateSecureShopCode(stores) : prev;
    });
  }, [stores]);

  useEffect(() => {
    if (!editingStoreId || !focusQuotasOnOpen) return;
    const timer = window.setTimeout(() => {
      editQuotasSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setFocusQuotasOnOpen(false);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [editingStoreId, focusQuotasOnOpen]);

  const parsedCreateConfig = useMemo(() => {
    if (!clientConfigText.trim()) return null;
    return parseClientFirebaseConfigJson(clientConfigText);
  }, [clientConfigText]);

  const parsedEditConfig = useMemo(() => {
    if (!editClientConfigText.trim()) return null;
    return parseClientFirebaseConfigJson(editClientConfigText);
  }, [editClientConfigText]);

  const stats = useMemo(() => {
    const activeStores = stores.filter((s) => {
      const lic = s.licenseStatus || (s.status === 'active' ? 'active' : 'suspended');
      return lic === 'active' || lic === 'trial';
    }).length;
    const connectedClientDbs = stores.filter((s) => Boolean(s.clientFirebaseConfig?.projectId)).length;
    const totalRegisteredDevices = stores.reduce(
      (sum, s) => sum + (s.registeredDevices?.filter((d) => !d.blocked).length ?? 0),
      0
    );
    const totalDeviceQuota = stores.reduce(
      (sum, s) => sum + (s.maxDevices || Math.max(1, s.maxCashiers || 1)),
      0
    );
    return {
      totalStores: stores.length,
      activeStores,
      connectedClientDbs,
      totalRegisteredDevices,
      totalDeviceQuota,
    };
  }, [stores]);

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      showToast('info', `Copied Shop Code "${code}" to clipboard`);
      window.setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 2000);
    } catch {
      showToast('info', `Shop Code: ${code}`);
    }
  };

  const handleTestCreateConnection = async () => {
    setCreateConnStatus(null);
    const parsed = parseClientFirebaseConfigJson(clientConfigText);
    if (!parsed.ok || !parsed.config) {
      setCreateConnStatus({ ok: false, message: parsed.error || 'Invalid Firebase config JSON.' });
      return;
    }
    setTestingCreateConn(true);
    try {
      const res = await testClientFirebaseConnection(parsed.config);
      setCreateConnStatus(res);
    } finally {
      setTestingCreateConn(false);
    }
  };

  const handleTestEditConnection = async () => {
    setEditConnStatus(null);
    const parsed = parseClientFirebaseConfigJson(editClientConfigText);
    if (!parsed.ok || !parsed.config) {
      setEditConnStatus({ ok: false, message: parsed.error || 'Invalid Firebase config JSON.' });
      return;
    }
    setTestingEditConn(true);
    try {
      const res = await testClientFirebaseConnection(parsed.config);
      setEditConnStatus(res);
    } finally {
      setTestingEditConn(false);
    }
  };

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setCreatedBanner(null);

    let clientFirebaseConfig: ClientFirebaseConfig | null = null;
    if (clientConfigText.trim()) {
      const parsed = parseClientFirebaseConfigJson(clientConfigText);
      if (!parsed.ok || !parsed.config) {
        setFormError(parsed.error || 'Client Firebase Config JSON is invalid.');
        return;
      }
      clientFirebaseConfig = parsed.config;
    }

    setCreating(true);
    try {
      const result = await createStoreWithOwner({
        name: storeName,
        code: storeCode,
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
        licenseStatus,
        ...(licenseStatus === 'trial' && trialExpiryDate
          ? { trialEndsAt: new Date(`${trialExpiryDate}T23:59:59.999`).toISOString() }
          : {}),
        supportWhatsApp: supportWhatsApp.trim() || '+923001234567',
        clientFirebaseConfig,
      });
      if (!result.ok) {
        setFormError(result.error ?? 'Could not create store.');
      } else {
        const finalCode = result.store?.shopCode || result.store?.code || storeCode;
        setCreatedBanner({
          storeName: result.store?.name ?? storeName,
          shopCode: finalCode,
          ownerEmail: result.owner?.email ?? ownerEmail,
          ownerPassword: ownerPassword.trim(),
          maxBranches: result.store?.maxBranches ?? maxBranches,
          maxCashiers: result.store?.maxCashiers ?? maxCashiers,
          maxDevices: result.store?.maxDevices ?? maxDevices,
          clientProjectId: clientFirebaseConfig?.projectId,
        });
        setStoreName('');
        setStoreCode(generateSecureShopCode([...stores, ...(result.store ? [result.store] : [])]));
        setAddress('');
        setPhone('');
        setTaxNumber('');
        setOwnerName('');
        setOwnerEmail('');
        setOwnerPassword('');
        setOwnerPin('1234');
        setLicenseStatus('active');
        setTrialExpiryDate('');
        setSupportWhatsApp('+923001234567');
        setPlanName('Starter');
        setMaxBranches(3);
        setMaxOwners(1);
        setMaxCashiers(2);
        setMaxDevices(3);
        setMaxStorageMB(500);
        setClientConfigText('');
        setCreateConnStatus(null);
      }
    } finally {
      setCreating(false);
    }
  };

  const openEditStore = (store: StoreTenant, scrollToQuotas = false) => {
    const ownerAccount = allStaff.find((u) => u.storeId === store.id && u.role === 'owner');
    const resolvedOwners = Math.max(1, store.maxOwners ?? 1);
    const resolvedCashiers = Math.max(0, store.maxCashiers ?? 2);
    const resolvedDevices = Math.max(1, store.maxDevices ?? 3);
    const resolvedStorageMB = Math.max(1, store.maxStorageMB ?? 500);
    setEditingStoreId(store.id);
    setFocusQuotasOnOpen(scrollToQuotas);
    setEditOwnerName(ownerAccount?.name ?? store.ownerName);
    setEditOwnerEmail(ownerAccount?.email ?? store.ownerEmail);
    setEditOwnerPassword(ownerAccount?.password ?? '');
    setEditLicenseStatus(
      store.licenseStatus || (store.status === 'active' ? 'active' : 'suspended')
    );
    setEditTrialExpiryDate(
      store.trialEndsAt ? store.trialEndsAt.slice(0, 10) : ''
    );
    setEditSupportWhatsApp(store.supportWhatsApp || '+923001234567');
    setEditPlanName(
      store.planName?.trim() ||
        matchShopPlanName(resolvedOwners, resolvedCashiers, resolvedDevices, resolvedStorageMB)
    );
    setEditMaxBranches(store.maxBranches || 1);
    setEditMaxOwners(resolvedOwners);
    setEditMaxCashiers(resolvedCashiers);
    setEditMaxDevices(resolvedDevices);
    setEditMaxStorageMB(resolvedStorageMB);
    setEditClientConfigText(
      store.clientFirebaseConfig ? JSON.stringify(store.clientFirebaseConfig, null, 2) : ''
    );
    const ai = normalizeAIConfig(store.aiConfig);
    setEditAIEnabled(ai.enabled);
    setEditAIApiKey(ai.apiKey);
    setEditAIModel(ai.model);
    setEditAIAllowOverride(ai.allowOwnerOverride);
    setEditAIMonthlyCredits(ai.monthlyCredits);
    setEditAICreditsPerAction(ai.creditsPerAction);
    setEditConnStatus(null);
    setEditFormError(null);
    setConfirmKickDeviceId(null);
  };

  const handleSaveEditStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStore || !editOwnerName.trim() || !editOwnerEmail.trim()) return;
    setEditFormError(null);

    let nextClientConfig: ClientFirebaseConfig | null = null;
    if (editClientConfigText.trim()) {
      const parsed = parseClientFirebaseConfigJson(editClientConfigText);
      if (!parsed.ok || !parsed.config) {
        setEditFormError(parsed.error || 'Client Firebase Config JSON is invalid.');
        return;
      }
      nextClientConfig = parsed.config;
    }

    const existingAI = normalizeAIConfig(editingStore.aiConfig);
    const nextAIConfig: AIConfig = {
      ...existingAI,
      enabled: editAIEnabled,
      aiDisplayName: AI_DISPLAY_NAME,
      apiKey: editAIApiKey.trim(),
      model: editAIModel,
      allowOwnerOverride: editAIAllowOverride,
      monthlyCredits: Math.max(0, Math.floor(Number(editAIMonthlyCredits) || 0)),
      creditsPerAction: Math.max(1, Math.floor(Number(editAICreditsPerAction) || 5)),
      quotaResetMonth: existingAI.quotaResetMonth || getCurrentQuotaMonth(),
    };

    setSavingEdit(true);
    try {
      await updateStoreLicenseAndFirebase(editingStore.id, {
        ownerName: editOwnerName,
        ownerEmail: editOwnerEmail,
        ownerPassword: editOwnerPassword || undefined,
        licenseStatus: editLicenseStatus,
        trialEndsAt:
          editLicenseStatus === 'trial' && editTrialExpiryDate
            ? new Date(`${editTrialExpiryDate}T23:59:59.999`).toISOString()
            : editLicenseStatus === 'active'
            ? null
            : undefined,
        supportWhatsApp: editSupportWhatsApp.trim() || '+923001234567',
        planName: editPlanName,
        maxBranches: editMaxBranches,
        maxOwners: editMaxOwners,
        maxCashiers: editMaxCashiers,
        maxDevices: editMaxDevices,
        maxStorageMB: editMaxStorageMB,
        clientFirebaseConfig: nextClientConfig,
        aiConfig: nextAIConfig,
      });
      setEditingStoreId(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleResetEditAIUsage = async () => {
    if (!editingStore) return;
    setResettingAIUsage(true);
    try {
      await resetStoreAIMonthlyUsage(editingStore.id);
    } finally {
      setResettingAIUsage(false);
    }
  };

  const openDeleteShopModal = (store: StoreTenant) => {
    setDeletingStore(store);
    setDeleteConfirmInput('');
    setDeleteShopError(null);
  };

  const handleConfirmDeleteShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletingStore) return;
    const targetCode = (deletingStore.shopCode || deletingStore.code).trim().toUpperCase();
    if (deleteConfirmInput.trim() !== targetCode) {
      setDeleteShopError(`Please type the exact Shop Code "${targetCode}" to confirm.`);
      return;
    }

    setDeletingShop(true);
    setDeleteShopError(null);
    try {
      await deleteShopFromMaster(targetCode, deletingStore.name, adminEmail || 'SuperAdmin');
      if (editingStoreId === deletingStore.id) {
        setEditingStoreId(null);
      }
      if (quotaModalStoreId === deletingStore.id) {
        setQuotaModalStoreId(null);
      }
      const deletedName = deletingStore.name;
      setDeletingStore(null);
      setDeleteConfirmInput('');
      showToast(
        'success',
        `Shop "${deletedName}" (${targetCode}) permanently deleted and unbound from all terminals.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete shop from Master DB.';
      setDeleteShopError(msg);
      showToast('error', `Could not delete shop "${targetCode}": ${msg}`);
    } finally {
      setDeletingShop(false);
    }
  };

  const handleConfirmKickDevice = async (shopCode: string, deviceId: string) => {
    setKickingDeviceId(deviceId);
    try {
      await removeDeviceFromShop(shopCode, deviceId, adminEmail || 'SuperAdmin');
      setConfirmKickDeviceId(null);
      showToast('success', 'Device removed and logged out');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to remove device.';
      showToast('error', `Could not remove device ${deviceId}: ${msg}`);
    } finally {
      setKickingDeviceId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-[#0F172A] flex flex-col">
      {/* Top Bar */}
      <header className="min-h-16 lg:h-16 bg-white border-b border-slate-200 px-3 sm:px-4 lg:px-6 py-2 lg:py-0 flex flex-wrap items-center justify-between gap-2 sticky top-0 z-20">
        <div className="flex items-center gap-2.5 lg:gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shadow-sm shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-display font-bold text-base lg:text-lg text-slate-900 tracking-tight">
                Grafino POS
              </span>
              <span className="text-slate-300">·</span>
              <span className="text-xs lg:text-sm font-semibold text-[#2563EB]">
                Super Admin Licensing Console
              </span>
            </div>
            <p className="text-xs text-slate-500 hidden sm:block">
              Firebase POS Control Plane · Master DB stores licensing only, each shop owns its
              operational Firebase
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 lg:gap-3 shrink-0">
          <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-xs font-medium text-blue-800">
            <Database className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>Master DB:</span>
            <span className="font-mono font-bold">{masterProjectId}</span>
          </div>
          <div className="hidden sm:block text-right">
            <div className="text-xs font-semibold text-slate-800">Platform Super Admin</div>
            <div className="text-[11px] text-slate-500">
              {adminEmail ?? 'fkid.hnd11@gmail.com'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void logoutCompletely()}
            className="h-9 px-3 lg:px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-4 lg:px-5 py-4 lg:py-6 space-y-5 lg:space-y-6">
        {/* KPI Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Registered Shops</span>
              <Building2 className="w-4 h-4 text-[#2563EB]" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
              {stats.totalStores}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Stored in Master DB shops/</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Active / Trial Licenses</span>
              <Store className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-emerald-700 tabular-nums">
              {stats.activeStores}{' '}
              <span className="text-sm font-medium text-slate-400">/ {stats.totalStores}</span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Authorized for POS operations</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Client Firebase Projects</span>
              <Flame className="w-4 h-4 text-amber-500" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
              {stats.connectedClientDbs}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              BYOF isolated operational databases
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Registered Terminals</span>
              <Laptop className="w-4 h-4 text-[#2563EB]" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
              {stats.totalRegisteredDevices}{' '}
              <span className="text-sm font-medium text-slate-400">/ {stats.totalDeviceQuota}</span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Active device bindings across all shops
            </div>
          </div>
        </section>

        {/* Main 2-Column Layout: Create Shop Form + Provisioned Shops Table */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Create New Shop & Link Client Firebase */}
          <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-4 lg:px-5 py-3.5 lg:py-4 border-b border-slate-200 bg-slate-50/70">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#2563EB]" />
                <h2 className="font-display font-bold text-sm text-slate-900">
                  Provision New Shop & Client Firebase
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                Generate a unique Shop Code and attach the shop&apos;s own free-tier Firebase JSON.
                The shopkeeper only enters the Shop Code on their POS terminal.
              </p>
            </div>

            <form onSubmit={handleCreateStore} className="p-4 lg:p-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {formError}
                </div>
              )}

              {createdBanner && (
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-800">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Shop Provisioned in Master DB</span>
                  </div>
                  <div className="text-emerald-800">
                    Share this <strong>Shop Code</strong> with <strong>{createdBanner.storeName}</strong>{' '}
                    to connect their POS terminal:
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-emerald-300 rounded-lg px-3 py-2">
                    <span className="font-mono text-base font-bold tracking-wider text-slate-900">
                      {createdBanner.shopCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCode(createdBanner.shopCode)}
                      className="h-7 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedCode === createdBanner.shopCode ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedCode === createdBanner.shopCode ? 'Copied' : 'Copy Code'}</span>
                    </button>
                  </div>
                  <div className="font-mono text-[11px] bg-white border border-emerald-200 rounded px-2.5 py-1.5 text-slate-800 space-y-0.5">
                    <div>Owner: {createdBanner.ownerEmail}</div>
                    <div>Password: {createdBanner.ownerPassword}</div>
                    <div>
                      Client DB:{' '}
                      {createdBanner.clientProjectId ? createdBanner.clientProjectId : 'Local Demo'}
                    </div>
                  </div>
                </div>
              )}

              {/* 1. Shop Identity & Unique Shop Code */}
              <div className="space-y-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  1. Shop Identity & License
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Shop Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder="e.g. Horizon Fresh Supermarket"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Unique Shop Code *
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        required
                        value={storeCode}
                        onChange={(e) =>
                          setStoreCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))
                        }
                        placeholder="GRF-A7K2-9XM4"
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                      />
                      <button
                        type="button"
                        title="Generate random Shop Code"
                        onClick={() => setStoreCode(generateSecureShopCode(stores))}
                        className="h-10 w-10 shrink-0 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      License Status
                    </label>
                    <select
                      value={licenseStatus}
                      onChange={(e) => setLicenseStatus(e.target.value as LicenseStatus)}
                      className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    >
                      {LICENSE_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* 7-Day Free Trial Controls */}
                <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                      7-Day Auto-Trial Mode
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const sevenDaysLater = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
                        setLicenseStatus('trial');
                        setTrialExpiryDate(sevenDaysLater.toISOString().slice(0, 10));
                      }}
                      className="h-7 px-2.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Start 7-Day Free Trial
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Trial Expiry Date
                      </label>
                      <input
                        type="date"
                        value={trialExpiryDate}
                        onChange={(e) => setTrialExpiryDate(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Support WhatsApp Number
                      </label>
                      <input
                        type="text"
                        value={supportWhatsApp}
                        onChange={(e) => setSupportWhatsApp(e.target.value)}
                        placeholder="+923001234567"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="(555) 210-4400"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Tax ID / VAT
                    </label>
                    <input
                      type="text"
                      value={taxNumber}
                      onChange={(e) => setTaxNumber(e.target.value)}
                      placeholder="VAT-9041"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="880 Park Blvd"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              {/* 2. Owner Account */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>2. Assign Sole Owner Account</span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Owner Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="e.g. Ali Hassan"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Owner Login Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={ownerEmail}
                    onChange={(e) => setOwnerEmail(e.target.value)}
                    placeholder="owner@horizonmart.com"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Owner Password *
                    </label>
                    <input
                      type="text"
                      required
                      value={ownerPassword}
                      onChange={(e) => setOwnerPassword(e.target.value)}
                      placeholder="Set initial password"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      4-Digit PIN
                    </label>
                    <input
                      type="text"
                      maxLength={4}
                      value={ownerPin}
                      onChange={(e) => setOwnerPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="1234"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>
              </div>

              {/* 3. Subscription Plan & Quotas */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#2563EB]" />
                    <span>3. Subscription Plan &amp; Quotas</span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-bold text-[#1D4ED8]">
                    {planName} Plan
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {SHOP_PLAN_PRESETS.map((preset) => {
                    const isSelected =
                      planName === preset.name &&
                      maxOwners === preset.maxOwners &&
                      maxCashiers === preset.maxCashiers &&
                      maxDevices === preset.maxDevices &&
                      maxStorageMB === preset.maxStorageMB;
                    return (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => {
                          setPlanName(preset.name);
                          setMaxOwners(preset.maxOwners);
                          setMaxCashiers(preset.maxCashiers);
                          setMaxDevices(preset.maxDevices);
                          setMaxStorageMB(preset.maxStorageMB);
                        }}
                        className={`px-2 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50 border-[#2563EB] text-[#1D4ED8]'
                            : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        <div className="text-[11px] font-bold leading-tight">{preset.name}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          {preset.badge} · {preset.maxOwners}O/{preset.maxCashiers}C/{preset.maxDevices}D
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="create-max-owners"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Max Owners
                    </label>
                    <input
                      id="create-max-owners"
                      type="number"
                      min={1}
                      max={50}
                      required
                      value={maxOwners}
                      onChange={(e) => {
                        const val = Math.max(1, Number.parseInt(e.target.value, 10) || 1);
                        setMaxOwners(val);
                        setPlanName(matchShopPlanName(val, maxCashiers, maxDevices, maxStorageMB));
                      }}
                      className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="create-max-cashiers"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Max Cashiers
                    </label>
                    <input
                      id="create-max-cashiers"
                      type="number"
                      min={0}
                      max={500}
                      required
                      value={maxCashiers}
                      onChange={(e) => {
                        const val = Math.max(0, Number.parseInt(e.target.value, 10) || 0);
                        setMaxCashiers(val);
                        setPlanName(matchShopPlanName(maxOwners, val, maxDevices, maxStorageMB));
                      }}
                      className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="create-max-devices"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Max Devices
                    </label>
                    <input
                      id="create-max-devices"
                      type="number"
                      min={1}
                      max={500}
                      required
                      value={maxDevices}
                      onChange={(e) => {
                        const val = Math.max(1, Number.parseInt(e.target.value, 10) || 1);
                        setMaxDevices(val);
                        setPlanName(matchShopPlanName(maxOwners, maxCashiers, val, maxStorageMB));
                      }}
                      className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="create-max-storage"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Max Storage (MB)
                    </label>
                    <input
                      id="create-max-storage"
                      type="number"
                      min={10}
                      max={50000}
                      required
                      value={maxStorageMB}
                      onChange={(e) => {
                        const val = Math.max(10, Number.parseInt(e.target.value, 10) || 500);
                        setMaxStorageMB(val);
                        setPlanName(matchShopPlanName(maxOwners, maxCashiers, maxDevices, val));
                      }}
                      className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="create-max-branches"
                    className="block text-[11px] font-semibold text-slate-700 mb-1"
                  >
                    Max Branches
                  </label>
                  <input
                    id="create-max-branches"
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={maxBranches}
                    onChange={(e) =>
                      setMaxBranches(Math.max(1, Number.parseInt(e.target.value, 10) || 1))
                    }
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              {/* 4. Client Firebase Config (BYOF) */}
              <div className="pt-3 border-t border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-700">
                    <Flame className="w-3.5 h-3.5 text-amber-500" />
                    <span>4. Client Firebase Config (JSON)</span>
                  </div>
                  <button
                    type="button"
                    disabled={testingCreateConn || !clientConfigText.trim()}
                    onClick={() => void handleTestCreateConnection()}
                    className="h-7 px-2.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {testingCreateConn ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Wifi className="w-3 h-3 text-[#2563EB]" />
                    )}
                    <span>Test Connection</span>
                  </button>
                </div>

                <textarea
                  rows={5}
                  value={clientConfigText}
                  onChange={(e) => {
                    setClientConfigText(e.target.value);
                    setCreateConnStatus(null);
                  }}
                  placeholder={`{\n  "apiKey": "...",\n  "authDomain": "shop-pos.firebaseapp.com",\n  "projectId": "shop-pos",\n  "appId": "1:...:web:..."\n}`}
                  className="w-full p-2.5 rounded-lg border border-slate-300 bg-slate-50 font-mono text-[11px] text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#2563EB]"
                />

                {parsedCreateConfig && (
                  <div
                    className={`text-[11px] font-medium px-2.5 py-1.5 rounded-md border ${
                      parsedCreateConfig.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    {parsedCreateConfig.ok
                      ? `Valid JSON · Client Project: ${parsedCreateConfig.config?.projectId}`
                      : parsedCreateConfig.error}
                  </div>
                )}

                {createConnStatus && (
                  <div
                    className={`text-[11px] font-medium px-2.5 py-2 rounded-md border leading-relaxed ${
                      createConnStatus.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}
                  >
                    {createConnStatus.message}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full h-11 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white font-display font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{creating ? 'Provisioning Shop...' : 'Create Shop & Generate Code'}</span>
              </button>
            </form>
          </div>

          {/* Right: Provisioned Shops Table + Audit Logs */}
          <div className="xl:col-span-8 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
              <div className="px-4 lg:px-5 py-3.5 lg:py-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display font-bold text-sm text-slate-900">
                    Provisioned Shops, Licenses & Client Firebase Registry
                  </h2>
                  <p className="text-xs text-slate-500">
                    Manage licenses, client Firebase JSON configs, registered terminals, or launch
                    directly into any shop&apos;s POS.
                  </p>
                </div>
                <div className="text-xs font-semibold text-slate-500 tabular-nums whitespace-nowrap">
                  {stores.length} {stores.length === 1 ? 'Shop' : 'Shops'}
                </div>
              </div>

              <div className="w-full overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-3.5 whitespace-nowrap">Shop & Code</th>
                      <th className="py-3 px-3 whitespace-nowrap">Client Firebase & Owner</th>
                      <th className="py-3 px-3 whitespace-nowrap">Devices & Quotas</th>
                      <th className="py-3 px-3.5 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {stores.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-10 px-4 text-center text-xs text-slate-500"
                        >
                          No shops provisioned yet. Create a new shop using the form on the left.
                        </td>
                      </tr>
                    ) : null}
                    {stores.map((store) => {
                      const code = store.shopCode || store.code;
                      const storeStaff = allStaff.filter((u) => u.storeId === store.id);
                      const ownerRecord = storeStaff.find((u) => u.role === 'owner');
                      const isRevealed = Boolean(revealedStoreIds[store.id]);
                      const licStatus: LicenseStatus =
                        store.licenseStatus || (store.status === 'active' ? 'active' : 'suspended');
                      const badge = getLicenseBadgeStyle(licStatus);
                      const isTrial = licStatus === 'trial';
                      const trialExpired = isShopTrialExpired(store);
                      const trialDaysLeft = getTrialDaysRemaining(store);
                      const isActive = licStatus === 'active' || licStatus === 'trial';
                      const quota = getStoreQuotaUsage(store, allBranches, allStaff);
                      const regDevices = store.registeredDevices ?? [];
                      const activeDeviceCount = regDevices.filter((d) => !d.blocked).length;
                      const storeMaxOwners = Math.max(1, store.maxOwners ?? 1);
                      const storeMaxCashiers = Math.max(0, store.maxCashiers ?? 2);
                      const maxDev = Math.max(1, store.maxDevices ?? 3);
                      const storeMaxStorageMB = Math.max(1, store.maxStorageMB ?? 500);
                      const storePlanName =
                        store.planName?.trim() ||
                        matchShopPlanName(
                          storeMaxOwners,
                          storeMaxCashiers,
                          maxDev,
                          storeMaxStorageMB
                        );
                      const devPct = Math.min(100, Math.round((activeDeviceCount / maxDev) * 100));

                      return (
                        <tr key={store.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3.5 px-3.5 align-top min-w-[200px]">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-slate-900">{store.name}</span>
                              {isTrial ? (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold whitespace-nowrap ${
                                    trialExpired
                                      ? 'bg-red-50 border-red-200 text-red-700'
                                      : 'bg-amber-50 border-amber-200 text-amber-800'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      trialExpired ? 'bg-red-500' : 'bg-amber-500'
                                    }`}
                                  />
                                  {trialExpired
                                    ? 'Trial Expired'
                                    : trialDaysLeft !== null
                                    ? `Trial · ${trialDaysLeft} day${trialDaysLeft === 1 ? '' : 's'} left`
                                    : 'Trial'}
                                </span>
                              ) : (
                                <span
                                  className={`inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap ${badge.text}`}
                                >
                                  <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
                                  {badge.label}
                                </span>
                              )}
                            </div>

                            <div className="mt-1.5 flex items-center gap-1.5 whitespace-nowrap">
                              <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-xs font-bold text-slate-900">
                                {code}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCopyCode(code)}
                                title="Copy Shop Code"
                                className="h-6 px-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 inline-flex items-center gap-1 text-[10px] font-semibold cursor-pointer"
                              >
                                {copiedCode === code ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{copiedCode === code ? 'Copied' : 'Copy'}</span>
                              </button>
                            </div>

                            <div className="text-[11px] text-slate-400 mt-1">{store.address}</div>
                          </td>

                          <td className="py-3.5 px-3 align-top min-w-[210px]">
                            <div className="mb-1.5">
                              {store.clientFirebaseConfig?.projectId ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-mono font-semibold text-emerald-800">
                                  <Cloud className="w-3 h-3 text-emerald-600" />
                                  {store.clientFirebaseConfig.projectId}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-600">
                                  Local Demo Storage
                                </span>
                              )}
                            </div>

                            <div className="text-xs font-medium text-slate-900">
                              {ownerRecord?.name ?? store.ownerName}
                            </div>
                            <div className="text-[11px] text-[#2563EB] font-mono break-all">
                              {ownerRecord?.email ?? store.ownerEmail}
                            </div>
                            {ownerRecord?.password && (
                              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                                <span>Pass:</span>
                                <span className="font-mono text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded">
                                  {isRevealed ? ownerRecord.password : '••••••••'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRevealedStoreIds((prev) => ({
                                      ...prev,
                                      [store.id]: !prev[store.id],
                                    }))
                                  }
                                  aria-label="Toggle password visibility"
                                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                >
                                  {isRevealed ? (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-3 align-top w-[210px] whitespace-nowrap">
                            <div className="space-y-2 text-xs">
                              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-800 tabular-nums">
                                <span>
                                  {storePlanName} | {storeMaxOwners}O / {storeMaxCashiers}C / {maxDev}D | {storeMaxStorageMB} MB
                                </span>
                              </div>

                              <div>
                                <div className="flex items-center justify-between tabular-nums">
                                  <span className="text-slate-600 font-medium">Devices</span>
                                  <span
                                    className={`font-bold ${
                                      activeDeviceCount >= maxDev ? 'text-amber-600' : 'text-slate-900'
                                    }`}
                                  >
                                    {activeDeviceCount} / {maxDev}
                                  </span>
                                </div>
                                <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      activeDeviceCount >= maxDev ? 'bg-amber-500' : 'bg-[#2563EB]'
                                    }`}
                                    style={{ width: `${devPct}%` }}
                                  />
                                </div>
                              </div>

                              <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                                <span>Branches: {quota.maxBranches} max</span>
                                <span>Owners: {storeMaxOwners}</span>
                              </div>

                              {/* Live Grafino AI 2.0 Usage Badge */}
                              {(() => {
                                const aiCfg = normalizeAIConfig(store.aiConfig);
                                const aiQuota = getAIQuotaStatus(aiCfg);
                                const badgeTone =
                                  aiQuota.tone === 'exhausted'
                                    ? 'bg-red-50 border-red-200 text-red-700'
                                    : aiQuota.tone === 'low'
                                      ? 'bg-amber-50 border-amber-200 text-amber-800'
                                      : 'bg-emerald-50 border-emerald-200 text-emerald-800';
                                return (
                                  <div className="pt-1 border-t border-slate-100 space-y-0.5">
                                    <div
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold tabular-nums ${badgeTone}`}
                                      title={`${AI_DISPLAY_NAME} (${aiCfg.enabled ? 'Enabled' : 'Disabled'}) · ${aiQuota.usedCredits} used this month`}
                                    >
                                      <Cpu className="w-3 h-3 shrink-0" />
                                      <span>
                                        {aiQuota.remainingCredits} / {aiQuota.monthlyCredits} Left
                                      </span>
                                    </div>
                                    <div className="text-[10px] text-slate-500 tabular-nums">
                                      {aiQuota.usedCredits} used · {aiQuota.creditsPerAction}/use
                                    </div>
                                  </div>
                                );
                              })()}
                            </div>
                          </td>

                          <td className="py-3.5 px-3.5 align-top text-right whitespace-nowrap">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {isTrial && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateStoreLicenseAndFirebase(store.id, {
                                      licenseStatus: 'active',
                                      trialEndsAt: null,
                                    })
                                  }
                                  className="h-8 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Activate Full License</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void enterStoreAsSuperAdmin(store.id)}
                                className="h-8 px-2.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
                              >
                                Enter POS
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditStore(store, true)}
                                className="h-8 px-2.5 rounded-md border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
                              >
                                <SlidersHorizontal className="w-3 h-3" />
                                <span>Upgrade / Edit Quotas</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setQuotaModalStoreId(store.id)}
                                className="h-8 px-2.5 rounded-md border border-blue-200 bg-[#EFF6FF] hover:bg-blue-100 text-[#1D4ED8] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Increase AI Quota</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditStore(store)}
                                className="h-8 px-2.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>Edit &amp; Firebase</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void toggleStoreStatus(store.id)}
                                className={`h-8 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
                                  isActive
                                    ? 'border-red-200 bg-red-50 hover:bg-red-100 text-red-700'
                                    : 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700'
                                }`}
                              >
                                <Power className="w-3 h-3" />
                                <span>{isActive ? 'Suspend' : 'Activate'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openDeleteShopModal(store)}
                                className="h-8 px-2.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete Shop</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Global Licensing Audit Logs */}
            <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
              <div className="px-4 lg:px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#2563EB]" />
                  <h3 className="font-display font-bold text-sm text-slate-900">
                    Global Licensing & Terminal Audit Logs
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
                  Master DB · licensing_logs/
                </span>
              </div>
              {licenseLogs.length === 0 ? (
                <div className="p-4 lg:p-5 text-xs text-slate-500">
                  No licensing events recorded yet. Provisioning shops, changing licenses, or
                  connecting POS terminals will appear here automatically.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  {licenseLogs.slice(0, 20).map((log) => (
                    <div
                      key={log.id}
                      className="px-4 lg:px-5 py-2.5 flex flex-wrap sm:flex-nowrap items-start justify-between gap-2 sm:gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-slate-900">{log.shopCode}</span>
                          <span className="text-slate-600 font-medium">{log.shopName}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px]">
                            {log.action}
                          </span>
                        </div>
                        <p className="text-slate-600 mt-0.5">{log.detail}</p>
                      </div>
                      <div className="text-right shrink-0 text-[11px] text-slate-400 tabular-nums">
                        {new Date(log.createdAt).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Edit Shop Licensing, Client Firebase Config & Registered Devices Modal */}
      {editingStore && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Shop License, Client Firebase and Devices"
        >
          <div className="w-full h-[100dvh] rounded-none md:w-full md:max-w-2xl md:h-auto md:max-h-[90vh] md:rounded-2xl flex flex-col bg-white border-0 md:border border-slate-200 shadow-2xl overflow-hidden">
            <div className="safe-top sticky top-0 z-10 px-4 lg:px-5 py-3.5 lg:py-4 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50 shrink-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display font-bold text-sm text-slate-900">
                    {editingStore.name}
                  </h3>
                  <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 font-mono text-xs font-bold text-blue-800">
                    {editingStore.shopCode || editingStore.code}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure license status, quotas, Client Firebase JSON, and registered terminals
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStoreId(null)}
                className="w-10 h-10 md:w-8 md:h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveEditStore}
              className="flex-1 min-h-0 flex flex-col overflow-hidden"
            >
              <div className="p-4 lg:p-5 space-y-5 overflow-y-auto flex-1">
              {editFormError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {editFormError}
                </div>
              )}

              {/* Owner & License Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Owner Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editOwnerName}
                    onChange={(e) => setEditOwnerName(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    License Status
                  </label>
                  <select
                    value={editLicenseStatus}
                    onChange={(e) => setEditLicenseStatus(e.target.value as LicenseStatus)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  >
                    {LICENSE_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Owner Email
                  </label>
                  <input
                    type="email"
                    required
                    value={editOwnerEmail}
                    onChange={(e) => setEditOwnerEmail(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Owner Password (optional update)
                  </label>
                  <input
                    type="text"
                    value={editOwnerPassword}
                    onChange={(e) => setEditOwnerPassword(e.target.value)}
                    placeholder="Leave unchanged if using Client DB"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              {/* Edit 7-Day Free Trial Controls */}
              <div className="p-3.5 rounded-lg bg-amber-50/70 border border-amber-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                    7-Day Auto-Trial &amp; Renewal WhatsApp
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const sevenDaysLater = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
                        setEditLicenseStatus('trial');
                        setEditTrialExpiryDate(sevenDaysLater.toISOString().slice(0, 10));
                      }}
                      className="h-7 px-2.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Start 7-Day Free Trial
                    </button>
                    {editLicenseStatus === 'trial' && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditLicenseStatus('active');
                          setEditTrialExpiryDate('');
                        }}
                        className="h-7 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Activate Full License
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Trial Expiry Date
                    </label>
                    <input
                      type="date"
                      value={editTrialExpiryDate}
                      onChange={(e) => setEditTrialExpiryDate(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Support WhatsApp Number
                    </label>
                    <input
                      type="text"
                      value={editSupportWhatsApp}
                      onChange={(e) => setEditSupportWhatsApp(e.target.value)}
                      placeholder="+923001234567"
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>
              </div>

              {/* Subscription Plan & Quotas */}
              <div
                ref={editQuotasSectionRef}
                className="pt-3 border-t border-slate-200 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Subscription Plan &amp; Quotas</span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-700">
                    Active Plan: {editPlanName}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {SHOP_PLAN_PRESETS.map((preset) => {
                    const isSelected =
                      editPlanName === preset.name &&
                      editMaxOwners === preset.maxOwners &&
                      editMaxCashiers === preset.maxCashiers &&
                      editMaxDevices === preset.maxDevices &&
                      editMaxStorageMB === preset.maxStorageMB;
                    return (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => {
                          setEditPlanName(preset.name);
                          setEditMaxOwners(preset.maxOwners);
                          setEditMaxCashiers(preset.maxCashiers);
                          setEditMaxDevices(preset.maxDevices);
                          setEditMaxStorageMB(preset.maxStorageMB);
                        }}
                        className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50 border-[#2563EB] text-[#1D4ED8]'
                            : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-bold">{preset.name}</span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 tabular-nums">
                            {preset.badge}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                          {preset.maxOwners}O · {preset.maxCashiers}C · {preset.maxDevices}D · {preset.maxStorageMB} MB
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label
                      htmlFor="edit-max-owners"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Max Owners
                    </label>
                    <input
                      id="edit-max-owners"
                      type="number"
                      min={1}
                      max={50}
                      required
                      value={editMaxOwners}
                      onChange={(e) => {
                        const val = Math.max(1, Number.parseInt(e.target.value, 10) || 1);
                        setEditMaxOwners(val);
                        setEditPlanName(
                          matchShopPlanName(val, editMaxCashiers, editMaxDevices, editMaxStorageMB)
                        );
                      }}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-max-cashiers"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Max Cashiers
                    </label>
                    <input
                      id="edit-max-cashiers"
                      type="number"
                      min={0}
                      max={500}
                      required
                      value={editMaxCashiers}
                      onChange={(e) => {
                        const val = Math.max(0, Number.parseInt(e.target.value, 10) || 0);
                        setEditMaxCashiers(val);
                        setEditPlanName(
                          matchShopPlanName(editMaxOwners, val, editMaxDevices, editMaxStorageMB)
                        );
                      }}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-max-devices"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Max Devices
                    </label>
                    <input
                      id="edit-max-devices"
                      type="number"
                      min={1}
                      max={500}
                      required
                      value={editMaxDevices}
                      onChange={(e) => {
                        const val = Math.max(1, Number.parseInt(e.target.value, 10) || 1);
                        setEditMaxDevices(val);
                        setEditPlanName(
                          matchShopPlanName(editMaxOwners, editMaxCashiers, val, editMaxStorageMB)
                        );
                      }}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-max-storage"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Max Storage (MB)
                    </label>
                    <input
                      id="edit-max-storage"
                      type="number"
                      min={10}
                      max={50000}
                      required
                      value={editMaxStorageMB}
                      onChange={(e) => {
                        const val = Math.max(10, Number.parseInt(e.target.value, 10) || 500);
                        setEditMaxStorageMB(val);
                        setEditPlanName(
                          matchShopPlanName(editMaxOwners, editMaxCashiers, editMaxDevices, val)
                        );
                      }}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="edit-max-branches"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Max Branches
                    </label>
                    <input
                      id="edit-max-branches"
                      type="number"
                      min={1}
                      max={100}
                      required
                      value={editMaxBranches}
                      onChange={(e) =>
                        setEditMaxBranches(Math.max(1, Number.parseInt(e.target.value, 10) || 1))
                      }
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div className="flex items-end">
                    <div className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                      Upgrades sync live to connected terminals without requiring a re-login.
                    </div>
                  </div>
                </div>
              </div>

              {/* Client Firebase Config JSON */}
              <div className="pt-3 border-t border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-700">
                    <Flame className="w-3.5 h-3.5 text-amber-500" />
                    <span>Client Firebase Config (JSON)</span>
                  </div>
                  <button
                    type="button"
                    disabled={testingEditConn || !editClientConfigText.trim()}
                    onClick={() => void handleTestEditConnection()}
                    className="h-7 px-2.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {testingEditConn ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Wifi className="w-3 h-3 text-[#2563EB]" />
                    )}
                    <span>Test Client Connection</span>
                  </button>
                </div>

                <textarea
                  rows={6}
                  value={editClientConfigText}
                  onChange={(e) => {
                    setEditClientConfigText(e.target.value);
                    setEditConnStatus(null);
                  }}
                  placeholder="Paste the shop's firebaseConfig JSON here (or leave empty for Local Demo)"
                  className="w-full p-2.5 rounded-lg border border-slate-300 bg-slate-50 font-mono text-[11px] text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#2563EB]"
                />

                {parsedEditConfig && (
                  <div
                    className={`text-[11px] font-medium px-2.5 py-1.5 rounded-md border ${
                      parsedEditConfig.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    {parsedEditConfig.ok
                      ? `Valid JSON · Client Project: ${parsedEditConfig.config?.projectId}`
                      : parsedEditConfig.error}
                  </div>
                )}

                {editConnStatus && (
                  <div
                    className={`text-[11px] font-medium px-2.5 py-2 rounded-md border leading-relaxed ${
                      editConnStatus.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}
                  >
                    {editConnStatus.message}
                  </div>
                )}
              </div>

              {/* Grafino AI 2.0 Configuration Section */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                    <Cpu className="w-3.5 h-3.5" />
                    <span>{AI_DISPLAY_NAME} Configuration</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setQuotaModalStoreId(editingStore.id)}
                      className="h-7 px-2.5 rounded-md border border-blue-200 bg-[#EFF6FF] hover:bg-blue-100 text-[#1D4ED8] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Increase Quota</span>
                    </button>
                    <button
                      type="button"
                      disabled={resettingAIUsage}
                      onClick={() => void handleResetEditAIUsage()}
                      className="h-7 px-2.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{resettingAIUsage ? 'Resetting...' : 'Reset Monthly Usage'}</span>
                    </button>
                  </div>
                </div>

                {/* Live AI Usage Progress Bar */}
                {(() => {
                  const liveAI = normalizeAIConfig(editingStore.aiConfig);
                  const liveQuota = getAIQuotaStatus({
                    ...liveAI,
                    monthlyCredits: editAIMonthlyCredits,
                    creditsPerAction: editAICreditsPerAction,
                  });
                  const barTone =
                    liveQuota.tone === 'exhausted'
                      ? '[&::-webkit-progress-value]:bg-red-500 [&::-moz-progress-bar]:bg-red-500'
                      : liveQuota.tone === 'low'
                        ? '[&::-webkit-progress-value]:bg-amber-500 [&::-moz-progress-bar]:bg-amber-500'
                        : '[&::-webkit-progress-value]:bg-emerald-500 [&::-moz-progress-bar]:bg-emerald-500';
                  return (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-1 tabular-nums">
                        <span className="font-semibold text-slate-700">
                          {liveQuota.remainingCredits} / {liveQuota.monthlyCredits} Credits Left (
                          {liveQuota.usedCredits} used)
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Cycle: {liveAI.quotaResetMonth}
                        </span>
                      </div>
                      <progress
                        value={liveQuota.remainingCredits}
                        max={Math.max(1, liveQuota.monthlyCredits)}
                        aria-label={`${AI_DISPLAY_NAME} usage progress`}
                        className={`w-full h-2 rounded-full overflow-hidden appearance-none [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:rounded-full ${barTone}`}
                      />
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editAIEnabled}
                      onChange={(e) => setEditAIEnabled(e.target.checked)}
                      className="w-4 h-4 accent-[#2563EB]"
                    />
                    <span className="text-xs font-semibold text-slate-800">
                      Enable {AI_DISPLAY_NAME} for this shop
                    </span>
                  </label>

                  <label className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editAIAllowOverride}
                      onChange={(e) => setEditAIAllowOverride(e.target.checked)}
                      className="w-4 h-4 accent-[#2563EB]"
                    />
                    <span className="text-xs font-semibold text-slate-800">
                      Allow store owner to replace API key
                    </span>
                  </label>
                </div>

                <div>
                  <label
                    htmlFor="edit-ai-api-key"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Customer Free Gemini API Key (BYOK)
                  </label>
                  <input
                    id="edit-ai-api-key"
                    type="password"
                    value={editAIApiKey}
                    onChange={(e) => setEditAIApiKey(e.target.value)}
                    placeholder="AIza..."
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="edit-ai-model"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      AI Model
                    </label>
                    <select
                      id="edit-ai-model"
                      value={editAIModel}
                      onChange={(e) => setEditAIModel(e.target.value as AIModelId)}
                      className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    >
                      {AI_MODEL_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.value}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="edit-ai-monthly-credits"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Monthly Credits
                    </label>
                    <input
                      id="edit-ai-monthly-credits"
                      type="number"
                      min={0}
                      step={5}
                      value={editAIMonthlyCredits}
                      onChange={(e) =>
                        setEditAIMonthlyCredits(
                          Math.max(0, Number.parseInt(e.target.value, 10) || 0)
                        )
                      }
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-ai-credits-per-action"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Credits / Action
                    </label>
                    <input
                      id="edit-ai-credits-per-action"
                      type="number"
                      min={1}
                      step={1}
                      value={editAICreditsPerAction}
                      onChange={(e) =>
                        setEditAICreditsPerAction(
                          Math.max(1, Number.parseInt(e.target.value, 10) || 5)
                        )
                      }
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>
              </div>

              {/* Registered Devices Management */}
              <div className="pt-3 border-t border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    Registered POS Terminals ({editingStore.registeredDevices?.length ?? 0} /{' '}
                    {editMaxDevices})
                  </div>
                </div>

                {!editingStore.registeredDevices || editingStore.registeredDevices.length === 0 ? (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-500">
                    No POS terminals have connected with Shop Code{' '}
                    <span className="font-mono font-bold text-slate-700">
                      {editingStore.shopCode || editingStore.code}
                    </span>{' '}
                    yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {editingStore.registeredDevices.map((rawDev) => {
                      const isStringEntry = typeof rawDev === 'string';
                      const devId = isStringEntry
                        ? rawDev
                        : rawDev.deviceId ||
                          (rawDev as unknown as { id?: string }).id ||
                          '';
                      const devBlocked = !isStringEntry && Boolean(rawDev.blocked);
                      const devLabel =
                        !isStringEntry && rawDev.label ? rawDev.label : 'POS Terminal';
                      const devTimestamp = !isStringEntry
                        ? rawDev.lastSeenAt || rawDev.registeredAt
                        : '';
                      const isConfirmingKick = confirmKickDeviceId === devId;
                      const isKicking = kickingDeviceId === devId;
                      const activeShopCode = editingStore.shopCode || editingStore.code;

                      return (
                        <div
                          key={devId}
                          className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-slate-900">
                                {devId}
                              </span>
                              {devBlocked ? (
                                <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-bold">
                                  BLOCKED
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                                  ACTIVE
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {devLabel}
                              {devTimestamp
                                ? ` · Last seen ${new Date(devTimestamp).toLocaleString()}`
                                : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isConfirmingKick ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isKicking}
                                  onClick={() =>
                                    void handleConfirmKickDevice(activeShopCode, devId)
                                  }
                                  className="h-7 px-2.5 rounded bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  {isKicking ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Trash2 className="w-3 h-3" />
                                  )}
                                  <span>{isKicking ? 'Removing...' : 'Confirm Kick'}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isKicking}
                                  onClick={() => setConfirmKickDeviceId(null)}
                                  className="h-7 px-2 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                {!isStringEntry && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void manageShopDevice(
                                        editingStore.id,
                                        devId,
                                        devBlocked ? 'unblock' : 'block'
                                      )
                                    }
                                    className={`h-7 px-2 rounded border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                      devBlocked
                                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                        : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                    }`}
                                  >
                                    <Ban className="w-3 h-3" />
                                    <span>{devBlocked ? 'Unblock' : 'Block'}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setConfirmKickDeviceId(devId)}
                                  title="Kick and remove this device immediately"
                                  className="h-7 px-2.5 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Kick</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              </div>

              <div className="sticky bottom-0 z-10 px-4 lg:px-5 pt-3 pb-safe md:py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingStoreId(null)}
                  className="h-9 min-h-[42px] md:min-h-0 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="h-9 min-h-[42px] md:min-h-0 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {savingEdit ? 'Saving to Master DB...' : 'Save License & Firebase Config'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Dedicated Increase Grafino AI 2.0 Quota Modal */}
      {quotaModalStore && (
        <IncreaseAIQuotaModal
          store={quotaModalStore}
          onClose={() => setQuotaModalStoreId(null)}
        />
      )}

      {/* Permanently Delete Shop Confirmation Modal */}
      {deletingStore && (() => {
        const targetCode = (deletingStore.shopCode || deletingStore.code).trim().toUpperCase();
        const activeCount = (deletingStore.registeredDevices ?? []).filter((d) => !d.blocked).length;
        const canConfirm = deleteConfirmInput.trim() === targetCode && !deletingShop;
        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-3 md:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Permanent Shop Deletion"
          >
            <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-white border border-red-200 rounded-2xl shadow-2xl">
              <div className="px-4 lg:px-5 py-3.5 border-b border-red-100 bg-red-50 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display font-bold text-sm text-red-900">
                      Delete Shop Permanently
                    </h3>
                    <p className="text-[11px] text-red-700 truncate">
                      {deletingStore.name} · {targetCode}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={deletingShop}
                  onClick={() => setDeletingStore(null)}
                  className="w-8 h-8 rounded-lg hover:bg-red-100 flex items-center justify-center text-red-500 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleConfirmDeleteShop} className="p-4 lg:p-5 space-y-4">
                <div className="p-3 rounded-lg bg-red-50/70 border border-red-200 text-xs text-red-900 leading-relaxed space-y-1.5">
                  <p className="font-semibold">
                    This action cannot be undone.
                  </p>
                  <p>
                    Deleting <strong className="font-mono">{targetCode}</strong> will remove this
                    shop from the Master Licensing Server and immediately unbind and log out{' '}
                    <strong>
                      {activeCount === 1
                        ? '1 registered terminal'
                        : `${activeCount} registered terminals`}
                    </strong>{' '}
                    in real time.
                  </p>
                </div>

                {deleteShopError && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-300 text-xs text-red-700 font-medium">
                    {deleteShopError}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="confirm-delete-shop-code"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Type{' '}
                    <span className="font-mono font-bold text-red-700 bg-red-50 px-1.5 py-0.5 rounded border border-red-200">
                      {targetCode}
                    </span>{' '}
                    to confirm deletion:
                  </label>
                  <input
                    id="confirm-delete-shop-code"
                    type="text"
                    autoFocus
                    value={deleteConfirmInput}
                    onChange={(e) => {
                      setDeleteConfirmInput(e.target.value);
                      setDeleteShopError(null);
                    }}
                    placeholder={targetCode}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-red-500 focus:ring-2 focus:ring-red-500/15"
                  />
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    disabled={deletingShop}
                    onClick={() => setDeletingStore(null)}
                    className="h-9 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!canConfirm}
                    className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {deletingShop ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Deleting Shop...</span>
                      </>
                    ) : (
                      <>
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Permanently Delete Shop</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
