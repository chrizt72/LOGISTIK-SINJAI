import React from 'react';
import { Camera, AlertTriangle, CheckCircle2, XCircle, ArrowDown } from 'lucide-react';

export interface RequiredPhotoItem {
  key: string;
  label: string;
  isFilled: boolean;
  hint?: string;
}

interface PhotoRequirementModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScrollToPhotos: () => void;
  formTitle: string;
  photoItems: RequiredPhotoItem[];
}

export const PhotoRequirementModal: React.FC<PhotoRequirementModalProps> = ({
  isOpen,
  onClose,
  onScrollToPhotos,
  formTitle,
  photoItems,
}) => {
  if (!isOpen) return null;

  const missingItems = photoItems.filter((item) => !item.isFilled);
  const filledCount = photoItems.length - missingItems.length;

  const handleAction = () => {
    onClose();
    setTimeout(() => {
      onScrollToPhotos();
    }, 100);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 shadow-2xl border-2 border-amber-500/80 dark:border-amber-500/60 text-slate-800 dark:text-slate-100 flex flex-col gap-4 transform transition-all">
        {/* Header Icon + Badges */}
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/80 border border-amber-300 dark:border-amber-700/60 flex items-center justify-center shrink-0 text-amber-600 dark:text-amber-400">
            <Camera className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 border border-rose-300 dark:border-rose-800 mb-1">
              <AlertTriangle className="w-3 h-3 text-rose-600 dark:text-rose-400" />
              <span>Dokumentasi Foto Wajib</span>
            </div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-tight">
              Foto Lapangan Belum Lengkap!
            </h3>
          </div>
        </div>

        {/* Description */}
        <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 rounded-2xl border border-amber-200/80 dark:border-amber-900/40">
          <p className="font-semibold text-slate-800 dark:text-slate-200">
            Penyelesaian data untuk <strong>{formTitle}</strong> tidak dapat dilanjutkan karena pengisian foto bersifat <span className="text-rose-600 dark:text-rose-400 font-bold underline">WAJIB</span>.
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Sesuai standar operasional PLN UP3 Bulukumba, seluruh bukti foto wajib diambil dengan watermark otomatis (GPS &amp; waktu) sebelum data dapat disimpan atau dikirim.
          </p>
        </div>

        {/* Progress & Item List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold px-1">
            <span className="text-slate-600 dark:text-slate-400">Status Kelengkapan Foto:</span>
            <span className="font-mono text-amber-600 dark:text-amber-400">
              {filledCount} dari {photoItems.length} Terisi
            </span>
          </div>

          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {photoItems.map((item) => (
              <div
                key={item.key}
                className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs transition-colors ${
                  item.isFilled
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-300/80 dark:border-emerald-800/50 text-emerald-900 dark:text-emerald-200'
                    : 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800/80 text-rose-900 dark:text-rose-200'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {item.isFilled ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  )}
                  <div className="truncate">
                    <span className="font-bold">{item.label}</span>
                    {item.hint && (
                      <span className="block text-[10px] opacity-75 truncate">{item.hint}</span>
                    )}
                  </div>
                </div>
                <span
                  className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md shrink-0 font-mono ${
                    item.isFilled
                      ? 'bg-emerald-200/80 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100'
                      : 'bg-rose-200/90 text-rose-950 dark:bg-rose-900 dark:text-rose-100 animate-pulse'
                  }`}
                >
                  {item.isFilled ? 'OK' : 'Wajib Isi'}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Modal Buttons */}
        <div className="flex flex-col sm:flex-row items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={handleAction}
            className="w-full sm:flex-1 py-3 px-4 rounded-xl font-bold text-xs bg-amber-400 hover:bg-amber-300 text-slate-950 flex items-center justify-center gap-2 shadow-lg shadow-amber-400/25 cursor-pointer active:scale-95 transition-all"
          >
            <Camera className="w-4 h-4" />
            <span>Lengkapi Foto Sekarang</span>
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto py-3 px-4 rounded-xl font-semibold text-xs bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer transition-colors"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
