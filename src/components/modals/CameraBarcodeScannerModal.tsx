import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Camera, Loader2, RefreshCw, X } from 'lucide-react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';

export interface CameraBarcodeScannerModalProps {
  onScan: (barcode: string) => void;
  onClose: () => void;
}

const SUPPORTED_BARCODE_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.QR_CODE,
];

function playScanBeepAndVibrate(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(65);
    }
  } catch {
    // ignore unsupported vibration
  }

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046.5, ctx.currentTime);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 200);
  } catch {
    // ignore audio autoplay restrictions
  }
}

export const CameraBarcodeScannerModal: React.FC<CameraBarcodeScannerModalProps> = ({
  onScan,
  onClose,
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const readerElementId = `grafino-barcode-camera-${reactId}`;

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const hasScannedRef = useRef(false);
  const isMountedRef = useRef(true);
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);

  onScanRef.current = onScan;
  onCloseRef.current = onClose;

  const [starting, setStarting] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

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
    isMountedRef.current = true;
    hasScannedRef.current = false;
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
        if (!cleanCode || hasScannedRef.current) return;
        hasScannedRef.current = true;
        playScanBeepAndVibrate();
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
  }, [readerElementId, retryTick, stopCameraCleanly]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Camera Barcode Scanner"
    >
      <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-md md:rounded-xl bg-white border-0 md:border md:border-slate-200 shadow-2xl overflow-hidden flex flex-col">
        <div className="safe-top sticky top-0 z-10 shrink-0 px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-sm text-slate-900">
                Scan Product Barcode
              </h3>
              <p className="text-[11px] text-slate-500 truncate md:whitespace-normal">
                Point rear camera at EAN-13, EAN-8, UPC-A, Code-128, or QR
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

        <div className="flex-1 min-h-0 overflow-y-auto p-4 bg-white flex flex-col justify-center md:block">
          <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-300 min-h-[260px] flex items-center justify-center">
            <div id={readerElementId} className="w-full h-full" />

            {!errorMsg && !starting && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-[78%] max-w-[290px] h-[145px] relative">
                  <span className="absolute top-0 left-0 w-6 h-6 border-t-3 border-l-3 border-[#2563EB] rounded-tl-md" />
                  <span className="absolute top-0 right-0 w-6 h-6 border-t-3 border-r-3 border-[#2563EB] rounded-tr-md" />
                  <span className="absolute bottom-0 left-0 w-6 h-6 border-b-3 border-l-3 border-[#2563EB] rounded-bl-md" />
                  <span className="absolute bottom-0 right-0 w-6 h-6 border-b-3 border-r-3 border-[#2563EB] rounded-br-md" />
                  <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-emerald-400/80 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
                </div>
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

        <div className="sticky bottom-0 z-10 shrink-0 px-4 pt-3 pb-safe md:pt-0 md:pb-4 bg-white border-t border-slate-200 md:border-t-0 flex items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>Hold barcode steady inside the frame</span>
          <button
            type="button"
            onClick={handleClose}
            className="h-11 md:h-8 px-4 md:px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
