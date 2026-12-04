import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  KeyRound,
  Loader2,
  Lock,
  Save,
  ShieldCheck,
  Unlock,
  Wifi,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import {
  AI_DISPLAY_NAME,
  checkServerGeminiStatus,
  getAIQuotaStatus,
  isServerGeminiKeyConfigured,
  maskApiKey,
  testGrafinoAIConnection,
} from '../../utils/aiImportEngine';
import { authenticateStaffByPin, canAuthorizeSupervisorAction } from '../../utils/posEngine';

interface GrafinoAIStatusCardProps {
  compact?: boolean;
}

export const GrafinoAIStatusCard: React.FC<GrafinoAIStatusCardProps> = ({ compact = false }) => {
  const { aiConfig, staff, activeCashier, isSuperAdmin, updateTerminalAIApiKey } = usePOS();

  const [unlocked, setUnlocked] = useState<boolean>(() => isSuperAdmin);
  const [pinInput, setPinInput] = useState<string>('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifyingPin, setVerifyingPin] = useState<boolean>(false);

  const [testingConn, setTestingConn] = useState<boolean>(false);
  const [connResult, setConnResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [overrideKeyInput, setOverrideKeyInput] = useState<string>('');
  const [savingKey, setSavingKey] = useState<boolean>(false);
  const [keyStatus, setKeyStatus] = useState<{ ok: boolean; message: string } | null>(null);

  const [serverKeyReady, setServerKeyReady] = useState<boolean>(() => isServerGeminiKeyConfigured());

  useEffect(() => {
    let active = true;
    void checkServerGeminiStatus().then((configured) => {
      if (active) setServerKeyReady(configured);
    });
    return () => {
      active = false;
    };
  }, []);

  const quota = useMemo(() => getAIQuotaStatus(aiConfig), [aiConfig]);
  const hasShopKey = aiConfig.apiKey.trim().length > 0;
  const isActive = Boolean(aiConfig.enabled && (hasShopKey || serverKeyReady));
  const maskedKey = useMemo(
    () => (hasShopKey ? maskApiKey(aiConfig.apiKey) : serverKeyReady ? 'Server-managed key' : 'Not configured'),
    [aiConfig.apiKey, hasShopKey, serverKeyReady]
  );

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    const cleanPin = pinInput.trim();
    if (cleanPin.length !== 4) {
      setPinError('Enter a 4-digit Supervisor or Admin PIN.');
      return;
    }

    setVerifyingPin(true);
    try {
      const matched = await authenticateStaffByPin(cleanPin, staff);
      if (!matched) {
        setPinError('Invalid PIN. Supervisor or Admin PIN is required.');
        return;
      }
      if (!canAuthorizeSupervisorAction(matched)) {
        setPinError(`${matched.name} (${matched.role}) does not have Supervisor/Admin access.`);
        return;
      }
      setUnlocked(true);
      setPinInput('');
    } finally {
      setVerifyingPin(false);
    }
  };

  const handleTestConnection = async () => {
    setConnResult(null);
    const keyToTest =
      aiConfig.allowOwnerOverride && overrideKeyInput.trim()
        ? overrideKeyInput.trim()
        : aiConfig.apiKey;
    if (!keyToTest.trim() && !serverKeyReady) {
      setConnResult({
        ok: false,
        message: `${AI_DISPLAY_NAME} API key is not configured for this shop.`,
      });
      return;
    }
    setTestingConn(true);
    try {
      const res = await testGrafinoAIConnection(keyToTest, aiConfig.model);
      setConnResult({ ok: res.ok, message: res.message });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSaveOverrideKey = async () => {
    setKeyStatus(null);
    if (!overrideKeyInput.trim()) {
      setKeyStatus({ ok: false, message: 'Enter a new API key before saving.' });
      return;
    }
    setSavingKey(true);
    try {
      const res = await updateTerminalAIApiKey(overrideKeyInput.trim());
      if (res.ok) {
        setOverrideKeyInput('');
        setKeyStatus({ ok: true, message: `${AI_DISPLAY_NAME} API key updated successfully.` });
      } else {
        setKeyStatus({ ok: false, message: res.error ?? 'Could not save API key.' });
      }
    } finally {
      setSavingKey(false);
    }
  };

  const progressColorClass =
    quota.tone === 'exhausted'
      ? '[&::-webkit-progress-value]:bg-red-500 [&::-moz-progress-bar]:bg-red-500'
      : quota.tone === 'low'
        ? '[&::-webkit-progress-value]:bg-amber-500 [&::-moz-progress-bar]:bg-amber-500'
        : '[&::-webkit-progress-value]:bg-emerald-500 [&::-moz-progress-bar]:bg-emerald-500';

  return (
    <div
      data-testid="grafino-ai-status-card"
      className={`bg-white border border-slate-200 rounded-xl ${compact ? 'p-4' : 'p-4'} space-y-3 text-xs`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#EFF6FF] border border-blue-200 text-[#2563EB] flex items-center justify-center">
            <Cpu className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900">{AI_DISPLAY_NAME} Status</div>
            <div className="text-[11px] text-slate-500">
              Bulk import intelligence and monthly credit allocation
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`px-2 py-0.5 rounded border text-[11px] font-bold ${
              isActive
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-slate-100 border-slate-200 text-slate-600'
            }`}
          >
            {isActive ? 'Active' : 'Inactive'}
          </span>
          {unlocked && !isSuperAdmin && (
            <button
              type="button"
              onClick={() => {
                setUnlocked(false);
                setConnResult(null);
                setKeyStatus(null);
              }}
              className="h-7 px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-600 inline-flex items-center gap-1 cursor-pointer"
            >
              <Lock className="w-3 h-3" />
              <span>Lock</span>
            </button>
          )}
        </div>
      </div>

      {/* Supervisor / Admin PIN Protection Gate */}
      {!unlocked ? (
        <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 space-y-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-slate-800">Supervisor / Admin PIN Required</div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Enter an Owner, Admin, or Manager 4-digit PIN to inspect {AI_DISPLAY_NAME} quota,
                test connectivity, or manage key settings.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                setPinError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleUnlock(e);
                }
              }}
              placeholder="4-digit PIN"
              aria-label="Supervisor or Admin PIN"
              className="w-32 h-9 px-3 rounded-lg bg-white border border-slate-300 font-mono text-sm font-bold tracking-widest text-slate-900 focus:outline-none focus:border-[#2563EB]"
            />
            <button
              type="button"
              disabled={verifyingPin || pinInput.length !== 4}
              onClick={(e) => void handleUnlock(e)}
              className="h-9 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {verifyingPin ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Unlock className="w-3.5 h-3.5" />
              )}
              <span>Unlock Status</span>
            </button>
            {activeCashier && canAuthorizeSupervisorAction(activeCashier) && (
              <span className="text-[11px] text-slate-500">
                Signed in as {activeCashier.name}
              </span>
            )}
          </div>

          {pinError && (
            <div className="text-[11px] text-red-700 font-medium flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{pinError}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {/* Live Credit Progress Bar */}
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800 tabular-nums">
                {quota.remainingCredits} / {quota.monthlyCredits} Credits Left |{' '}
                {quota.creditsPerAction} credits per use
              </span>
              <span
                className={`text-[11px] font-bold tabular-nums ${
                  quota.tone === 'exhausted'
                    ? 'text-red-600'
                    : quota.tone === 'low'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                {quota.remainingPercent}% remaining
              </span>
            </div>
            <progress
              value={quota.remainingCredits}
              max={Math.max(1, quota.monthlyCredits)}
              aria-label={`${AI_DISPLAY_NAME} remaining credits`}
              className={`w-full h-2 rounded-full overflow-hidden appearance-none [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:rounded-full ${progressColorClass}`}
            />
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
              <span>Used this month: {quota.usedCredits} credits</span>
              <span>Cycle: {aiConfig.quotaResetMonth}</span>
            </div>
          </div>

          {/* Masked API Key + Test Connection */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <KeyRound className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                  Configured API Key
                </div>
                <div className="font-mono font-bold text-slate-900 select-none">{maskedKey}</div>
              </div>
            </div>

            <button
              type="button"
              disabled={testingConn || (!hasShopKey && !serverKeyReady)}
              onClick={() => void handleTestConnection()}
              className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {testingConn ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
              ) : (
                <Wifi className="w-3.5 h-3.5 text-[#2563EB]" />
              )}
              <span>{testingConn ? 'Testing...' : 'Test Connection'}</span>
            </button>
          </div>

          {connResult && (
            <div
              className={`px-3 py-2 rounded-lg border text-[11px] font-medium flex items-start gap-2 ${
                connResult.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {connResult.ok ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-600" />
              )}
              <span>{connResult.message}</span>
            </div>
          )}

          {/* Optional Owner API Key Override (shown ONLY if allowOwnerOverride === true) */}
          {aiConfig.allowOwnerOverride && (
            <div className="pt-2 border-t border-slate-200 space-y-2">
              <label
                htmlFor="owner-ai-key-override"
                className="block text-[11px] font-semibold text-slate-700"
              >
                Replace Shop API Key (Owner Override Enabled)
              </label>
              <div className="flex gap-2">
                <input
                  id="owner-ai-key-override"
                  type="password"
                  value={overrideKeyInput}
                  onChange={(e) => {
                    setOverrideKeyInput(e.target.value);
                    setKeyStatus(null);
                  }}
                  placeholder="Enter new API key..."
                  className="flex-1 h-9 px-3 rounded-lg bg-white border border-slate-300 font-mono text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                />
                <button
                  type="button"
                  disabled={savingKey || !overrideKeyInput.trim()}
                  onClick={() => void handleSaveOverrideKey()}
                  className="h-9 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {savingKey ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>Save Key</span>
                </button>
              </div>
              {keyStatus && (
                <div
                  className={`text-[11px] font-medium ${
                    keyStatus.ok ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {keyStatus.message}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
