import React, { useState } from 'react';
import { ArrowRight, Building2, LogOut, Monitor, Store } from 'lucide-react';
import { usePOS } from '../../context/POSContext';

export const TerminalSetupScreen: React.FC = () => {
  const {
    branches,
    activeBranch,
    activeRegister,
    openingFloat,
    selectTerminal,
    logoutCompletely,
    isDemoMode,
    adminEmail,
  } = usePOS();

  const [selectedBranchId, setSelectedBranchId] = useState(activeBranch.id);
  const currentBranch = branches.find((b) => b.id === selectedBranchId) ?? branches[0];
  const [selectedRegisterId, setSelectedRegisterId] = useState(
    currentBranch.registers.some((r) => r.id === activeRegister.id)
      ? activeRegister.id
      : currentBranch.registers[0].id
  );
  const [floatInput, setFloatInput] = useState(openingFloat.toFixed(2));

  const handleBranchChange = (branchId: string) => {
    setSelectedBranchId(branchId);
    const nextBranch = branches.find((b) => b.id === branchId);
    if (nextBranch && nextBranch.registers[0]) {
      setSelectedRegisterId(nextBranch.registers[0].id);
    }
  };

  const handleContinue = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedFloat = Number.parseFloat(floatInput);
    selectTerminal(
      selectedBranchId,
      selectedRegisterId,
      Number.isNaN(parsedFloat) ? 0 : Math.max(0, parsedFloat)
    );
  };

  return (
    <main className="min-h-screen bg-[#F4F6F9] text-[#0F172A] flex flex-col">
      <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#2563EB] flex items-center justify-center text-white">
            <Store className="w-4 h-4 stroke-[2.25]" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            Grafino POS
          </span>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-600">
          <span>{isDemoMode ? 'Demo Workspace' : adminEmail}</span>
          <button
            type="button"
            onClick={() => void logoutCompletely()}
            className="flex items-center gap-1.5 text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex items-center justify-center p-6">
        <form
          onSubmit={handleContinue}
          className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl p-8 shadow-xl space-y-6"
        >
          <div>
            <p className="text-xs font-semibold text-[#2563EB]">Step 1 of 2 · Terminal Binding</p>
            <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
              Select Branch & Cash Register
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Bind this device to a supermarket branch and checkout counter for shift tracking and
              Z-Report reconciliation.
            </p>
          </div>

          {/* Branch Selection */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-2">Store Branch</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {branches.map((branch) => {
                const selected = branch.id === selectedBranchId;
                return (
                  <button
                    key={branch.id}
                    type="button"
                    onClick={() => handleBranchChange(branch.id)}
                    aria-pressed={selected}
                    className={`p-4 rounded-lg border text-left transition-all cursor-pointer ${
                      selected
                        ? 'bg-[#EFF6FF] border-[#2563EB] text-slate-900'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-display font-semibold text-sm">
                      <Building2
                        className={`w-4 h-4 ${selected ? 'text-[#2563EB]' : 'text-slate-400'}`}
                      />
                      <span>{branch.name}</span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-500">{branch.address}</p>
                    <p className="mt-1 font-mono text-[11px] text-slate-400">{branch.taxNumber}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cash Register Selection */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-2">Cash Register</span>
            <div className="grid grid-cols-2 gap-3">
              {currentBranch.registers.map((reg) => {
                const selected = reg.id === selectedRegisterId;
                return (
                  <button
                    key={reg.id}
                    type="button"
                    onClick={() => setSelectedRegisterId(reg.id)}
                    aria-pressed={selected}
                    className={`p-4 rounded-lg border text-left transition-all cursor-pointer ${
                      selected
                        ? 'bg-[#EFF6FF] border-[#2563EB] text-slate-900'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 font-display font-semibold text-sm">
                        <Monitor
                          className={`w-4 h-4 ${selected ? 'text-[#2563EB]' : 'text-slate-400'}`}
                        />
                        <span>{reg.name}</span>
                      </div>
                      <span className="font-mono text-xs text-slate-500">{reg.code}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Opening Drawer Float */}
          <div>
            <label
              htmlFor="opening-float-input"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Opening Cash Drawer Float ($)
            </label>
            <input
              id="opening-float-input"
              type="number"
              min="0"
              step="0.01"
              value={floatInput}
              onChange={(e) => setFloatInput(e.target.value)}
              className="w-full sm:w-56 h-11 px-3.5 rounded-lg bg-white border border-slate-300 font-mono tabular-nums text-base text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
            />
          </div>

          <div className="pt-2 flex items-center justify-end border-t border-slate-200">
            <button
              type="submit"
              className="h-11 px-6 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-semibold text-sm flex items-center gap-2 transition-colors cursor-pointer shadow-sm"
            >
              <span>Continue to Cashier PIN</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </main>
  );
};
