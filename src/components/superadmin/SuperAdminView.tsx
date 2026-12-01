import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  LogOut,
  Plus,
  Power,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  Users,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { StoreTenant } from '../../types/pos';
import { getStoreQuotaUsage } from '../../utils/posEngine';

export const SuperAdminView: React.FC = () => {
  const {
    stores,
    allBranches,
    allStaff,
    adminEmail,
    createStoreWithOwner,
    toggleStoreStatus,
    updateStoreOwnerCredentials,
    updateStoreQuotas,
    enterStoreAsSuperAdmin,
    logoutCompletely,
  } = usePOS();

  // Create Store Form State
  const [storeName, setStoreName] = useState('');
  const [storeCode, setStoreCode] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerPin, setOwnerPin] = useState('1234');
  const [maxBranches, setMaxBranches] = useState<number>(3);
  const [maxCashiers, setMaxCashiers] = useState<number>(5);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{
    storeName: string;
    ownerEmail: string;
    ownerPassword: string;
    maxBranches: number;
    maxCashiers: number;
  } | null>(null);

  // Reveal Password State per Store
  const [revealedStoreIds, setRevealedStoreIds] = useState<Record<string, boolean>>({});

  // Edit Owner & Quotas Modal State
  const [editingStore, setEditingStore] = useState<StoreTenant | null>(null);
  const [editOwnerName, setEditOwnerName] = useState('');
  const [editOwnerEmail, setEditOwnerEmail] = useState('');
  const [editOwnerPassword, setEditOwnerPassword] = useState('');
  const [editMaxBranches, setEditMaxBranches] = useState<number>(3);
  const [editMaxCashiers, setEditMaxCashiers] = useState<number>(5);
  const [savingEdit, setSavingEdit] = useState(false);

  const stats = useMemo(() => {
    const activeStores = stores.filter((s) => s.status === 'active').length;
    const totalBranchQuota = stores.reduce((sum, s) => sum + (s.maxBranches || 1), 0);
    const totalCashiers = allStaff.filter((u) => u.role === 'cashier').length;
    const totalCashierQuota = stores.reduce((sum, s) => sum + (s.maxCashiers ?? 0), 0);
    return {
      totalStores: stores.length,
      activeStores,
      totalBranches: allBranches.length,
      totalBranchQuota,
      totalCashiers,
      totalCashierQuota,
    };
  }, [stores, allBranches, allStaff]);

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setCreatedBanner(null);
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
        maxBranches,
        maxCashiers,
      });
      if (!result.ok) {
        setFormError(result.error ?? 'Could not create store.');
      } else {
        setCreatedBanner({
          storeName: result.store?.name ?? storeName,
          ownerEmail: result.owner?.email ?? ownerEmail,
          ownerPassword: ownerPassword.trim(),
          maxBranches: result.store?.maxBranches ?? maxBranches,
          maxCashiers: result.store?.maxCashiers ?? maxCashiers,
        });
        setStoreName('');
        setStoreCode('');
        setAddress('');
        setPhone('');
        setTaxNumber('');
        setOwnerName('');
        setOwnerEmail('');
        setOwnerPassword('');
        setOwnerPin('1234');
        setMaxBranches(3);
        setMaxCashiers(5);
      }
    } finally {
      setCreating(false);
    }
  };

  const openEditOwner = (store: StoreTenant) => {
    const ownerAccount = allStaff.find((u) => u.storeId === store.id && u.role === 'owner');
    setEditingStore(store);
    setEditOwnerName(ownerAccount?.name ?? store.ownerName);
    setEditOwnerEmail(ownerAccount?.email ?? store.ownerEmail);
    setEditOwnerPassword(ownerAccount?.password ?? '');
    setEditMaxBranches(store.maxBranches || 1);
    setEditMaxCashiers(store.maxCashiers ?? 0);
  };

  const handleSaveEditOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStore || !editOwnerName.trim() || !editOwnerEmail.trim()) return;
    setSavingEdit(true);
    try {
      await updateStoreOwnerCredentials(
        editingStore.id,
        editOwnerName,
        editOwnerEmail,
        editOwnerPassword
      );
      await updateStoreQuotas(editingStore.id, editMaxBranches, editMaxCashiers);
      setEditingStore(null);
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-[#0F172A] flex flex-col">
      {/* Top Bar */}
      <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shadow-sm">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display font-bold text-lg text-slate-900 tracking-tight">
                Grafino POS
              </span>
              <span className="text-slate-300">·</span>
              <span className="text-sm font-semibold text-[#2563EB]">Super Admin Console</span>
            </div>
            <p className="text-xs text-slate-500">
              Multi-store provisioning, owner assignment & platform access control
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="hidden sm:block text-right">
            <div className="text-xs font-semibold text-slate-800">Platform Super Admin</div>
            <div className="text-[11px] text-slate-500">{adminEmail ?? 'superadmin@grafinopos.com'}</div>
          </div>
          <button
            type="button"
            onClick={() => void logoutCompletely()}
            className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1380px] w-full mx-auto px-5 py-6 space-y-6">
        {/* KPI Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Total Stores</span>
              <Building2 className="w-4 h-4 text-[#2563EB]" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
              {stats.totalStores}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Provisioned retail tenants</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Active Stores</span>
              <Store className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-emerald-700 tabular-nums">
              {stats.activeStores}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Live POS terminals online</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Branches Used / Quota</span>
              <GitBranch className="w-4 h-4 text-[#2563EB]" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
              {stats.totalBranches} <span className="text-sm font-medium text-slate-400">/ {stats.totalBranchQuota}</span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Across all provisioned stores</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Counters & Cashiers (1:1)</span>
              <Users className="w-4 h-4 text-slate-600" />
            </div>
            <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
              {stats.totalCashiers} <span className="text-sm font-medium text-slate-400">/ {stats.totalCashierQuota}</span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">1 Counter = 1 Cashier · 1 Device max</div>
          </div>
        </section>

        {/* Main 2-Column Layout: Create Store Form + Provisioned Stores Table */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Create New Store & Assign Owner */}
          <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#2563EB]" />
                <h2 className="font-display font-bold text-sm text-slate-900">
                  Create New Store & Assign Owner
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                Provision a store tenant and create its sole initial Owner account. The Owner can
                then add Admins (equal access), Managers, and Cashiers inside their store.
              </p>
            </div>

            <form onSubmit={handleCreateStore} className="p-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {formError}
                </div>
              )}

              {createdBanner && (
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-800">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Store, Owner & Quotas Provisioned</span>
                  </div>
                  <div className="text-emerald-800">
                    <strong>{createdBanner.storeName}</strong> is ready with quota{' '}
                    <strong>{createdBanner.maxBranches} Branches</strong> &{' '}
                    <strong>{createdBanner.maxCashiers} Cashiers</strong>:
                  </div>
                  <div className="font-mono text-[11px] bg-white border border-emerald-200 rounded px-2.5 py-1.5 text-slate-800">
                    Email: {createdBanner.ownerEmail}
                    <br />
                    Password: {createdBanner.ownerPassword}
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  1. Store Profile
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Store Name *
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

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Store Code
                    </label>
                    <input
                      type="text"
                      value={storeCode}
                      onChange={(e) => setStoreCode(e.target.value)}
                      placeholder="HZN-01"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Phone
                    </label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="(555) 210-4400"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Address
                    </label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="880 Park Blvd"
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
                      placeholder="VAT-US-9041"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>
              </div>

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

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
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

              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>3. Custom Branch & Counter Quotas</span>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  <strong>1 Counter = 1 Cashier</strong> (each cashier can only sign in on{' '}
                  <strong>1 device</strong> at a time). Set custom limits below.
                </p>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="create-max-branches"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Max Branches *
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
                      aria-label="Max Branches Quota"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="create-max-cashiers"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Max Counters / Cashiers *
                    </label>
                    <input
                      id="create-max-cashiers"
                      type="number"
                      min={0}
                      max={500}
                      required
                      value={maxCashiers}
                      onChange={(e) =>
                        setMaxCashiers(Math.max(0, Number.parseInt(e.target.value, 10) || 0))
                      }
                      aria-label="Max Cashiers Quota"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full h-11 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white font-display font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{creating ? 'Provisioning Store...' : 'Create Store & Assign Owner'}</span>
              </button>
            </form>
          </div>

          {/* Right: Provisioned Stores Table */}
          <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-bold text-sm text-slate-900">
                  Provisioned Stores & Owner Access Registry
                </h2>
                <p className="text-xs text-slate-500">
                  Manage store access, edit owner login credentials, or launch directly into any store POS.
                </p>
              </div>
              <div className="text-xs font-semibold text-slate-500 tabular-nums">
                {stores.length} {stores.length === 1 ? 'Store' : 'Stores'}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-3.5">Store & Status</th>
                    <th className="py-3 px-3">Assigned Owner</th>
                    <th className="py-3 px-3">Quotas (Used / Max)</th>
                    <th className="py-3 px-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {stores.map((store) => {
                    const storeStaff = allStaff.filter((u) => u.storeId === store.id);
                    const ownerRecord = storeStaff.find((u) => u.role === 'owner');
                    const isRevealed = Boolean(revealedStoreIds[store.id]);
                    const isActive = store.status === 'active';
                    const quota = getStoreQuotaUsage(store, allBranches, allStaff);
                    const branchPct = Math.min(
                      100,
                      Math.round((quota.usedBranches / Math.max(1, quota.maxBranches)) * 100)
                    );
                    const cashierPct =
                      quota.maxCashiers > 0
                        ? Math.min(100, Math.round((quota.usedCashiers / quota.maxCashiers) * 100))
                        : 100;

                    return (
                      <tr key={store.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-3.5 align-top">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-slate-900">{store.name}</span>
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                                isActive ? 'text-emerald-700' : 'text-red-600'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  isActive ? 'bg-emerald-500' : 'bg-red-500'
                                }`}
                              />
                              {isActive ? 'Active' : 'Suspended'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            Code: <span className="font-mono text-slate-700">{store.code}</span> ·{' '}
                            {storeStaff.length} {storeStaff.length === 1 ? 'account' : 'accounts'}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">{store.address}</div>
                        </td>

                        <td className="py-3.5 px-3 align-top">
                          <div className="font-medium text-slate-900">
                            {ownerRecord?.name ?? store.ownerName}
                          </div>
                          <div className="text-xs text-[#2563EB] font-mono mt-0.5 break-all">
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

                        <td className="py-3.5 px-3 align-top w-[155px]">
                          <div className="space-y-2 text-xs">
                            <div>
                              <div className="flex items-center justify-between tabular-nums">
                                <span className="text-slate-600 font-medium">Branches</span>
                                <span
                                  className={`font-bold ${
                                    quota.canCreateBranch ? 'text-slate-900' : 'text-red-600'
                                  }`}
                                >
                                  {quota.usedBranches} / {quota.maxBranches}
                                </span>
                              </div>
                              <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    !quota.canCreateBranch
                                      ? 'bg-red-500'
                                      : branchPct >= 80
                                        ? 'bg-amber-500'
                                        : 'bg-[#2563EB]'
                                  }`}
                                  style={{ width: `${branchPct}%` }}
                                />
                              </div>
                            </div>

                            <div>
                              <div className="flex items-center justify-between tabular-nums">
                                <span className="text-slate-600 font-medium">Counters (1:1)</span>
                                <span
                                  className={`font-bold ${
                                    quota.canCreateCashier ? 'text-slate-900' : 'text-red-600'
                                  }`}
                                >
                                  {quota.usedCashiers} / {quota.maxCashiers}
                                </span>
                              </div>
                              <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    !quota.canCreateCashier
                                      ? 'bg-red-500'
                                      : cashierPct >= 80
                                        ? 'bg-amber-500'
                                        : 'bg-emerald-500'
                                  }`}
                                  style={{ width: `${cashierPct}%` }}
                                />
                              </div>
                              <div className="mt-0.5 text-[10px] text-slate-400 tabular-nums">
                                {quota.usedCounters}/{quota.maxCounters} counters active
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-3.5 align-top text-right whitespace-nowrap">
                          <div className="inline-flex flex-nowrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => enterStoreAsSuperAdmin(store.id)}
                              className="h-8 px-2.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
                            >
                              Enter POS
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditOwner(store)}
                              className="h-8 px-2.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit & Quotas</span>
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
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>

      {/* Edit Owner Credentials & Custom Quotas Modal */}
      {editingStore && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Store Owner Credentials and Quotas"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="font-display font-bold text-sm text-slate-900">
                  Update Owner & Store Quotas
                </h3>
                <p className="text-xs text-slate-500">{editingStore.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStore(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditOwner} className="p-5 space-y-4">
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
                  Owner Password
                </label>
                <input
                  type="text"
                  required
                  value={editOwnerPassword}
                  onChange={(e) => setEditOwnerPassword(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                  Custom Store Quotas
                </div>
                <div className="grid grid-cols-2 gap-3">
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
                      aria-label="Edit Max Branches Quota"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-max-cashiers"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Max Counters / Cashiers
                    </label>
                    <input
                      id="edit-max-cashiers"
                      type="number"
                      min={0}
                      max={500}
                      required
                      value={editMaxCashiers}
                      onChange={(e) =>
                        setEditMaxCashiers(Math.max(0, Number.parseInt(e.target.value, 10) || 0))
                      }
                      aria-label="Edit Max Cashiers Quota"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingStore(null)}
                  className="h-9 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
