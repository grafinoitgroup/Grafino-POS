import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Delete, KeyRound, LogOut, Store, UserCheck } from 'lucide-react';
import { usePOS } from '../../context/POSContext';

export const PinLockScreen: React.FC = () => {
  const {
    activeStore,
    activeRegister,
    staff,
    unlockWithPin,
    logoutCompletely,
  } = usePOS();

  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const unlockingRef = useRef(false);

  const attemptUnlock = useCallback(
    async (code: string) => {
      if (unlockingRef.current) return;
      unlockingRef.current = true;
      setUnlocking(true);
      try {
        const result = await unlockWithPin(code);
        if (!result.ok) {
          setError(result.error ?? 'Incorrect PIN');
          setPin('');
        }
      } finally {
        unlockingRef.current = false;
        setUnlocking(false);
      }
    },
    [unlockWithPin]
  );

  const handleDigit = useCallback(
    (digit: string) => {
      if (unlockingRef.current) return;
      setError(null);
      setPin((prev) => {
        if (prev.length >= 4) return prev;
        const next = prev + digit;
        if (next.length === 4) {
          window.setTimeout(() => {
            void attemptUnlock(next);
          }, 90);
        }
        return next;
      });
    },
    [attemptUnlock]
  );

  const handleBackspace = useCallback(() => {
    if (unlockingRef.current) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  }, []);

  const handleClear = useCallback(() => {
    if (unlockingRef.current) return;
    setError(null);
    setPin('');
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (unlockingRef.current) return;
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClear();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDigit, handleBackspace, handleClear]);

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <main className="min-h-[100dvh] lg:min-h-screen bg-[#F4F6F9] text-[#0F172A] flex flex-col overflow-y-auto">
      <header className="safe-top shrink-0 min-h-14 lg:h-14 bg-white border-b border-slate-200 px-4 lg:px-6 py-2 lg:py-0 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-[#2563EB] flex items-center justify-center text-white">
            <Store className="w-4 h-4 stroke-[2.25]" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            Grafino POS
          </span>
        </div>

        <div className="flex items-center gap-3 lg:gap-4 text-xs text-slate-600 min-w-0">
          <span className="truncate">
            {activeStore.name} · <strong className="text-slate-900">{activeRegister.name}</strong>
          </span>
          <button
            type="button"
            onClick={() => void logoutCompletely()}
            className="flex items-center gap-1.5 text-slate-500 hover:text-slate-900 transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex items-start md:items-center justify-center py-4 px-4 pb-safe lg:p-6 overflow-y-auto">
        <div className="w-full max-w-3xl grid grid-cols-1 md:grid-cols-12 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xl">
          {/* Left Side: PIN Pad */}
          <section className="md:col-span-7 p-5 md:p-8 flex flex-col items-center justify-center">
            <div className="flex items-center gap-2 text-[#2563EB] mb-2">
              <KeyRound className="w-5 h-5" />
              <span className="text-xs font-semibold tracking-wide">Cashier Lock Screen</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900">Enter 4-Digit PIN</h1>
            <p className="mt-1 text-xs text-slate-500 text-center">
              {activeRegister.name} ({activeRegister.code}) · Type on keyboard or tap keypad
            </p>

            {/* PIN Indicator Dots */}
            <div
              className="mt-5 md:mt-6 flex items-center gap-4"
              aria-label={`PIN entry: ${pin.length} of 4 digits entered`}
            >
              {[0, 1, 2, 3].map((slot) => (
                <div
                  key={slot}
                  className={`w-12 h-14 rounded-lg border flex items-center justify-center font-mono text-2xl font-bold transition-colors ${
                    pin.length > slot
                      ? 'bg-[#EFF6FF] border-[#2563EB] text-[#2563EB]'
                      : 'bg-slate-50 border-slate-300 text-slate-400'
                  }`}
                >
                  {pin.length > slot ? '•' : ''}
                </div>
              ))}
            </div>

            {error && (
              <div
                role="alert"
                className="mt-4 w-full max-w-xs px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 text-center font-medium"
              >
                {error}
              </div>
            )}

            {/* Tactile 3x4 Keypad */}
            <div className="mt-5 md:mt-6 grid grid-cols-3 gap-2.5 w-full max-w-xs">
              {keys.map((digit) => (
                <button
                  key={digit}
                  type="button"
                  disabled={unlocking}
                  onClick={() => handleDigit(digit)}
                  aria-label={`PIN digit ${digit}`}
                  className="min-h-[56px] h-14 rounded-lg bg-slate-50 hover:bg-[#EFF6FF] active:bg-[#2563EB] active:text-white disabled:opacity-50 border border-slate-200 font-mono tabular-nums text-xl font-semibold text-slate-900 transition-colors cursor-pointer"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                disabled={unlocking}
                onClick={handleClear}
                aria-label="Clear PIN"
                className="min-h-[56px] h-14 rounded-lg bg-slate-50 hover:bg-red-50 disabled:opacity-50 border border-slate-200 text-xs font-semibold text-slate-600 hover:text-red-700 transition-colors cursor-pointer"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={unlocking}
                onClick={() => handleDigit('0')}
                aria-label="PIN digit 0"
                className="min-h-[56px] h-14 rounded-lg bg-slate-50 hover:bg-[#EFF6FF] active:bg-[#2563EB] active:text-white disabled:opacity-50 border border-slate-200 font-mono tabular-nums text-xl font-semibold text-slate-900 transition-colors cursor-pointer"
              >
                0
              </button>
              <button
                type="button"
                disabled={unlocking}
                onClick={handleBackspace}
                aria-label="Backspace PIN"
                className="min-h-[56px] h-14 rounded-lg bg-slate-50 hover:bg-slate-100 disabled:opacity-50 border border-slate-200 flex items-center justify-center text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <Delete className="w-5 h-5" />
              </button>
            </div>
          </section>

          {/* Right Side: Store Staff Directory */}
          <aside className="md:col-span-5 bg-slate-50 p-5 md:p-6 border-t md:border-t-0 md:border-l border-slate-200 flex flex-col justify-between">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#2563EB]" />
                <span>{activeStore.name} Staff</span>
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Enter your assigned 4-digit staff PIN to start checkout.
              </p>

              <div className="mt-5 space-y-2.5 max-h-72 overflow-y-auto">
                {staff
                  .filter((m) => m.active)
                  .map((member) => (
                    <div
                      key={member.id}
                      className="w-full p-3 rounded-lg border bg-white border-slate-200 text-left"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm text-slate-900">{member.name}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 capitalize">
                        {member.role}
                        {member.role === 'owner' || member.role === 'admin'
                          ? ' · Full Store Access'
                          : member.role === 'manager'
                            ? ' · Back-Office & Approvals'
                            : ' · POS Main Screen Only'}
                      </div>
                    </div>
                  ))}
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-200 text-xs text-slate-500">
              Owner, Admin, or Manager PIN is required for Order Voids and Refunds.
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
};
