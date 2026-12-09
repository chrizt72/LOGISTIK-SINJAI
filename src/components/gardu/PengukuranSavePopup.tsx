import React from 'react';
import {
  CheckCircle2,
  FileSpreadsheet,
  FolderOpen,
  FileText,
  Upload,
  AlertCircle,
  Loader2,
  X,
  ExternalLink,
  WifiOff,
  CloudOff,
} from 'lucide-react';
import { PengukuranRecord } from '../../types/gardu';
import { getUlpSheetTarget, ACTIVE_GOOGLE_DRIVE_FOLDER_URL } from '../../utils/spreadsheetSchema';
import { WorkspaceSyncResult } from '../../services/garduWorkspaceService';
import { GoogleSignInButton } from './GoogleSignInButton';
import {
  exportPengukuranToPDF,
  downloadMasterWorkbookWithAllUlpSheets,
} from '../../services/garduExportService';

export type SavePopupStage = 'confirm' | 'sending' | 'success' | 'error';

interface PengukuranSavePopupProps {
  isOpen: boolean;
  stage: SavePopupStage;
  draftRecord: PengukuranRecord | null;
  isOnline: boolean;
  isGoogleConnected: boolean;
  progressText: string;
  syncResult: WorkspaceSyncResult | null;
  errorMessage: string | null;
  onCancel: () => void;
  onConfirmSend: () => void;
  onSaveLocalOnly?: () => void;
  onResetAndNewGardu: () => void;
  onNavigateToQueue?: () => void;
}

