import React, { useState } from 'react';
import { Delete, ShieldAlert, X } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { StaffMember } from '../../types/pos';
import { authenticateStaffByPin, canAuthorizeSupervisorAction } from '../../utils/posEngine';

interface SupervisorPinModalProps {
  actionTitle: string;
  actionDescription: string;
  confirmLabel: string;
  onAuthorized: (supervisor: StaffMember, reason?: string) => Promise<void> | void;
  onClose: () => void;
}

export const SupervisorPinModal: React.FC<SupervisorPinModalProps> = ({
  actionTitle,
  actionDescription,
  confirmLabel,
  onAuthorized,
  onClose,
}) => {
  const { staff } = usePOS();
  const [pin, setPin] = useState('');
  const [reason, setReason] = useState('Customer changed mind');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleDigit = (d: string) => {
    setError(null);
    setPin((prev) => (prev.length < 4 ? prev + d : prev));
  };

  const handleAuthorize = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);

    const matched = authenticateStaffByPin(pin, staff);
    if (!matched) {
      setError('Invalid 4-digit PIN.');
      setPin('');
      return;
    }

    if (!canAuthorizeSupervisorAction(matched)) {
      setError(
        `${matched.name} (${matched.role}) does not have Supervisor authority. Enter Owner (1234), Admin (1000), or Manager (2222) PIN.`
      );
      setPin('');
      return;
    }

    setSubmitting(true);
    try {
      await onAuthorized(matched, reason);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={actionTitle}
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xl text-slate-900">
        <div className="px-5 py-4 bg-red-50 border-b border-red-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 text-[#DC2626]" />
            <h2 className="font-display text-base font-bold text-slate-900">{actionTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cancel supervisor authorization"
            className="w-8 h-8 rounded-lg hover:bg-red-100 flex items-center justify-center text-slate-600 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleAuthorize} className="p-5 space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">{actionDescription}</p>

          <div>
            <label
              htmlFor="void-reason-input"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Reason
            </label>
            <input
              id="void-reason-input"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-red-500"
            />
          </div>

          <div>
            <label
              htmlFor="supervisor-pin-input"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Supervisor 4-Digit PIN
            </label>
            <input
              id="supervisor-pin-input"
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={pin}
              onChange={(e) => {
                setError(null);
                setPin(e.target.value.replace(/\D/g, '').slice(0, 4));
              }}
              placeholder="••••"
              className="w-full h-11 px-4 rounded-lg bg-slate-50 border border-slate-300 font-mono text-center tracking-[0.5em] text-xl font-bold text-slate-900 focus:outline-none focus:border-red-500"
            />
          </div>

          {/* Compact Touch Keypad */}
          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleDigit(d)}
                aria-label={`Supervisor PIN digit ${d}`}
                className="h-11 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 font-mono text-base font-semibold text-slate-900 cursor-pointer"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPin('')}
              className="h-11 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => handleDigit('0')}
              aria-label="Supervisor PIN digit 0"
              className="h-11 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 font-mono text-base font-semibold text-slate-900 cursor-pointer"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => setPin((p) => p.slice(0, -1))}
              aria-label="Backspace supervisor PIN"
              className="h-11 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
            >
              <Delete className="w-4 h-4" />
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium"
            >
              {error}
            </div>
          )}

          <div className="pt-2 flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-11 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pin.length !== 4 || submitting}
              className="flex-1 h-11 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-45 text-white font-display font-bold text-sm cursor-pointer"
            >
              {submitting ? 'Authorizing...' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
