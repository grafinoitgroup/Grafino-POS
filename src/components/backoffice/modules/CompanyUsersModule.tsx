import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Coins,
  Crown,
  GitBranch,
  ImagePlus,
  Monitor,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Store,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import type { StaffMember, StaffRole } from '../../../types/pos';
import {
  MAJOR_CURRENCIES,
  formatMoney,
  getDefaultPermissionsForRole,
} from '../../../utils/posEngine';

function processLogoImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read logo file'));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) {
        reject(new Error('Empty logo file'));
        return;
      }
      // Keep SVG crisp without rasterizing if reasonably sized
      if (file.type === 'image/svg+xml' && rawDataUrl.length < 180_000) {
        resolve(rawDataUrl);
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(rawDataUrl);
      img.onload = () => {
        const maxW = 360;
        const maxH = 180;
        const scale = Math.min(1, maxW / img.width, maxH / img.height);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const CompanyUsersModule: React.FC = () => {
  const {
    activeStore,
    activeBranch,
    activeStoreQuota,
    shopQuotas,
    settings,
    branches,
    staff,
    allStaff,
    setActiveManagementModule,
    saveSettings,
    addCounterToBranch,
    saveStaffMember,
    deleteStaffMember,
    resetCashierDeviceLock,
    showToast,
  } = usePOS();

  const usedOwners = staff.filter((m) => (m.role || '').toLowerCase() === 'owner').length;
  const usedCashiers = staff.filter((m) => (m.role || '').toLowerCase() === 'cashier').length;
  const canAddOwner = usedOwners < shopQuotas.maxOwners;
  const canAddCashier = usedCashiers < shopQuotas.maxCashiers;

  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const resolvedInitialCurrency =
    MAJOR_CURRENCIES.find((c) => c.code === settings.currencyCode) ??
    MAJOR_CURRENCIES.find((c) => c.symbol === settings.currencySymbol) ??
    MAJOR_CURRENCIES.find((c) => c.code === 'PKR')!;

  const [companyForm, setCompanyForm] = useState({
    companyName: settings.companyName || activeStore.name,
    tagline: settings.tagline,
    address: settings.address || activeStore.address,
    phone: settings.phone || activeStore.phone,
    email: settings.email || activeStore.ownerEmail,
    taxNumber: settings.taxNumber || activeStore.taxNumber,
    currencyCode: resolvedInitialCurrency.code,
    currencySymbol: settings.currencySymbol || resolvedInitialCurrency.symbol,
    logoDataUrl: settings.logoDataUrl ?? '',
    showLogoOnReceipt: settings.showLogoOnReceipt ?? true,
  });

  useEffect(() => {
    const matched =
      MAJOR_CURRENCIES.find((c) => c.code === settings.currencyCode) ??
      MAJOR_CURRENCIES.find((c) => c.symbol === settings.currencySymbol) ??
      MAJOR_CURRENCIES.find((c) => c.code === 'PKR')!;
    setCompanyForm({
      companyName: settings.companyName || activeStore.name,
      tagline: settings.tagline,
      address: settings.address || activeStore.address,
      phone: settings.phone || activeStore.phone,
      email: settings.email || activeStore.ownerEmail,
      taxNumber: settings.taxNumber || activeStore.taxNumber,
      currencyCode: matched.code,
      currencySymbol: settings.currencySymbol || matched.symbol,
      logoDataUrl: settings.logoDataUrl ?? '',
      showLogoOnReceipt: settings.showLogoOnReceipt ?? true,
    });
  }, [settings, activeStore]);

  // New Register form
  const [targetBranchId, setTargetBranchId] = useState(branches[0]?.id ?? '');
  const [newRegName, setNewRegName] = useState('');
  const [newRegCode, setNewRegCode] = useState('');

  // New Staff Account form (Email + Password + Role + 4-Digit PIN)
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState<'owner' | 'admin' | 'manager' | 'cashier'>('cashier');
  const [staffPin, setStaffPin] = useState('');
  const [editingPinStaffId, setEditingPinStaffId] = useState<string | null>(null);
  const [pinDraft, setPinDraft] = useState('');

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('warning', 'Please select a PNG, JPG, WebP, or SVG logo image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('warning', 'Logo image must be under 5 MB.');
      return;
    }
    try {
      const dataUrl = await processLogoImageFile(file);
      setCompanyForm((prev) => ({ ...prev, logoDataUrl: dataUrl }));
      showToast('info', 'Logo loaded — click "Save Company Profile" to apply on receipts.');
    } catch {
      showToast('error', 'Failed to read the selected logo image.');
    } finally {
      e.target.value = '';
    }
  };

  const handleCurrencyChange = (code: string) => {
    const selected = MAJOR_CURRENCIES.find((c) => c.code === code);
    if (!selected) return;
    setCompanyForm((prev) => ({
      ...prev,
      currencyCode: selected.code,
      currencySymbol: selected.symbol,
    }));
  };

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveSettings({ ...settings, ...companyForm });
  };

  const handleAddRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetBranchId || !newRegName.trim()) return;
    const res = await addCounterToBranch(targetBranchId, newRegName.trim(), newRegCode.trim());
    if (res.ok) {
      setNewRegName('');
      setNewRegCode('');
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = staffEmail.trim().toLowerCase();
    if (!staffName.trim() || !cleanEmail || !staffPassword.trim() || !/^\d{4}$/.test(staffPin.trim())) {
      showToast('warning', 'Enter full name, email, password, and a 4-digit PIN.');
      return;
    }

    if (staffRole === 'owner' && usedOwners >= shopQuotas.maxOwners) {
      showToast(
        'warning',
        `Your ${shopQuotas.planName} plan allows max ${shopQuotas.maxOwners} owner(s). Contact your POS Administrator to upgrade.`
      );
      return;
    }

    if (staffRole === 'cashier' && usedCashiers >= shopQuotas.maxCashiers) {
      showToast(
        'warning',
        `Your ${shopQuotas.planName} plan allows max ${shopQuotas.maxCashiers} cashier(s). Contact your POS Administrator to upgrade.`
      );
      return;
    }

    const emailExists = allStaff.some(
      (u) => u.email && u.email.trim().toLowerCase() === cleanEmail
    );
    if (emailExists) {
      showToast('error', `An account with email "${cleanEmail}" already exists.`);
      return;
    }

    const member: StaffMember = {
      id: `staff-${Date.now().toString(36)}`,
      storeId: activeStore.id,
      branchId: activeBranch?.id ?? branches[0]?.id,
      name: staffName.trim(),
      email: cleanEmail,
      password: staffPassword.trim(),
      role: staffRole,
      pin: staffPin.trim(),
      active: true,
      permissions: getDefaultPermissionsForRole(staffRole),
    };
    const res = await saveStaffMember(member);
    if (res.ok) {
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      setStaffPin('');
    }
  };

  const togglePermission = async (
    member: StaffMember,
    key: keyof StaffMember['permissions'],
    value: boolean | number
  ) => {
    if ((member.role || '').toLowerCase() === 'owner') return; // Owner always retains 100% access
    await saveStaffMember({
      ...member,
      permissions: {
        ...member.permissions,
        [key]: value,
      },
    });
  };

  const handleRoleChange = async (member: StaffMember, nextRole: StaffRole) => {
    const currentRole = (member.role || '').toLowerCase();
    if (currentRole === nextRole) return;
    if (currentRole === 'owner') return;
    if (nextRole === 'owner' && usedOwners >= shopQuotas.maxOwners) {
      showToast(
        'warning',
        `Your ${shopQuotas.planName} plan allows max ${shopQuotas.maxOwners} owner(s). Contact your POS Administrator to upgrade.`
      );
      return;
    }
    if (nextRole === 'cashier' && usedCashiers >= shopQuotas.maxCashiers) {
      showToast(
        'warning',
        `Your ${shopQuotas.planName} plan allows max ${shopQuotas.maxCashiers} cashier(s). Contact your POS Administrator to upgrade.`
      );
      return;
    }
    await saveStaffMember({
      ...member,
      role: nextRole,
      permissions: getDefaultPermissionsForRole(nextRole),
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-lg font-bold text-slate-900">
          Store Profile, Registers & Staff RBAC Matrix
        </h2>
        <p className="text-xs text-slate-500">
          Manage <strong>{activeStore.name}</strong> legal identity, checkout counters, and staff
          login credentials. <strong>Admin</strong> accounts have equal full access to the{' '}
          <strong>Owner</strong>; <strong>Cashiers</strong> are restricted to the POS Main Screen.
        </p>
      </div>

      {/* Row 1: Store Profile + Multi-Register Setup */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <form
          onSubmit={handleSaveCompany}
          className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs shadow-xs"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 border-b border-slate-200 pb-2.5">
            <Building2 className="w-4 h-4 text-[#2563EB]" />
            Store & Legal Profile
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-600 mb-1">Company / Store Name</label>
              <input
                type="text"
                value={companyForm.companyName}
                onChange={(e) => setCompanyForm({ ...companyForm, companyName: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">Tax / VAT Number</label>
              <input
                type="text"
                value={companyForm.taxNumber}
                onChange={(e) => setCompanyForm({ ...companyForm, taxNumber: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-white border border-slate-300 text-slate-900 font-mono focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-600 mb-1">Store Address</label>
            <input
              type="text"
              value={companyForm.address}
              onChange={(e) => setCompanyForm({ ...companyForm, address: e.target.value })}
              className="w-full h-9 px-3 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-[#2563EB]"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-600 mb-1">Phone</label>
              <input
                type="text"
                value={companyForm.phone}
                onChange={(e) => setCompanyForm({ ...companyForm, phone: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">Email</label>
              <input
                type="email"
                value={companyForm.email}
                onChange={(e) => setCompanyForm({ ...companyForm, email: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>
          {/* Store Logo & Print-on-Receipt Option */}
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-14 h-14 rounded-lg bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                  {companyForm.logoDataUrl ? (
                    <img
                      src={companyForm.logoDataUrl}
                      alt="Store logo preview"
                      data-testid="company-logo-preview"
                      className="w-full h-full object-contain p-1"
                    />
                  ) : (
                    <Store className="w-6 h-6 text-slate-400" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800">Store Logo</div>
                  <p className="text-[11px] text-slate-500 leading-snug">
                    Upload your shop logo (PNG, JPG, WebP, SVG) for 80mm thermal receipts &amp; invoices.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  data-testid="company-logo-input"
                  onChange={handleLogoUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  data-testid="company-logo-upload-btn"
                  className="h-8 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>{companyForm.logoDataUrl ? 'Change' : 'Upload Logo'}</span>
                </button>
                {companyForm.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setCompanyForm((prev) => ({ ...prev, logoDataUrl: '' }))}
                    aria-label="Remove store logo"
                    data-testid="company-logo-remove-btn"
                    className="h-8 w-8 rounded-lg bg-white hover:bg-red-50 border border-slate-300 text-red-600 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <label className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                data-testid="show-logo-on-receipt-toggle"
                checked={companyForm.showLogoOnReceipt}
                onChange={(e) =>
                  setCompanyForm({ ...companyForm, showLogoOnReceipt: e.target.checked })
                }
                className="w-4 h-4 accent-[#2563EB] rounded cursor-pointer"
              />
              <span className="font-medium">Print store logo on receipts &amp; invoices</span>
              <span className="ml-auto text-[10px] font-semibold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-500">
                {companyForm.showLogoOnReceipt ? 'Enabled' : 'Hidden'}
              </span>
            </label>
          </div>

          {/* Store Currency Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-8">
              <label
                htmlFor="company-currency-select"
                className="flex items-center gap-1.5 font-medium text-slate-600 mb-1"
              >
                <Coins className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>Store Currency</span>
              </label>
              <select
                id="company-currency-select"
                data-testid="company-currency-select"
                value={companyForm.currencyCode}
                onChange={(e) => handleCurrencyChange(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-white border border-slate-300 text-slate-900 font-medium focus:outline-none focus:border-[#2563EB]"
              >
                {MAJOR_CURRENCIES.map((cur) => (
                  <option key={cur.code} value={cur.code}>
                    {cur.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-4">
              <div className="text-[11px] font-medium text-slate-500 mb-1">Price Preview</div>
              <div
                data-testid="company-currency-preview"
                className="h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between font-mono font-bold text-slate-900 tabular-nums"
              >
                <span className="text-[10px] font-sans uppercase text-slate-500">
                  {companyForm.currencyCode}
                </span>
                <span>{formatMoney(1250, companyForm.currencySymbol)}</span>
              </div>
            </div>
          </div>

          <button
            type="submit"
            data-testid="save-company-profile-btn"
            className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Save Company Profile
          </button>
        </form>

        {/* Multi-Register Terminal Manager */}
        <div className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Monitor className="w-4 h-4 text-[#2563EB]" />
              <span>Branches & Cash Registers</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveManagementModule('branches-cashiers')}
              className="h-7 px-2.5 rounded-md bg-blue-50 hover:bg-blue-100 text-[#1D4ED8] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <GitBranch className="w-3 h-3" />
              <span>Manage Branches ({activeStoreQuota.usedBranches}/{activeStoreQuota.maxBranches})</span>
            </button>
          </div>
          <div className="space-y-2.5 max-h-44 overflow-y-auto">
            {branches.map((branch) => (
              <div key={branch.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="font-semibold text-slate-900 mb-1.5">{branch.name}</div>
                <div className="flex flex-wrap gap-1.5">
                  {branch.registers.map((r) => (
                    <span
                      key={r.id}
                      className="px-2.5 py-1 rounded bg-white border border-slate-200 text-slate-700 font-mono"
                    >
                      {r.name} ({r.code})
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddRegister} className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-slate-200">
            <select
              value={targetBranchId}
              onChange={(e) => setTargetBranchId(e.target.value)}
              className="sm:col-span-4 h-9 px-2 rounded-lg bg-white border border-slate-300 text-slate-900"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={newRegName}
              onChange={(e) => setNewRegName(e.target.value)}
              placeholder="Counter 3"
              className="sm:col-span-4 h-9 px-2.5 rounded-lg bg-white border border-slate-300 text-slate-900"
            />
            <input
              type="text"
              value={newRegCode}
              onChange={(e) => setNewRegCode(e.target.value)}
              placeholder="POS-03"
              className="sm:col-span-2 h-9 px-2 rounded-lg bg-white border border-slate-300 text-slate-900 font-mono"
            />
            <button
              type="submit"
              className="sm:col-span-2 h-9 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>

      {/* Staff Accounts & Role Permissions Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-3.5 lg:px-5 py-3.5 lg:py-4 bg-slate-50 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
                {activeStore.name} Staff Accounts & Role Access Matrix
              </span>
              <p className="text-xs text-slate-500 mt-0.5">
                Add team members with their own email & password. Selecting <strong>Admin</strong>{' '}
                grants identical full store privileges to the Owner.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-md border bg-indigo-50 border-indigo-200 text-indigo-700">
                {shopQuotas.planName} Plan
              </span>
              <span
                className={`text-[11px] font-bold tabular-nums px-2.5 py-1 rounded-md border ${
                  canAddOwner
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                Owners: {usedOwners} / {shopQuotas.maxOwners}
              </span>
              <span
                className={`text-[11px] font-bold tabular-nums px-2.5 py-1 rounded-md border ${
                  canAddCashier
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                Cashiers: {usedCashiers} / {shopQuotas.maxCashiers}
              </span>
              <button
                type="button"
                onClick={() => setActiveManagementModule('branches-cashiers')}
                className="h-7 px-2.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <GitBranch className="w-3 h-3 text-[#2563EB]" />
                <span>Branches &amp; Cashiers Tab</span>
              </button>
            </div>
          </div>

          {/* Add New Staff Member Form */}
          <form onSubmit={handleAddStaff} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 text-xs">
            <input
              type="text"
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="Full Name (e.g. Sara Khan)"
              aria-label="New staff full name"
              className="lg:col-span-3 h-9 px-3 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-[#2563EB]"
            />
            <input
              type="email"
              required
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              placeholder="Email (sara@store.com)"
              aria-label="New staff email"
              className="lg:col-span-3 h-9 px-3 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-[#2563EB]"
            />
            <input
              type="password"
              required
              value={staffPassword}
              onChange={(e) => setStaffPassword(e.target.value)}
              placeholder="Password"
              aria-label="New staff password"
              className="lg:col-span-2 h-9 px-3 rounded-lg bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-[#2563EB]"
            />
            <select
              value={staffRole}
              onChange={(e) =>
                setStaffRole(e.target.value as 'owner' | 'admin' | 'manager' | 'cashier')
              }
              aria-label="New staff role"
              className="lg:col-span-2 h-9 px-2.5 rounded-lg bg-white border border-slate-300 text-slate-900 font-medium focus:outline-none focus:border-[#2563EB]"
            >
              <option value="cashier">Cashier (POS Only)</option>
              <option value="manager">Manager (Operations)</option>
              <option value="admin">Admin (Equal to Owner)</option>
              <option value="owner">Owner (Full Store Control)</option>
            </select>
            <input
              type="text"
              required
              maxLength={4}
              pattern="\d{4}"
              value={staffPin}
              onChange={(e) => setStaffPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="PIN (4d)"
              aria-label="New staff 4-digit PIN"
              className="lg:col-span-1 h-9 px-2.5 rounded-lg bg-white border border-slate-300 text-slate-900 font-mono text-center focus:outline-none focus:border-[#2563EB]"
            />
            <button
              type="submit"
              className="lg:col-span-1 h-9 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold flex items-center justify-center gap-1 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </form>
        </div>

        <div className="hidden md:block w-full overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] font-bold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 text-left whitespace-nowrap">Staff Member & Login</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap">Role / PIN</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Can Void</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Can Refund</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Max Disc %</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">View Cost</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Back-Office</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Manage Staff</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {staff.map((m) => {
                const rawRole = String(m.role || 'cashier').trim().toLowerCase();
                const normalizedRole: StaffRole =
                  rawRole === 'super_admin' ||
                  rawRole === 'owner' ||
                  rawRole === 'admin' ||
                  rawRole === 'manager' ||
                  rawRole === 'cashier'
                    ? (rawRole as StaffRole)
                    : 'cashier';
                const isOwner = normalizedRole === 'owner';
                return (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <span>{m.name}</span>
                        {isOwner && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#2563EB] uppercase">
                            <Crown className="w-3 h-3" />
                            Store Owner
                          </span>
                        )}
                        {normalizedRole === 'admin' && (
                          <span className="text-[10px] font-bold text-indigo-700 uppercase">
                            · Equal to Owner
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                        {m.email ?? 'PIN-only account'}
                      </div>
                      {normalizedRole === 'cashier' && m.activeDeviceId && (
                        <div className="mt-1 flex items-center gap-1.5">
                          <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                            1/1 Device: {m.activeDeviceLabel || m.activeDeviceId}
                          </span>
                          <button
                            type="button"
                            onClick={() => void resetCashierDeviceLock(m.id)}
                            className="text-[10px] font-semibold text-amber-800 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            Reset
                          </button>
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        {isOwner ? (
                          <span className="uppercase font-bold text-[#2563EB]">OWNER</span>
                        ) : (
                          <select
                            value={normalizedRole}
                            onChange={(e) => void handleRoleChange(m, e.target.value as StaffRole)}
                            className="h-7 px-2 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                          >
                            <option value="owner">OWNER</option>
                            <option value="admin">ADMIN</option>
                            <option value="manager">MANAGER</option>
                            <option value="cashier">CASHIER</option>
                          </select>
                        )}
                        <span className="font-mono text-slate-500">PIN ••••</span>
                      </div>
                    </td>

                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <input
                        type="checkbox"
                        disabled={isOwner}
                        checked={m.permissions?.canVoid ?? false}
                        onChange={(e) => void togglePermission(m, 'canVoid', e.target.checked)}
                        className="accent-[#2563EB] cursor-pointer disabled:opacity-60"
                      />
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <input
                        type="checkbox"
                        disabled={isOwner}
                        checked={m.permissions?.canRefund ?? false}
                        onChange={(e) => void togglePermission(m, 'canRefund', e.target.checked)}
                        className="accent-[#2563EB] cursor-pointer disabled:opacity-60"
                      />
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <input
                        type="number"
                        disabled={isOwner}
                        min="0"
                        max="100"
                        value={m.permissions?.maxDiscountPercent ?? 10}
                        onChange={(e) =>
                          void togglePermission(
                            m,
                            'maxDiscountPercent',
                            Math.min(100, Math.max(0, Number.parseInt(e.target.value, 10) || 0))
                          )
                        }
                        className="w-16 h-7 px-2 rounded bg-white border border-slate-300 text-center text-slate-900 tabular-nums disabled:bg-slate-100"
                      />
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <input
                        type="checkbox"
                        disabled={isOwner}
                        checked={m.permissions?.canViewCostPrice ?? false}
                        onChange={(e) =>
                          void togglePermission(m, 'canViewCostPrice', e.target.checked)
                        }
                        className="accent-[#2563EB] cursor-pointer disabled:opacity-60"
                      />
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <input
                        type="checkbox"
                        disabled={isOwner}
                        checked={m.permissions?.canAccessBackOffice ?? false}
                        onChange={(e) =>
                          void togglePermission(m, 'canAccessBackOffice', e.target.checked)
                        }
                        className="accent-[#2563EB] cursor-pointer disabled:opacity-60"
                      />
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <input
                        type="checkbox"
                        disabled={isOwner}
                        checked={m.permissions?.canManageStaff ?? false}
                        onChange={(e) =>
                          void togglePermission(m, 'canManageStaff', e.target.checked)
                        }
                        className="accent-[#2563EB] cursor-pointer disabled:opacity-60"
                      />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {!isOwner ? (
                        <button
                          type="button"
                          onClick={() => void deleteStaffMember(m.id)}
                          aria-label={`Remove ${m.name}`}
                          className="p-1.5 rounded hover:bg-red-50 text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <span className="text-[10px] font-medium text-slate-400">Protected</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Staff Accounts Cards (< md) */}
        <div className="md:hidden space-y-2.5 p-3">
          {staff.map((m) => {
            const rawRole = String(m.role || 'cashier').trim().toLowerCase();
            const normalizedRole: StaffRole =
              rawRole === 'super_admin' ||
              rawRole === 'owner' ||
              rawRole === 'admin' ||
              rawRole === 'manager' ||
              rawRole === 'cashier'
                ? (rawRole as StaffRole)
                : 'cashier';
            const isOwner = normalizedRole === 'owner';
            const isEditingPin = editingPinStaffId === m.id;
            const canVoid = Boolean(m.permissions?.canVoid);

            return (
              <div
                key={m.id}
                className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-900 flex flex-wrap items-center gap-1.5">
                      <span className="truncate">{m.name}</span>
                      {isOwner && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#2563EB] uppercase shrink-0">
                          <Crown className="w-3 h-3" />
                          Owner
                        </span>
                      )}
                      {normalizedRole === 'admin' && (
                        <span className="text-[10px] font-bold text-indigo-700 uppercase shrink-0">
                          Admin
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 mt-0.5 truncate">
                      {m.email ?? 'PIN-only account'}
                    </div>
                  </div>
                  {!isOwner ? (
                    <button
                      type="button"
                      onClick={() => void deleteStaffMember(m.id)}
                      aria-label={`Remove ${m.name}`}
                      className="min-w-[38px] min-h-[38px] rounded-lg border border-red-200 bg-red-50 active:bg-red-100 text-red-600 inline-flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  ) : (
                    <span className="px-2 py-1 rounded bg-slate-100 text-[10px] font-semibold text-slate-500 shrink-0">
                      Protected
                    </span>
                  )}
                </div>

                {normalizedRole === 'cashier' && m.activeDeviceId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-emerald-50 border border-emerald-200">
                    <span className="text-[10px] font-semibold text-emerald-700 truncate">
                      1/1 Device: {m.activeDeviceLabel || m.activeDeviceId}
                    </span>
                    <button
                      type="button"
                      onClick={() => void resetCashierDeviceLock(m.id)}
                      className="text-[10px] font-bold text-amber-800 hover:underline inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      Reset
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] uppercase font-semibold text-slate-400 mb-1">
                      Role
                    </label>
                    {isOwner ? (
                      <div className="h-9 px-3 rounded-lg bg-blue-50 border border-blue-200 flex items-center text-xs font-bold text-[#2563EB] uppercase">
                        OWNER
                      </div>
                    ) : (
                      <select
                        value={normalizedRole}
                        onChange={(e) => void handleRoleChange(m, e.target.value as StaffRole)}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                      >
                        <option value="owner">OWNER</option>
                        <option value="admin">ADMIN</option>
                        <option value="manager">MANAGER</option>
                        <option value="cashier">CASHIER</option>
                      </select>
                    )}
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-semibold text-slate-400 mb-1">
                      4-Digit PIN
                    </label>
                    {isEditingPin ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={pinDraft}
                          onChange={(e) =>
                            setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))
                          }
                          placeholder="0000"
                          aria-label={`New 4-digit PIN for ${m.name}`}
                          className="w-full h-9 px-2 rounded-lg border border-[#2563EB] bg-white font-mono text-center text-xs text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            if (!/^\d{4}$/.test(pinDraft)) {
                              showToast('warning', 'PIN must be exactly 4 digits.');
                              return;
                            }
                            await saveStaffMember({ ...m, pin: pinDraft });
                            setEditingPinStaffId(null);
                            setPinDraft('');
                          }}
                          className="h-9 px-2.5 rounded-lg bg-[#2563EB] text-white text-[11px] font-bold shrink-0 cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <div className="h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-600">
                          {m.pin ? m.pin : '••••'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPinStaffId(m.id);
                            setPinDraft(m.pin || '');
                          }}
                          className="text-[11px] font-bold text-[#2563EB] cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Can Void Toggle Switch + Key Permissions */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-semibold text-slate-800">Can Void Bills</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={canVoid}
                      aria-label={`Toggle Can Void for ${m.name}`}
                      disabled={isOwner}
                      onClick={() => void togglePermission(m, 'canVoid', !canVoid)}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                        canVoid ? 'bg-[#2563EB]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                          canVoid ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                    <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isOwner}
                        checked={m.permissions?.canRefund ?? false}
                        onChange={(e) => void togglePermission(m, 'canRefund', e.target.checked)}
                        className="accent-[#2563EB] disabled:opacity-60"
                      />
                      <span>Can Refund</span>
                    </label>
                    <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isOwner}
                        checked={m.permissions?.canViewCostPrice ?? false}
                        onChange={(e) =>
                          void togglePermission(m, 'canViewCostPrice', e.target.checked)
                        }
                        className="accent-[#2563EB] disabled:opacity-60"
                      />
                      <span>View Cost</span>
                    </label>
                    <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isOwner}
                        checked={m.permissions?.canAccessBackOffice ?? false}
                        onChange={(e) =>
                          void togglePermission(m, 'canAccessBackOffice', e.target.checked)
                        }
                        className="accent-[#2563EB] disabled:opacity-60"
                      />
                      <span>Back-Office</span>
                    </label>
                    <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isOwner}
                        checked={m.permissions?.canManageStaff ?? false}
                        onChange={(e) =>
                          void togglePermission(m, 'canManageStaff', e.target.checked)
                        }
                        className="accent-[#2563EB] disabled:opacity-60"
                      />
                      <span>Manage Staff</span>
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] font-medium text-slate-600">Max Discount %</span>
                    <input
                      type="number"
                      disabled={isOwner}
                      min="0"
                      max="100"
                      value={m.permissions?.maxDiscountPercent ?? 10}
                      onChange={(e) =>
                        void togglePermission(
                          m,
                          'maxDiscountPercent',
                          Math.min(100, Math.max(0, Number.parseInt(e.target.value, 10) || 0))
                        )
                      }
                      className="w-20 h-8 px-2 rounded-lg bg-white border border-slate-300 text-center font-mono text-xs text-slate-900 tabular-nums disabled:bg-slate-100"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
