import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Repeat,
  ScanLine,
  X,
} from 'lucide-react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';

export interface CameraScanResult {
  ok: boolean;
  message?: string;
}

export interface CameraBarcodeScannerModalProps {
  onScan: (barcode: string) => CameraScanResult | void;
  onClose: () => void;
  defaultContinuous?: boolean;
  cartItemCount?: number;
  cartTotalFormatted?: string;
}

const SAME_BARCODE_COOLDOWN_MS = 1200;

const SUPPORTED_BARCODE_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.QR_CODE,
];

interface ScanFeedbackToast {
  id: number;
  ok: boolean;
  barcode: string;
  message: string;
}

export const CameraBarcodeScannerModal: React.FC<CameraBarcodeScannerModalProps> = ({
  onScan,
  onClose,
  defaultContinuous = true,
  cartItemCount,
  cartTotalFormatted,
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const readerElementId = `grafino-barcode-camera-${reactId}`;

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const hasScannedSingleRef = useRef(false);
  const lastScannedRef = useRef<{ code: string; at: number } | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  const [continuousMode, setContinuousMode] = useState<boolean>(defaultContinuous);
  const continuousModeRef = useRef<boolean>(defaultContinuous);
  continuousModeRef.current = continuousMode;

  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);
  onScanRef.current = onScan;
  onCloseRef.current = onClose;

  const [starting, setStarting] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [scanFlash, setScanFlash] = useState<'none' | 'success' | 'warning'>('none');
  const [scanToast, setScanToast] = useState<ScanFeedbackToast | null>(null);
  const [sessionScanCount, setSessionScanCount] = useState(0);

  const playScanBeepAndVibrate = useCallback((isSuccess = true): void => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(isSuccess ? 65 : [45, 40, 45]);
      }
    } catch {
      // ignore unsupported vibration
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      let ctx = audioCtxRef.current;
      if (!ctx || ctx.state === 'closed') {
        ctx = new AudioCtx();
        audioCtxRef.current = ctx;
      }
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isSuccess ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(isSuccess ? 1046.5 : 392, ctx.currentTime);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (isSuccess ? 0.11 : 0.16));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + (isSuccess ? 0.12 : 0.17));
    } catch {
      // ignore audio autoplay restrictions
    }
  }, []);

  const triggerScanFeedback = useCallback((ok: boolean, barcode: string, message?: string) => {
    if (!isMountedRef.current) return;

    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }

    setScanFlash(ok ? 'success' : 'warning');
    setScanToast({
      id: Date.now(),
      ok,
      barcode,
      message: message || (ok ? `Added ${barcode} to cart` : `No item found for ${barcode}`),
    });

    flashTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) {
        setScanFlash('none');
      }
    }, 360);

    toastTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) {
        setScanToast(null);
      }
    }, 1800);
  }, []);

  const stopCameraCleanly = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (!instance) return;
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
    } catch {
      // ignore if already stopped
    }
    try {
      instance.clear();
    } catch {
      // ignore cleanup issues
    }
  }, []);

  const handleClose = useCallback(() => {
    void stopCameraCleanly().finally(() => {
      onCloseRef.current();
    });
  }, [stopCameraCleanly]);

  const handleModeChange = useCallback((nextContinuous: boolean) => {
    setContinuousMode(nextContinuous);
    continuousModeRef.current = nextContinuous;
    hasScannedSingleRef.current = false;
    lastScannedRef.current = null;
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => undefined);
      }
    };
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    hasScannedSingleRef.current = false;
    lastScannedRef.current = null;
    setStarting(true);
    setErrorMsg(null);

    let cancelled = false;

    const startScanner = async () => {
      await stopCameraCleanly();
      if (cancelled) return;

      const host = document.getElementById(readerElementId);
      if (!host) return;

      const scanner = new Html5Qrcode(readerElementId, {
        verbose: false,
        formatsToSupport: SUPPORTED_BARCODE_FORMATS,
      });
      scannerRef.current = scanner;

      const scanConfig = {
        fps: 12,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const width = Math.min(300, Math.max(180, Math.floor(viewfinderWidth * 0.78)));
          const height = Math.min(180, Math.max(120, Math.floor(viewfinderHeight * 0.48)));
          return { width, height };
        },
        aspectRatio: 4 / 3,
      };

      const onDecodedSuccess = (decodedText: string) => {
        const cleanCode = decodedText.trim();
        if (!cleanCode) return;

        if (continuousModeRef.current) {
          const now = Date.now();
          const prev = lastScannedRef.current;
          if (prev && prev.code === cleanCode && now - prev.at < SAME_BARCODE_COOLDOWN_MS) {
            return;
          }
          lastScannedRef.current = { code: cleanCode, at: now };

          const result = onScanRef.current(cleanCode);
          const ok = result ? result.ok : true;
          playScanBeepAndVibrate(ok);
          if (ok && isMountedRef.current) {
            setSessionScanCount((count) => count + 1);
          }
          triggerScanFeedback(ok, cleanCode, result?.message);
          return;
        }

        if (hasScannedSingleRef.current) return;
        hasScannedSingleRef.current = true;
        playScanBeepAndVibrate(true);
        void stopCameraCleanly().finally(() => {
          if (isMountedRef.current) {
            onScanRef.current(cleanCode);
            onCloseRef.current();
          }
        });
      };

      const onDecodedError = () => {
        // Ignore continuous frame decode misses
      };

      try {
        await scanner.start(
          { facingMode: 'environment' },
          scanConfig,
          onDecodedSuccess,
          onDecodedError
        );
      } catch (envErr) {
        if (cancelled) return;
        try {
          const cameras = await Html5Qrcode.getCameras();
          if (!cameras || cameras.length === 0) {
            throw envErr;
          }
          const preferred =
            cameras.find((c) => /back|rear|environment/i.test(c.label)) ??
            cameras[cameras.length - 1];
          await scanner.start(preferred.id, scanConfig, onDecodedSuccess, onDecodedError);
        } catch (fallbackErr) {
          if (cancelled || !isMountedRef.current) return;
          const msg =
            fallbackErr instanceof Error
              ? fallbackErr.message
              : 'Unable to access the camera. Grant camera permission and try again.';
          setErrorMsg(msg);
          await stopCameraCleanly();
        }
      } finally {
        if (!cancelled && isMountedRef.current) {
          setStarting(false);
        }
      }
    };

    const timer = window.setTimeout(() => {
      void startScanner();
    }, 50);

    return () => {
      cancelled = true;
      isMountedRef.current = false;
      window.clearTimeout(timer);
      void stopCameraCleanly();
    };
  }, [playScanBeepAndVibrate, readerElementId, retryTick, stopCameraCleanly, triggerScanFeedback]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Camera Barcode Scanner"
    >
      <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-md md:rounded-xl bg-white border-0 md:border md:border-slate-200 shadow-2xl overflow-hidden flex flex-col">
        <div className="safe-top sticky top-0 z-10 shrink-0 px-4 py-3 border-b border-slate-200 bg-slate-50 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0">
                <Camera className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display font-bold text-sm text-slate-900">
                  Scan Product Barcode
                </h3>
                <p className="text-[11px] text-slate-500 truncate md:whitespace-normal">
                  {continuousMode
                    ? 'Continuous mode: keep scanning items, tap Done when finished'
                    : 'Single mode: scans one barcode and closes automatically'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close barcode scanner"
              className="w-8 h-8 rounded-lg hover:bg-slate-200/80 flex items-center justify-center text-slate-500 hover:text-slate-800 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Continuous vs Single Scan Mode Toggle */}
          <div
            role="group"
            aria-label="Scan mode"
            className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-200/80 border border-slate-200"
          >
            <button
              type="button"
              onClick={() => handleModeChange(true)}
              aria-pressed={continuousMode}
              className={`h-10 md:h-8 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                continuousMode
                  ? 'bg-[#2563EB] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Repeat className="w-3.5 h-3.5 shrink-0" />
              <span>Continuous</span>
            </button>
            <button
              type="button"
              onClick={() => handleModeChange(false)}
              aria-pressed={!continuousMode}
              className={`h-10 md:h-8 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                !continuousMode
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ScanLine className="w-3.5 h-3.5 shrink-0" />
              <span>Single Scan</span>
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 bg-white flex flex-col justify-center md:block">
          <div
            className={`relative rounded-xl overflow-hidden bg-slate-950 border-2 min-h-[260px] flex items-center justify-center transition-colors duration-200 ${
              scanFlash === 'success'
                ? 'border-emerald-400 shadow-[0_0_0_4px_rgba(16,185,129,0.28)]'
                : scanFlash === 'warning'
                  ? 'border-amber-400 shadow-[0_0_0_4px_rgba(245,158,11,0.28)]'
                  : 'border-slate-300'
            }`}
          >
            <div id={readerElementId} className="w-full h-full" />

            {/* Brief Green / Amber Scan Flash Overlay */}
            {scanFlash !== 'none' && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 transition-opacity duration-200 ${
                  scanFlash === 'success' ? 'bg-emerald-500/35' : 'bg-amber-500/30'
                }`}
              />
            )}

            {!errorMsg && !starting && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-[78%] max-w-[290px] h-[145px] relative">
                  <span
                    className={`absolute top-0 left-0 w-6 h-6 border-t-3 border-l-3 rounded-tl-md transition-colors ${
                      scanFlash === 'success'
                        ? 'border-emerald-400'
                        : scanFlash === 'warning'
                          ? 'border-amber-400'
                          : 'border-[#2563EB]'
                    }`}
                  />
                  <span
                    className={`absolute top-0 right-0 w-6 h-6 border-t-3 border-r-3 rounded-tr-md transition-colors ${
                      scanFlash === 'success'
                        ? 'border-emerald-400'
                        : scanFlash === 'warning'
                          ? 'border-amber-400'
                          : 'border-[#2563EB]'
                    }`}
                  />
                  <span
                    className={`absolute bottom-0 left-0 w-6 h-6 border-b-3 border-l-3 rounded-bl-md transition-colors ${
                      scanFlash === 'success'
                        ? 'border-emerald-400'
                        : scanFlash === 'warning'
                          ? 'border-amber-400'
                          : 'border-[#2563EB]'
                    }`}
                  />
                  <span
                    className={`absolute bottom-0 right-0 w-6 h-6 border-b-3 border-r-3 rounded-br-md transition-colors ${
                      scanFlash === 'success'
                        ? 'border-emerald-400'
                        : scanFlash === 'warning'
                          ? 'border-amber-400'
                          : 'border-[#2563EB]'
                    }`}
                  />
                  <div
                    className={`absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 transition-colors ${
                      scanFlash === 'warning'
                        ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                        : 'bg-emerald-400/90 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                    }`}
                  />
                </div>
              </div>
            )}

            {/* In-Viewfinder Scan Toast Notification */}
            {scanToast && !errorMsg && (
              <div
                key={scanToast.id}
                role="status"
                aria-live="polite"
                className={`pointer-events-none absolute bottom-3 inset-x-3 z-20 px-3 py-2 rounded-lg shadow-lg border flex items-center gap-2 text-xs font-semibold ${
                  scanToast.ok
                    ? 'bg-emerald-600/95 border-emerald-400 text-white'
                    : 'bg-amber-600/95 border-amber-300 text-white'
                }`}
              >
                {scanToast.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate">{scanToast.message}</span>
              </div>
            )}

            {starting && !errorMsg && (
              <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center gap-2 text-white text-xs font-medium">
                <Loader2 className="w-6 h-6 animate-spin text-[#60A5FA]" />
                <span>Starting rear camera...</span>
              </div>
            )}

            {errorMsg && (
              <div className="absolute inset-0 bg-slate-900/95 p-5 flex flex-col items-center justify-center text-center gap-3">
                <div className="w-10 h-10 rounded-full bg-red-500/20 text-red-400 flex items-center justify-center">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-bold text-white">Camera Unavailable</div>
                  <p className="text-xs text-slate-300 leading-relaxed max-w-xs">{errorMsg}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setRetryTick((prev) => prev + 1)}
                  className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Camera</span>
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="sticky bottom-0 z-10 shrink-0 px-4 pt-3 pb-safe md:pt-0 md:pb-4 bg-white border-t border-slate-200 md:border-t-0 flex items-center justify-between gap-3">
          <div className="min-w-0">
            {continuousMode && typeof cartItemCount === 'number' ? (
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-slate-900 tabular-nums truncate">
                  Cart: {cartItemCount} {cartItemCount === 1 ? 'item' : 'items'}
                  {cartTotalFormatted ? ` · ${cartTotalFormatted}` : ''}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {sessionScanCount > 0
                    ? `${sessionScanCount} scanned this session · 1.2s same-code cooldown`
                    : 'Hold barcode steady inside the frame'}
                </div>
              </div>
            ) : (
              <span className="text-[11px] text-slate-500">
                Hold barcode steady inside the frame
              </span>
            )}
          </div>

          {continuousMode ? (
            <button
              type="button"
              onClick={handleClose}
              className="h-11 md:h-9 px-5 md:px-4 rounded-lg bg-[#16A34A] hover:bg-[#15803D] active:bg-[#166534] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer shadow-xs"
            >
              <Check className="w-4 h-4" />
              <span>Done{sessionScanCount > 0 ? ` (${sessionScanCount})` : ''}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleClose}
              className="h-11 md:h-8 px-4 md:px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shrink-0 cursor-pointer"
            >
              Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

