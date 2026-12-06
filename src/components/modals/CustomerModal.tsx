import React, { useMemo, useState } from 'react';
import { Check, Search, UserPlus, Users, X } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { Customer, PriceTier } from '../../types/pos';

interface CustomerModalProps {
  onClose: () => void;
}

export const CustomerModal: React.FC<CustomerModalProps> = ({ onClose }) => {
  const { customers, attachedCustomerId, attachCustomer, saveCustomer } = usePOS();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newTier, setNewTier] = useState<PriceTier>('retail');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
    );
  }, [customers, query]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const customer: Customer = {
      id: `cust-${Date.now()}`,
      name: newName.trim(),
      code: `${newTier === 'wholesale' ? 'WHL' : newTier === 'vip' ? 'VIP' : 'LOY'}-${Math.floor(1000 + Math.random() * 9000)}`,
      phone: newPhone.trim() || '—',
      email: newEmail.trim() || '—',
      isCustomer: true,
      isSupplier: false,
      defaultTier: newTier,
      creditLimit: newTier === 'wholesale' ? 2000 : 500,
      creditBalance: 0,
      loyaltyPoints: 0,
      creditHistory: [],
    };
    await saveCustomer(customer);
    attachCustomer(customer.id);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Select Customer"
    >
      <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-lg md:rounded-xl bg-white border-0 md:border border-slate-200 overflow-hidden shadow-2xl flex flex-col md:max-h-[90vh]">
        <div className="safe-top sticky top-0 z-10 shrink-0 px-4 py-3 md:px-5 md:py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-[#2563EB]" />
            <h2 className="font-display text-base font-bold text-slate-900">Attach Customer</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer modal"
            className="w-10 h-10 md:w-8 md:h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!creating ? (
          <>
            <div className="p-4 md:p-5 space-y-4 flex-1 min-h-0 flex flex-col overflow-hidden">
              <div className="flex items-center gap-2 shrink-0">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search by name, code, or phone..."
                    className="w-full h-11 md:h-10 pl-9 pr-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-[#2563EB]/40"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  className="h-11 md:h-10 px-3.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-[#2563EB] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>New</span>
                </button>
              </div>

              <div className="space-y-2 flex-1 min-h-0 md:max-h-72 overflow-y-auto">
                {filtered.map((cust) => {
                  const selected = cust.id === attachedCustomerId;
                  return (
                    <button
                      key={cust.id}
                      type="button"
                      onClick={() => {
                        attachCustomer(cust.id);
                        onClose();
                      }}
                      className={`w-full p-3.5 rounded-lg border text-left flex items-center justify-between transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#EFF6FF] border-[#2563EB]/40' : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <div>
                        <div className="font-display text-sm font-semibold text-slate-900">
                          {cust.name}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                          {cust.code} · {cust.phone} ·{' '}
                          <span
                            className={
                              cust.defaultTier === 'wholesale'
                                ? 'text-amber-700 font-sans font-semibold' : 'text-slate-700 font-sans'
                            }
                          >
                            {cust.defaultTier === 'wholesale' ? 'Wholesale' : 'Retail'}
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono tabular-nums text-xs font-semibold text-[#2563EB]">
                          {cust.loyaltyPoints} pts
                        </div>
                        {selected && <Check className="w-4 h-4 text-[#2563EB] ml-auto mt-1" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="md:hidden sticky bottom-0 z-10 shrink-0 px-4 pt-2.5 pb-safe bg-slate-50 border-t border-slate-200">
              <button
                type="button"
                onClick={onClose}
                className="w-full h-11 rounded-lg bg-white border border-slate-300 text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Close
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleCreate} className="flex-1 min-h-0 flex flex-col">
            <div className="p-4 md:p-5 space-y-3 flex-1 min-h-0 overflow-y-auto">
              <div>
                <label htmlFor="new-cust-name" className="block text-xs text-slate-700 mb-1">
                  Customer / Business Name
                </label>
                <input
                  id="new-cust-name"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full h-11 md:h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-cust-phone" className="block text-xs text-slate-700 mb-1">
                    Phone
                  </label>
                  <input
                    id="new-cust-phone"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    className="w-full h-11 md:h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="new-cust-tier" className="block text-xs text-slate-700 mb-1">
                    Default Price Tier
                  </label>
                  <select
                    id="new-cust-tier"
                    value={newTier}
                    onChange={(e) => setNewTier(e.target.value as PriceTier)}
                    className="w-full h-11 md:h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
                  >
                    <option value="retail">Retail</option>
                    <option value="wholesale">Wholesale</option>
                    <option value="vip">VIP</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="new-cust-email" className="block text-xs text-slate-700 mb-1">
                  Email
                </label>
                <input
                  id="new-cust-email"
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full h-11 md:h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
                />
              </div>
            </div>
            <div className="sticky bottom-0 z-10 shrink-0 px-4 pt-3 pb-safe md:px-5 md:py-4 bg-white border-t border-slate-200 md:border-t-0 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="flex-1 h-11 md:h-10 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Back
              </button>
              <button
                type="submit"
                className="flex-1 h-11 md:h-10 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-xs cursor-pointer"
              >
                Save & Attach
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
