import React, { useEffect, useRef, useState, useId } from 'react';
import {
  Camera,
  X,
  Check,
  Zap,
  AlertCircle,
  Upload,
  Flashlight,
  FlashlightOff,
  RefreshCw,
  Search,
} from 'lucide-react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
  quickSampleCodes?: { id: string; nama: string }[];
  title?: string;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  onDetected,
  quickSampleCodes = [],
  title = 'Scan Barcode / QR Gardu',
}) => {
  const uniqueId = useId().replace(/:/g, '');
  const readerElementId = `reader-${uniqueId}`;

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [isInitializing, setIsInitializing] = useState(true);
  const [hasTorch, setHasTorch] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [activeTab, setActiveTab] = useState<'camera' | 'upload' | 'manual'>('camera');

  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);
  const isScanningRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Stop scanner safely
  const stopScannerSafe = async () => {
    if (html5QrCodeRef.current) {
      try {
        if (isScanningRef.current) {
          isScanningRef.current = false;
          await html5QrCodeRef.current.stop();
        }
        await html5QrCodeRef.current.clear();
      } catch (err) {
        console.warn('[BarcodeScanner] stop error ignored:', err);
      } finally {
        html5QrCodeRef.current = null;
        isScanningRef.current = false;
      }
    }
  };

  const handleSuccess = async (decodedText: string) => {
    const clean = String(decodedText || '').trim();
    if (!clean) return;

    // Optional audio beep feedback
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.frequency.value = 880; // A5 note
      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.15);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.15);
    } catch {
      // Audio feedback optional
    }

    await stopScannerSafe();
    onDetected(clean);
    onClose();
  };

  // Start HTML5Qrcode camera
  const startCameraScanner = async () => {
    setErrorMsg(null);
    setIsInitializing(true);

    // Wait for DOM element to mount
    await new Promise((r) => setTimeout(r, 120));

    const element = document.getElementById(readerElementId);
    if (!element) {
      setIsInitializing(false);
      return;
    }

    try {
      await stopScannerSafe();

      const html5QrCode = new Html5Qrcode(readerElementId, {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.QR_CODE,
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.ITF,
          Html5QrcodeSupportedFormats.DATA_MATRIX,
        ],
        verbose: false,
      });

      html5QrCodeRef.current = html5QrCode;

      const config = {
        fps: 15,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
          // Wide rectangle suitable for both 1D horizontal barcodes and 2D QR codes
          const w = Math.min(320, Math.floor(viewfinderWidth * 0.88));
          const h = Math.min(220, Math.floor(minEdge * 0.7));
          return { width: Math.max(200, w), height: Math.max(120, h) };
        },
        aspectRatio: 1.0,
      };

      await html5QrCode.start(
        { facingMode: 'environment' },
        config,
        (decodedText) => {
          handleSuccess(decodedText);
        },
        () => {
          // Frame by frame scan errors are normal during search
        }
      );

      isScanningRef.current = true;
      setIsInitializing(false);

      // Check flashlight/torch capability
      try {
        const capabilities = (html5QrCode as any).getRunningTrackCapabilities?.();
        if (capabilities && capabilities.torch) {
          setHasTorch(true);
        }
      } catch {
        // Torch not supported
      }
    } catch (err: any) {
      console.warn('[BarcodeScanner] Camera start failed:', err);
      setIsInitializing(false);
      isScanningRef.current = false;
      const msg =
        err?.message ||
        'Kamera tidak dapat diakses atau izin belum diberikan. Anda dapat mengunggah foto barcode atau memasukkan nama gardu manual.';
      setErrorMsg(msg);
    }
  };

  const toggleTorch = async () => {
    if (!html5QrCodeRef.current || !hasTorch) return;
    try {
      const nextTorch = !torchOn;
      await (html5QrCodeRef.current as any).applyVideoConstraints({
        advanced: [{ torch: nextTorch }],
      });
      setTorchOn(nextTorch);
    } catch (err) {
      console.warn('Torch toggle failed', err);
    }
  };

  const handleImageFileScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessingFile(true);
    setErrorMsg(null);

    try {
      // Use standalone or existing instance to scan image
      const tempScanner = html5QrCodeRef.current || new Html5Qrcode(readerElementId, { verbose: false });
      const decodedResult = await tempScanner.scanFile(file, true);
      if (decodedResult) {
        handleSuccess(decodedResult);
      }
    } catch (err: any) {
      console.warn('Scan file error:', err);
      setErrorMsg(
        'Barcode tidak terdeteksi pada gambar. Pastikan gambar jelas, fokus, dan tidak kabur.'
      );
    } finally {
      setIsProcessingFile(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopScannerSafe();
      return;
    }

    if (activeTab === 'camera') {
      startCameraScanner();
    } else {
      stopScannerSafe();
    }

    return () => {
      stopScannerSafe();
    };
  }, [isOpen, activeTab]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[94vh] animate-in fade-in zoom-in-95">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-xl bg-amber-400/20 text-amber-400 flex items-center justify-center border border-amber-400/40">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm tracking-tight">{title}</h3>
              <p className="text-[10px] text-slate-400 font-mono">
                Mendukung 1D Barcode (Code 128/39) &amp; QR Code
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              await stopScannerSafe();
              onClose();
            }}
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Selector: Kamera / Upload Foto / Manual */}
        <div className="flex items-center border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-1.5 gap-1 shrink-0 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveTab('camera')}
            className={`flex-1 py-1.5 px-2.5 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'camera'
                ? 'bg-amber-400 text-slate-950 shadow-xs font-bold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Kamera Live</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('upload')}
            className={`flex-1 py-1.5 px-2.5 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'upload'
                ? 'bg-amber-400 text-slate-950 shadow-xs font-bold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Foto</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('manual')}
            className={`flex-1 py-1.5 px-2.5 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'manual'
                ? 'bg-amber-400 text-slate-950 shadow-xs font-bold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>Ketik Nama</span>
          </button>
        </div>

        {/* TAB 1: Kamera Live Scanner */}
        {activeTab === 'camera' && (
          <div className="relative bg-black flex-1 min-h-[260px] max-h-[340px] flex items-center justify-center overflow-hidden">
            <div
              id={readerElementId}
              className="w-full h-full flex items-center justify-center [&_video]:w-full [&_video]:h-full [&_video]:object-cover"
            />

            {/* Loading Indicator */}
            {isInitializing && (
              <div className="absolute inset-0 bg-slate-950/80 flex flex-col items-center justify-center text-white gap-2 p-4">
                <RefreshCw className="w-7 h-7 text-amber-400 animate-spin" />
                <span className="text-xs font-medium">Mengaktifkan Sensor Kamera...</span>
                <span className="text-[11px] text-slate-400 text-center">
                  Bila kamera tidak menyala di Web2APK, gunakan tombol Upload Foto atau Ketik Nama
                </span>
              </div>
            )}

            {/* Error Overlay */}
            {errorMsg && (
              <div className="absolute inset-0 bg-slate-950/90 p-5 flex flex-col items-center justify-center text-center text-slate-200">
                <AlertCircle className="w-9 h-9 text-rose-400 mb-2 shrink-0" />
                <p className="text-xs leading-relaxed max-w-xs text-rose-200 mb-4">{errorMsg}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={startCameraScanner}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Coba Lagi
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('upload')}
                    className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" /> Pilih Foto Barcode
                  </button>
                </div>
              </div>
            )}

            {/* Floating Torch Toggle */}
            {hasTorch && (
              <button
                type="button"
                onClick={toggleTorch}
                className="absolute top-3 right-3 p-2 rounded-full bg-slate-900/80 text-white hover:bg-slate-850 border border-slate-700 backdrop-blur-md cursor-pointer z-10"
                title={torchOn ? 'Matikan Senter' : 'Nyalakan Senter'}
              >
                {torchOn ? (
                  <FlashlightOff className="w-4 h-4 text-amber-400" />
                ) : (
                  <Flashlight className="w-4 h-4 text-white" />
                )}
              </button>
            )}

            {/* Center Sight Animation */}
            {!isInitializing && !errorMsg && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none p-4">
                <div className="w-64 h-44 sm:w-72 sm:h-48 border-2 border-dashed border-amber-400/90 rounded-2xl relative flex items-center justify-center">
                  <div className="absolute top-0 left-0 w-6 h-6 border-t-4 border-l-4 border-amber-400 -mt-1 -ml-1 rounded-tl" />
                  <div className="absolute top-0 right-0 w-6 h-6 border-t-4 border-r-4 border-amber-400 -mt-1 -mr-1 rounded-tr" />
                  <div className="absolute bottom-0 left-0 w-6 h-6 border-b-4 border-l-4 border-amber-400 -mb-1 -ml-1 rounded-bl" />
                  <div className="absolute bottom-0 right-0 w-6 h-6 border-b-4 border-r-4 border-amber-400 -mb-1 -mr-1 rounded-br" />

                  <div className="w-full h-0.5 bg-gradient-to-r from-transparent via-amber-400 to-transparent animate-pulse" />
                  <span className="absolute bottom-2 text-[10px] text-amber-300 bg-black/75 px-2.5 py-0.5 rounded-full font-mono shadow-xs">
                    Dekatkan Barcode Gardu ke Kotak
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Upload Foto Barcode */}
        {activeTab === 'upload' && (
          <div className="p-6 flex flex-col items-center justify-center text-center space-y-4 min-h-[220px]">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleImageFileScan}
              className="hidden"
              id="barcode-image-file-input"
            />
            <div className="w-16 h-16 rounded-3xl bg-amber-50 dark:bg-amber-950/40 border-2 border-dashed border-amber-400/60 flex items-center justify-center text-amber-600 dark:text-amber-400">
              <Camera className="w-8 h-8" />
            </div>
            <div>
              <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                Ambil Foto atau Pilih Gambar Barcode
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
                Sistem akan membaca barcode atau QR code langsung dari file gambar dengan presisi tinggi.
              </p>
            </div>

            <button
              type="button"
              disabled={isProcessingFile}
              onClick={() => fileInputRef.current?.click()}
              className="px-5 py-2.5 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-2xl text-xs font-extrabold flex items-center gap-2 shadow-md shadow-amber-400/20 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
            >
              {isProcessingFile ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Menganalisa Gambar Barcode...</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  <span>Ambil Foto / Buka Galeri</span>
                </>
              )}
            </button>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>
        )}

        {/* TAB 3 / Bottom Helper: Input Manual & Sampel Gardu */}
        <div className="p-4 bg-slate-50 dark:bg-slate-900/90 border-t border-slate-200 dark:border-slate-800 overflow-y-auto space-y-3">
          {/* Quick Manual Search Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualCode.trim()) {
                handleSuccess(manualCode);
              }
            }}
            className="space-y-1.5"
          >
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              Input Kode / Nama Gardu / Barcode
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Contoh: BS60130, BJ15000, BL03079..."
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                className="flex-1 px-3.5 py-2 text-xs sm:text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-400 font-mono uppercase font-bold text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                disabled={!manualCode.trim()}
                className="px-4 py-2 bg-slate-900 dark:bg-amber-400 text-white dark:text-slate-950 rounded-xl text-xs font-bold hover:bg-slate-800 dark:hover:bg-amber-300 disabled:opacity-40 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" /> Pilih
              </button>
            </div>
          </form>

          {/* Quick sample list */}
          {quickSampleCodes.length > 0 && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
              <p className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                <Zap className="w-3.5 h-3.5 text-amber-500" /> Pilih Cepat Gardu Terdaftar
              </p>
              <div className="grid grid-cols-2 gap-1.5 max-h-32 overflow-y-auto pr-1">
                {quickSampleCodes.slice(0, 6).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSuccess(item.id)}
                    className="p-2 text-left bg-white dark:bg-slate-850 hover:bg-amber-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-750 rounded-xl transition-colors group cursor-pointer shadow-2xs"
                  >
                    <div className="font-mono text-xs font-black text-sky-700 dark:text-amber-400 group-hover:underline truncate">
                      {item.id}
                    </div>
                    <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate">
                      {item.nama}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-slate-100 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-xs">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Kolom K Sheet MASTER_GARDU
          </span>
          <button
            type="button"
            onClick={async () => {
              await stopScannerSafe();
              onClose();
            }}
            className="px-4 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