export const PengukuranSavePopup: React.FC<PengukuranSavePopupProps> = ({
  isOpen,
  stage,
  draftRecord,
  isOnline,
  isGoogleConnected,
  progressText,
  syncResult,
  errorMessage,
  onCancel,
  onConfirmSend,
  onSaveLocalOnly,
  onResetAndNewGardu,
  onNavigateToQueue,
}) => {
  if (!isOpen || !draftRecord) return null;

  const target = getUlpSheetTarget(draftRecord.usid || draftRecord.ulp);
  const photoCount = [
    draftRecord.fotoPengukuranUrl,
    draftRecord.fotoPanelUrl,
    draftRecord.fotoKeseluruhanUrl,
  ].filter(Boolean).length;

  const resolvedSheetUrl = syncResult?.sheetUrl || target.spreadsheetEditUrl;
  const resolvedDriveUrl =
    syncResult?.ulpDriveFolderUrl || target.driveFolderUrl || ACTIVE_GOOGLE_DRIVE_FOLDER_URL;
  const resolvedDriveName = syncResult?.ulpDriveFolderName || target.driveFolderName;

  const isSavedOffline = Boolean(draftRecord.isOfflineRecord || !isOnline);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="relative w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 my-auto">
        {/* Top Header */}
        <div
          className={`px-5 py-4 text-white flex items-center justify-between ${
            stage === 'success'
              ? 'bg-gradient-to-r from-emerald-700 to-teal-800'
              : stage === 'error'
              ? 'bg-gradient-to-r from-rose-700 to-rose-900'
              : 'bg-gradient-to-r from-sky-800 to-slate-900'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
              {stage === 'sending' ? (
                <Loader2 className="w-5 h-5 text-amber-300 animate-spin" />
              ) : stage === 'success' ? (
                <CheckCircle2 className="w-6 h-6 text-emerald-200" />
              ) : stage === 'error' ? (
                <AlertCircle className="w-5 h-5 text-rose-200" />
              ) : (
                <Upload className="w-5 h-5 text-amber-300" />
              )}
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold tracking-tight">
                {stage === 'confirm' && 'Konfirmasi Simpan & Kirim Data'}
                {stage === 'sending' && 'Mengirim ke Spreadsheet & Drive...'}
                {stage === 'success' && 'Data Pengukuran Berhasil Terkirim!'}
                {stage === 'error' && 'Pengiriman ke Google Tertunda'}
              </h3>
              <p className="text-[11px] text-white/80 font-medium">
                Gardu {draftRecord.garduId} · Beban {draftRecord.persenBeban}% ({draftRecord.statusBeban})
              </p>
            </div>
          </div>

          {stage !== 'sending' && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Tutup Popup"
              className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {stage === 'confirm' && (
            <>
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
                <div className="flex items-start gap-2.5">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      Tujuan Google Spreadsheet Aktif:
                    </div>
                    <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                      Sheet{' '}
                      <strong className="text-emerald-700 dark:text-emerald-400">
                        {target.sheetName}
                      </strong>{' '}
                      <span className="font-mono text-[11px] text-slate-500">(gid={target.gid})</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Struktur tabel 40 kolom (A..AN: Zona Proteksi &amp; Segment terpisah, Beban
                      Induk, Jurusan 1, &amp; Jurusan 2). Bila terdapat perubahan kVA trafo, data
                      perubahan kVA otomatis masuk juga ke Sheet{' '}
                      <strong>&ldquo;PERUBAHAN DATA&rdquo; (gid=142543718)</strong>.
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex items-start gap-2.5">
                  <FolderOpen className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      Tujuan Folder Google Drive ULP:
                    </div>
                    <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                      <strong className="text-sky-700 dark:text-sky-300">
                        {target.driveFolderName}
                      </strong>{' '}
                      ({photoCount} bukti foto)
                    </div>
                  </div>
                </div>

                {/* Ringkasan Beban Induk & Jurusan */}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1 text-[11px]">
                  <div className="font-bold text-slate-800 dark:text-slate-200">
                    Ringkasan Hasil Pengukuran:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 font-mono text-[10px]">
                    <div className="bg-sky-50 dark:bg-sky-950/60 p-1.5 rounded-lg border border-sky-200 dark:border-sky-850">
                      <div className="font-bold text-sky-800 dark:text-sky-300">Induk</div>
                      <div>
                        R:{draftRecord.arusR} S:{draftRecord.arusS} T:{draftRecord.arusT} N:
                        {draftRecord.arusN} A
                      </div>
                      <div className="text-slate-500">
                        {draftRecord.totalBebanKva} kVA ({draftRecord.persenBeban}%)
                      </div>
                    </div>
                    <div className="bg-emerald-50 dark:bg-emerald-950/60 p-1.5 rounded-lg border border-emerald-200 dark:border-emerald-850">
                      <div className="font-bold text-emerald-800 dark:text-emerald-300">
                        Jurusan 1
                      </div>
                      <div>
                        R:{draftRecord.arusR_J1 ?? 0} S:{draftRecord.arusS_J1 ?? 0} T:
                        {draftRecord.arusT_J1 ?? 0} A
                      </div>
                      <div className="text-slate-500">{draftRecord.totalBebanKva_J1 ?? 0} kVA</div>
                    </div>
                    <div className="bg-indigo-50 dark:bg-indigo-950/60 p-1.5 rounded-lg border border-indigo-200 dark:border-indigo-850">
                      <div className="font-bold text-indigo-800 dark:text-indigo-300">
                        Jurusan 2
                      </div>
                      <div>
                        R:{draftRecord.arusR_J2 ?? 0} S:{draftRecord.arusS_J2 ?? 0} T:
                        {draftRecord.arusT_J2 ?? 0} A
                      </div>
                      <div className="text-slate-500">{draftRecord.totalBebanKva_J2 ?? 0} kVA</div>
                    </div>
                  </div>
                </div>
              </div>

              {isOnline && !isGoogleConnected && (
                <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Sesi Google perlu terhubung untuk unggah ke Spreadsheet &amp; Drive.</span>
                  </div>
                  <GoogleSignInButton compact />
                </div>
              )}

              {!isOnline && (
                <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <WifiOff className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Perangkat sedang dalam <strong>Mode Offline</strong>. Data akan disimpan lokal di
                    HP dan siap dikirim ke Sheet <strong>{target.sheetName}</strong> saat online.
                  </span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={onCancel}
                  className="sm:flex-1 h-11 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold transition-colors cursor-pointer"
                >
                  Batal
                </button>

                {onSaveLocalOnly && isOnline && !isGoogleConnected && (
                  <button
                    type="button"
                    onClick={onSaveLocalOnly}
                    className="sm:flex-1 h-11 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold transition-colors cursor-pointer"
                  >
                    Simpan Lokal Dulu
                  </button>
                )}

                <button
                  type="button"
                  onClick={onConfirmSend}
                  className="sm:flex-1 h-11 px-4 rounded-xl bg-sky-700 hover:bg-sky-800 active:scale-[0.99] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-amber-300" />
                  <span>{isOnline ? 'Konfirmasi & Kirim' : 'Simpan Data Offline'}</span>
                </button>
              </div>
            </>
          )}

          {stage === 'sending' && (
            <div className="py-6 text-center space-y-3">
              <Loader2 className="w-10 h-10 text-sky-600 animate-spin mx-auto" />
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {progressText || 'Menghubungi Google Spreadsheet & Google Drive...'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Mohon tunggu sebentar, jangan tutup halaman ini.
              </p>
            </div>
          )}

          {stage === 'success' && (
            <div className="space-y-4">
              {isSavedOffline ? (
                <>
                  <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-black text-amber-900 dark:text-amber-200">
                      <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>Data Pengukuran Berhasil Tersimpan Offline!</span>
                    </div>
                    <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed font-medium">
                      Konfirmasi: Data pengukuran gardu <strong>{draftRecord.garduId}</strong> (
                      {draftRecord.namaGardu}) telah tersimpan di memori perangkat dan otomatis masuk
                      ke antrean <strong>Upload Data</strong>.
                    </p>
                    <p className="text-[11px] text-amber-800 dark:text-amber-300">
                      Saat perangkat terhubung kembali ke jaringan internet, unggah data ini ke
                      Google Spreadsheet (Sheet <strong>{target.sheetName}</strong>) &amp; Google
                      Drive melalui tab Upload Data.
                    </p>
                    <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 pt-1.5 border-t border-amber-200 dark:border-amber-800">
                      Beban: {draftRecord.persenBeban}% ({draftRecord.totalBebanKva} kVA) ·{' '}
                      {draftRecord.statusBeban} · Petugas: {draftRecord.petugas}
                    </div>
                  </div>

                  <div className="space-y-2">
                    {onNavigateToQueue && (
                      <button
                        type="button"
                        onClick={onNavigateToQueue}
                        className="w-full h-11 px-4 bg-sky-700 hover:bg-sky-800 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
                      >
                        <CloudOff className="w-4 h-4 text-amber-300" />
                        <span>Buka Tab Upload Data &rarr;</span>
                      </button>
                    )}

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => exportPengukuranToPDF(draftRecord)}
                        className="flex-1 h-10 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-sky-600" />
                        <span>Cetak PDF</span>
                      </button>

                      <button
                        type="button"
                        onClick={onResetAndNewGardu}
                        className="flex-1 h-10 px-3 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-xl text-xs font-black transition-colors cursor-pointer"
                      >
                        Input Gardu Lain &rarr;
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-1.5">
                    <div className="text-xs font-bold text-emerald-950 dark:text-emerald-100">
                      {syncResult?.message ||
                        `Data pengukuran gardu ${draftRecord.garduId} berhasil disimpan!`}
                    </div>
                    <div className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300">
                      Total Beban: {draftRecord.totalBebanKva} kVA ({draftRecord.persenBeban}%) ·
                      Unbalance: {draftRecord.persenUnbalance}% · Petugas: {draftRecord.petugas}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    <a
                      href={resolvedSheetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full h-11 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold flex items-center justify-between shadow-sm transition-all"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <FileSpreadsheet className="w-4 h-4 shrink-0" />
                        <span className="truncate">
                          Buka Sheet Unit &ldquo;{syncResult?.sheetName || target.sheetName}&rdquo;
                          (gid={syncResult?.sheetGid || target.gid})
                        </span>
                      </span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </a>

                    {syncResult?.perubahanDataSheetUrl && (
                      <a
                        href={syncResult.perubahanDataSheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full h-11 px-3.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-extrabold flex items-center justify-between shadow-sm transition-all"
                      >
                        <span className="flex items-center gap-2 truncate">
                          <FileSpreadsheet className="w-4 h-4 shrink-0" />
                          <span className="truncate">
                            Buka Sheet &ldquo;{syncResult.perubahanDataSheetName || 'PERUBAHAN DATA'}
                            &rdquo; (gid={syncResult.perubahanDataSheetGid || '142543718'}
                            {syncResult.perubahanDataRowNumber
                              ? ` · Baris #${syncResult.perubahanDataRowNumber}`
                              : ''}
                            )
                          </span>
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    )}

                    <a
                      href={resolvedDriveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full h-11 px-3.5 bg-sky-700 hover:bg-sky-800 text-white rounded-xl text-xs font-extrabold flex items-center justify-between shadow-sm transition-all"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <FolderOpen className="w-4 h-4 text-amber-300 shrink-0" />
                        <span className="truncate">
                          Buka Folder Google Drive ULP ({resolvedDriveName})
                        </span>
                      </span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </a>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => exportPengukuranToPDF(draftRecord)}
                        className="h-10 px-3 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Cetak PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadMasterWorkbookWithAllUlpSheets([draftRecord])}
                        className="h-10 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Unduh .xlsx</span>
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onResetAndNewGardu}
                    className="w-full h-11 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-xl text-xs font-black transition-colors cursor-pointer shadow-xs"
                  >
                    Selesai &amp; Input Gardu Berikutnya &rarr;
                  </button>
                </>
              )}
            </div>
          )}

          {stage === 'error' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 space-y-1.5">
                <div className="font-bold">Kendala pengiriman ke Google Workspace:</div>
                <div>{errorMessage || 'Gagal mengirim ke Google Spreadsheet.'}</div>
                <div className="text-[11px] text-rose-700 dark:text-rose-300 pt-1">
                  Data pengukuran tetap aman tersimpan di memori aplikasi dan dapat dikirim ulang.
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onResetAndNewGardu}
                  className="flex-1 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={onConfirmSend}
                  className="flex-1 h-10 px-3 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold cursor-pointer"
                >
                  Coba Kirim Lagi
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
