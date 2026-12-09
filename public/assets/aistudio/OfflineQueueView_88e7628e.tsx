import React, { useState, useEffect } from 'react';
import {
  CloudOff,
  CloudCheck,
  RefreshCw,
  Upload,
  AlertCircle,
  FileSpreadsheet,
  CheckCircle2,
  Calendar,
  User,
  Zap,
  Gauge,
  Image,
  ExternalLink,
  Search,
  WifiOff,
  Wifi,
  FileText,
  Loader2,
  PlusCircle,
} from 'lucide-react';
import { PengukuranRecord, UserSession } from '../types/gardu';
import {
  getPendingSyncRecords,
  syncAllPendingRecords,
  syncSinglePengukuranRecord,
} from '../services/storageService';
import {
  subscribeGoogleAuthState,
  isGoogleWorkspaceConnected,
} from '../services/googleWorkspaceService';
import { GoogleSignInButton } from './GoogleSignInButton';
import { exportPengukuranToPDF } from '../services/exportService';
import { getUlpSheetTarget } from '../utils/spreadsheetSchema';

interface OfflineQueueViewProps {
  user: UserSession;
  isOnline: boolean;
  onNavigateToInput: () => void;
  onPendingCountChange?: (count: number) => void;
}

export const OfflineQueueView: React.FC<OfflineQueueViewProps> = ({
  user,
  isOnline,
  onNavigateToInput,
  onPendingCountChange,
}) => {
  const [pendingRecords, setPendingRecords] = useState<PengukuranRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [syncingItemId, setSyncingItemId] = useState<string | null>(null);
  const [progressMsg, setProgressMsg] = useState('');
  const [toastMsg, setToastMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [isGoogleConnected, setIsGoogleConnected] = useState(isGoogleWorkspaceConnected());
  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; title: string } | null>(null);

  const loadPendingRecords = () => {
    const { pengukuran, total } = getPendingSyncRecords(user.usid);
    setPendingRecords(pengukuran);
    if (onPendingCountChange) onPendingCountChange(total);
  };

  useEffect(() => {
    loadPendingRecords();
    const unsub = subscribeGoogleAuthState((state) => {
      setIsGoogleConnected(state.isConnected);
    });
    return unsub;
  }, [user.usid]);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToastMsg({ type, text });
    setTimeout(() => setToastMsg(null), 4500);
  };

  const handleSyncAll = async () => {
    if (!isOnline) {
      showToast('error', 'Perangkat sedang dalam Mode Offline. Hubungkan internet untuk sinkronisasi.');
      return;
    }
    if (pendingRecords.length === 0) {
      showToast('success', 'Semua data sudah tersinkronisasi. Antrean offline kosong.');
      return;
    }

    setIsSyncingAll(true);
    setProgressMsg('Menyinkronkan semua antrean offline ke Google Spreadsheet & Drive...');
    try {
      const res = await syncAllPendingRecords(user.usid);
      loadPendingRecords();
      showToast('success', res.message || 'Semua data antrean berhasil disinkronkan!');
    } catch (err: any) {
      showToast('error', err?.message || 'Gagal menyinkronkan data offline.');
    } finally {
      setIsSyncingAll(false);
      setProgressMsg('');
    }
  };

  const handleSyncSingle = async (record: PengukuranRecord) => {
    if (!isOnline) {
      showToast('error', 'Koneksi internet diperlukan untuk mengunggah rekaman ini.');
      return;
    }

    setSyncingItemId(record.id);
    setProgressMsg(`Mengunggah data gardu ${record.garduId}...`);
    try {
      const res = await syncSinglePengukuranRecord(record, (msg) => setProgressMsg(msg));
      loadPendingRecords();
      showToast('success', res.message);
    } catch (err: any) {
      showToast('error', err?.message || `Gagal mengunggah data gardu ${record.garduId}.`);
    } finally {
      setSyncingItemId(null);
      setProgressMsg('');
    }
  };

  const filteredRecords = pendingRecords.filter((rec) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      rec.garduId.toLowerCase().includes(q) ||
      rec.namaGardu.toLowerCase().includes(q) ||
      rec.penyulang.toLowerCase().includes(q) ||
      rec.petugas.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4 pb-20 animate-in fade-in duration-200">
      {/* Toast Alert */}
      {toastMsg && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 shadow-lg animate-in slide-in-from-top-2 ${
            toastMsg.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/70 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {toastMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
            <span>{toastMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="text-xs opacity-70 hover:opacity-100 cursor-pointer"
          >
            &times;
          </button>
        </div>
      )}

      {/* Header Banner Menu 3 */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-[10px] text-amber-600 dark:text-amber-400 font-extrabold uppercase tracking-wider flex items-center gap-1.5">
              <span>PT PLN (Persero) UP3 BULUKUMBA</span>
              <span>·</span>
              <span className="text-sky-600 dark:text-sky-400">{user.unit || `ULP ${user.usid}`}</span>
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight flex items-center gap-2 mt-0.5">
              <CloudOff className="w-5 h-5 text-amber-500 shrink-0" />
              <span>Upload Data (Menu 3)</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Daftar seluruh inputan pengukuran gardu yang tersimpan di memori HP dan siap diunggah ke Google Spreadsheet &amp; Drive.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-xs px-3 py-1.5 rounded-xl font-bold font-mono border flex items-center gap-1.5 ${
                pendingRecords.length > 0
                  ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800 shadow-xs'
                  : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
              }`}
            >
              {pendingRecords.length > 0 ? (
                <>
                  <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
                  <span>{pendingRecords.length} Belum Terupload</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Semua Terupload</span>
                </>
              )}
            </span>

            <button
              type="button"
              onClick={handleSyncAll}
              disabled={isSyncingAll || pendingRecords.length === 0}
              className="h-9 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-45 cursor-pointer active:scale-95"
            >
              <Upload className={`w-3.5 h-3.5 ${isSyncingAll ? 'animate-bounce' : ''}`} />
              <span>{isSyncingAll ? 'Mengunggah...' : `Upload Semua (${pendingRecords.length})`}</span>
            </button>
          </div>
        </div>

        {/* Live Network & Google Workspace status info */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 dark:text-slate-400">Status Jaringan:</span>
            {isOnline ? (
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold">
                <Wifi className="w-3.5 h-3.5" />
                <span>Online (Siap Upload)</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold">
                <WifiOff className="w-3.5 h-3.5" />
                <span>Mode Offline (Tersimpan Lokal)</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Google Workspace Terhubung</span>
          </div>
        </div>

        {isSyncingAll && progressMsg && (
          <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-xs text-sky-800 dark:text-sky-300 flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-sky-600 shrink-0" />
            <span>{progressMsg}</span>
          </div>
        )}
      </div>

      {/* Search Bar & Action Controls */}
      {pendingRecords.length > 0 && (
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari gardu dalam daftar upload data..."
              className="w-full h-10 pl-9 pr-3 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500 text-slate-900 dark:text-slate-100"
            />
          </div>
          <button
            type="button"
            onClick={loadPendingRecords}
            title="Muat Ulang Data"
            className="h-10 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      )}

      {/* Empty State */}
      {pendingRecords.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200 dark:border-slate-800 text-center space-y-4 shadow-sm">
          <div className="w-16 h-16 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center mx-auto text-emerald-600 dark:text-emerald-400">
            <CloudCheck className="w-8 h-8" />
          </div>
          <div className="max-w-md mx-auto space-y-1">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              Semua Data Pengukuran Sudah Terupload!
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tidak ada data offline yang belum terupload untuk {user.unit || `ULP ${user.usid}`}.
              Setiap kali Anda menginput pengukuran gardu saat tanpa sinyal internet atau terjadi timeout, data otomatis tersimpan aman di menu Upload data ini.
            </p>
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={onNavigateToInput}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold shadow-md transition-all cursor-pointer"
            >
              <PlusCircle className="w-4 h-4 text-amber-300" />
              <span>Input Pengukuran Gardu Baru</span>
            </button>
          </div>
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200 dark:border-slate-800 text-center space-y-2">
          <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
            Tidak ditemukan gardu yang cocok dengan kata kunci &ldquo;{searchQuery}&rdquo;.
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="text-xs text-sky-600 dark:text-sky-400 font-bold underline cursor-pointer"
          >
            Hapus filter pencarian
          </button>
        </div>
      ) : (
        /* List of Offline Records */
        <div className="space-y-3">
          {filteredRecords.map((record, index) => {
            const ulpTarget = getUlpSheetTarget(record.usid || record.ulp);
            const isItemSyncing = syncingItemId === record.id;
            const photoCount = [
              record.fotoPengukuranUrl,
              record.fotoPanelUrl,
              record.fotoKeseluruhanUrl,
            ].filter(Boolean).length;

            return (
              <div
                key={record.id}
                className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm hover:border-amber-400/60 dark:hover:border-amber-500/50 transition-all space-y-3"
              >
                {/* Header item */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <div className="flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-mono text-xs font-black flex items-center justify-center shrink-0">
                      {index + 1}
                    </span>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
                          {record.garduId}
                        </span>
                        <span className="text-xs text-slate-600 dark:text-slate-400 font-semibold truncate max-w-[200px]">
                          {record.namaGardu}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 font-bold">
                          {record.ulp}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-3 mt-0.5 flex-wrap">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-slate-400" />
                          <span>{record.tanggalWaktu}</span>
                        </span>
                        <span className="flex items-center gap-1">
                          <User className="w-3 h-3 text-slate-400" />
                          <span>{record.petugas}</span>
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          Penyulang: {record.penyulang}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 self-end sm:self-auto">
                    <span className="text-[10px] px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-bold flex items-center gap-1">
                      <CloudOff className="w-3 h-3" />
                      <span>Belum Upload</span>
                    </span>
                  </div>
                </div>

                {/* Electrical metrics summary */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  {/* Beban Trafo */}
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1">
                      <Gauge className="w-3 h-3 text-sky-600" />
                      <span>Beban Trafo</span>
                    </div>
                    <div className="mt-1 flex items-baseline gap-1">
                      <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                        {record.persenBeban}%
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        ({record.totalBebanKva} kVA)
                      </span>
                    </div>
                    <div className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                      {record.statusBeban} · Cap: {record.kapasitasKva || 100} kVA
                    </div>
                  </div>

                  {/* Arus Phase */}
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 font-mono text-[11px]">
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold font-sans flex items-center gap-1">
                      <Zap className="w-3 h-3 text-amber-500" />
                      <span>Arus Fasa (A)</span>
                    </div>
                    <div className="mt-1 grid grid-cols-2 gap-x-2 text-slate-800 dark:text-slate-200">
                      <span>R: {record.arusR} A</span>
                      <span>S: {record.arusS} A</span>
                      <span>T: {record.arusT} A</span>
                      <span>N: {record.arusN} A</span>
                    </div>
                  </div>

                  {/* Tegangan Fasa */}
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 font-mono text-[11px]">
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold font-sans flex items-center gap-1">
                      <Zap className="w-3 h-3 text-emerald-600" />
                      <span>Tegangan (V)</span>
                    </div>
                    <div className="mt-1 grid grid-cols-2 gap-x-2 text-slate-800 dark:text-slate-200">
                      <span>RN: {record.teganganRN} V</span>
                      <span>SN: {record.teganganSN} V</span>
                      <span>TN: {record.teganganTN} V</span>
                      <span className="text-amber-600 dark:text-amber-400">
                        Unbal: {record.persenUnbalance}%
                      </span>
                    </div>
                  </div>

                  {/* Bukti Foto Dokumentasi */}
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1">
                      <Image className="w-3 h-3 text-indigo-500" />
                      <span>Foto Bukti ({photoCount}/3)</span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      {record.fotoPengukuranUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewPhoto({
                              url: record.fotoPengukuranUrl!,
                              title: `Pengukuran Gardu ${record.garduId}`,
                            })
                          }
                          className="w-7 h-7 rounded-lg overflow-hidden ring-1 ring-slate-300 dark:ring-slate-700 hover:ring-sky-500 transition-all cursor-pointer shrink-0"
                          title="Lihat Foto Pengukuran"
                        >
                          <img
                            src={record.fotoPengukuranUrl}
                            alt="Pengukuran"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      )}
                      {record.fotoPanelUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewPhoto({
                              url: record.fotoPanelUrl!,
                              title: `Foto Panel PHB-TR ${record.garduId}`,
                            })
                          }
                          className="w-7 h-7 rounded-lg overflow-hidden ring-1 ring-slate-300 dark:ring-slate-700 hover:ring-sky-500 transition-all cursor-pointer shrink-0"
                          title="Lihat Foto Panel"
                        >
                          <img
                            src={record.fotoPanelUrl}
                            alt="Panel"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      )}
                      {record.fotoKeseluruhanUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewPhoto({
                              url: record.fotoKeseluruhanUrl!,
                              title: `Foto Gardu Keseluruhan ${record.garduId}`,
                            })
                          }
                          className="w-7 h-7 rounded-lg overflow-hidden ring-1 ring-slate-300 dark:ring-slate-700 hover:ring-sky-500 transition-all cursor-pointer shrink-0"
                          title="Lihat Foto Gardu"
                        >
                          <img
                            src={record.fotoKeseluruhanUrl}
                            alt="Gardu"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Footer Controls: Destination Info + Sync Now Button */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>
                      Tujuan Sheet:{' '}
                      <strong className="text-slate-800 dark:text-slate-200">
                        {ulpTarget.sheetName}
                      </strong>{' '}
                      (gid={ulpTarget.gid})
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => exportPengukuranToPDF(record)}
                      className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <FileText className="w-3.5 h-3.5 text-sky-600" />
                      <span>Cetak PDF</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSyncSingle(record)}
                      disabled={isItemSyncing || !isOnline}
                      className="h-8 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer active:scale-95"
                    >
                      {isItemSyncing ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                          <span>Mengunggah...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-3.5 h-3.5 text-amber-300" />
                          <span>Sinkron Sekarang</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Photo Preview Modal */}
      {previewPhoto && (
        <div
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-2xl w-full bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl relative"
          >
            <div className="p-4 border-b border-slate-800 flex items-center justify-between text-white">
              <span className="text-xs font-bold truncate">{previewPhoto.title}</span>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="w-7 h-7 rounded-full bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-xs"
              >
                &times;
              </button>
            </div>
            <div className="p-3 max-h-[75vh] flex items-center justify-center bg-black/50">
              <img
                src={previewPhoto.url}
                alt={previewPhoto.title}
                className="max-h-[70vh] w-auto object-contain rounded-xl"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
