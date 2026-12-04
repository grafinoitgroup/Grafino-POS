import React, { useMemo, useState } from 'react';
import { CheckCircle2, History, Loader2, Plus, X } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { StoreTenant } from '../../types/pos';
import { AI_DISPLAY_NAME, getAIQuotaStatus, normalizeAIConfig } from '../../utils/aiImportEngine';

interface IncreaseAIQuotaModalProps {
  store: StoreTenant;
  onClose: () => void;
}

const PRESET_CREDITS = [50, 100, 250, 500] as const;

export const IncreaseAIQuotaModal: React.FC<IncreaseAIQuotaModalProps> = ({ store, onClose }) => {
  const { increaseStoreAIQuota } = usePOS();

  const config = useMemo(() => normalizeAIConfig(store.aiConfig), [store.aiConfig]);
  const quota = useMemo(() => getAIQuotaStatus(config), [config]);

  const [creditsInput, setCreditsInput] = useState<string>('100');
  const [resetUsedCredits, setResetUsedCredits] = useState<boolean>(false);
  const [adminNote, setAdminNote] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const parsedCreditsToAdd = useMemo(() => {
    const n = Number.parseInt(creditsInput, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [creditsInput]);

  const projectedMonthlyQuota = config.monthlyCredits + parsedCreditsToAdd;
  const projectedRemaining = Math.max(
    0,
    projectedMonthlyQuota - (resetUsedCredits ? 0 : config.usedCredits)
  );

  const recentHistory = useMemo(() => {
    const list = config.quotaHistory ?? [];
    return [...list].reverse().slice(0, 5);
  }, [config.quotaHistory]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (parsedCreditsToAdd <= 0) {
      setError('Enter a positive integer credit amount to add.');
      return;
    }

    setSaving(true);
    try {
      const res = await increaseStoreAIQuota(store.id, {
        creditsToAdd: parsedCreditsToAdd,
        resetUsedCredits,
        note: adminNote.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.error ?? 'Could not increase quota.');
        return;
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Increase ${AI_DISPLAY_NAME} Quota`}
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display font-bold text-sm text-slate-900">
                Increase {AI_DISPLAY_NAME} Quota
              </h3>
              <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 font-mono text-[11px] font-bold text-blue-800">
                {store.shopCode || store.code}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">{store.name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Current Quota Stats */}
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">Monthly Limit</div>
              <div className="mt-0.5 font-display text-lg font-bold text-slate-900 tabular-nums">
                {quota.monthlyCredits}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">Used Credits</div>
              <div className="mt-0.5 font-display text-lg font-bold text-slate-800 tabular-nums">
                {quota.usedCredits}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">Remaining</div>
              <div
                className={`mt-0.5 font-display text-lg font-bold tabular-nums ${
                  quota.tone === 'exhausted'
                    ? 'text-red-600'
                    : quota.tone === 'low'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                {quota.remainingCredits}
              </div>
            </div>
          </div>

          {/* Quick Top-Up Presets */}
          <div>
            <div className="text-xs font-semibold text-slate-700 mb-2">Quick Top-Up Presets</div>
            <div className="grid grid-cols-4 gap-2">
              {PRESET_CREDITS.map((preset) => {
                const selected = parsedCreditsToAdd === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setCreditsInput(String(preset));
                      setError(null);
                    }}
                    className={`h-9 rounded-lg border text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#2563EB] border-[#2563EB] text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    +{preset}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Credits Input */}
          <div>
            <label
              htmlFor="custom-credits-to-add"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Custom Credits to Add
            </label>
            <input
              id="custom-credits-to-add"
              type="number"
              min={1}
              step={1}
              required
              value={creditsInput}
              onChange={(e) => {
                setCreditsInput(e.target.value.replace(/[^\d]/g, ''));
                setError(null);
              }}
              placeholder="Enter positive integer (e.g. 100)"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono font-bold text-slate-900 tabular-nums focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
            />
          </div>

          {/* Live Quota Preview */}
          <div className="p-3 rounded-lg bg-[#EFF6FF] border border-blue-200 text-xs space-y-1">
            <div className="font-semibold text-[#1D4ED8] tabular-nums">
              New Monthly Quota: {config.monthlyCredits} -&gt; {projectedMonthlyQuota} Credits
            </div>
            <div className="text-slate-600 tabular-nums">
              Remaining after top-up: <strong>{projectedRemaining} Credits</strong> (
              {Math.floor(projectedRemaining / Math.max(1, config.creditsPerAction))} bulk imports at{' '}
              {config.creditsPerAction} credits/use)
            </div>
          </div>

          {/* Reset Used Credits Option */}
          <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={resetUsedCredits}
              onChange={(e) => setResetUsedCredits(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 accent-[#2563EB]"
            />
            <span className="font-medium">Reset Used Credits to 0</span>
          </label>

          {/* Admin Note */}
          <div>
            <label htmlFor="quota-admin-note" className="block text-xs font-semibold text-slate-700 mb-1">
              Admin Note (Optional)
            </label>
            <input
              id="quota-admin-note"
              type="text"
              value={adminNote}
              onChange={(e) => setAdminNote(e.target.value)}
              placeholder="e.g. Paid Rs. 1,500 top-up"
              maxLength={160}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {error}
            </div>
          )}

          {/* Recent Quota Top-Up Audit Trail */}
          {recentHistory.length > 0 && (
            <div className="pt-2 border-t border-slate-200 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <History className="w-3.5 h-3.5" />
                <span>Recent Top-Up History</span>
              </div>
              <div className="max-h-28 overflow-y-auto space-y-1">
                {recentHistory.map((item, idx) => (
                  <div
                    key={`${item.timestamp}-${idx}`}
                    className="px-2.5 py-1.5 rounded bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-emerald-700 tabular-nums">
                        +{item.addedCredits}
                      </span>{' '}
                      <span className="text-slate-600 tabular-nums">
                        (Limit: {item.newMonthlyLimit})
                      </span>
                      {item.note && (
                        <span className="text-slate-500"> | {item.note}</span>
                      )}
                    </div>
                    <span className="text-slate-400 shrink-0 tabular-nums">
                      {new Date(item.timestamp).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Footer Actions */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || parsedCreditsToAdd <= 0}
              className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving Quota...</span>
                </>
              ) : (
                <>
                  {parsedCreditsToAdd > 0 ? (
                    <Plus className="w-3.5 h-3.5" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>Add +{parsedCreditsToAdd} Credits</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
