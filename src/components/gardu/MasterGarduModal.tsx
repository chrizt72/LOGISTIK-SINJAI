import React, { useState, useEffect, useMemo } from 'react';
import {
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertCircle,
  X,
  RotateCcw,
  Layers,
  Sparkles,
  ClipboardPaste,
  RefreshCw,
  Search,
  MapPin,
  Download,
  Table,
  ExternalLink,
  FolderOpen,
  Wand2,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { PengukuranRecord, Substation, UserSession } from '../../types/gardu';
import {
  GOOGLE_SPREADSHEET_CSV_URL,
  GOOGLE_DRIVE_ROOT_FOLDER_URL,
  MASTER_GARDU_SHEET_NAME,
  fetchLiveSubstationsFromSpreadsheet,
  fetchCombinedPengukuranRecords,
  importMasterGarduRows,
  importMasterGarduFromText,
  resetMasterGarduToDefault,
  isSubstationMatchingUlp,
  getLastSpreadsheetSyncTime,
  getUlpInfo,
} from '../../services/garduStorageService';
import {
  ACTIVE_GOOGLE_SPREADSHEET_ID,
  MASTER_GARDU_SHEET_GID,
  ULP_SHEET_DEFINITIONS,
  PENGUKURAN_HEADER_ROW_2,
  pengukuranRecordToSheetRow,
  resolveUlpSheetName,
} from '../../utils/spreadsheetSchema';
import { downloadMasterWorkbookWithAllUlpSheets } from '../../services/garduExportService';
import {
  subscribeGoogleAuthState,
  initializeAllEmptyUlpSheetsAndDriveFolders,
  reformatAndClearAllUlpSheets,
} from '../../services/garduWorkspaceService';
import { GoogleSignInButton } from './GoogleSignInButton';

interface MasterGarduModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserSession;
  substations: Substation[];
  onSubstationsUpdated: (updated: Substation[]) => void;
  initialTab?: 'ulp_sheets' | 'daftar' | 'live' | 'paste' | 'upload';
}

export const MasterGarduModal: React.FC<MasterGarduModalProps> = ({
  isOpen,
  onClose,
  user,
  substations,
  onSubstationsUpdated,
  initialTab = 'ulp_sheets',
}) => {
  const [activeTab, setActiveTab] = useState<'ulp_sheets' | 'daftar' | 'live' | 'paste' | 'upload'>(
    initialTab
  );
  const [selectedSheetTab, setSelectedSheetTab] = useState<string>(() =>
    resolveUlpSheetName(user.usid)
  );
  const [pengukuranRecords, setPengukuranRecords] = useState<PengukuranRecord[]>([]);
  const [isLoadingRecords, setIsLoadingRecords] = useState(false);
  const [isDownloadingXlsx, setIsDownloadingXlsx] = useState(false);

  const [isGoogleConnected, setIsGoogleConnected] = useState(false);
  const [confirmFormatAll, setConfirmFormatAll] = useState(false);
  const [confirmReformatAndClear, setConfirmReformatAndClear] = useState(false);
  const [isFormattingAll, setIsFormattingAll] = useState(false);
  const [formatProgressMsg, setFormatProgressMsg] = useState('');

  const [csvSourceUrl, setCsvSourceUrl] = useState(GOOGLE_SPREADSHEET_CSV_URL);
  const [pastedText, setPastedText] = useState('');
  const [searchGarduQuery, setSearchGarduQuery] = useState('');
  const [masterPreviewQuery, setMasterPreviewQuery] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [lastSyncDisplay, setLastSyncDisplay] = useState<string | null>(() =>
    getLastSpreadsheetSyncTime()
  );
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  useEffect(() => {
    const unsub = subscribeGoogleAuthState((state) => {
      setIsGoogleConnected(state.isConnected);
    });
    return unsub;
  }, []);

  const loadCombinedRecords = async () => {
    setIsLoadingRecords(true);
    try {
      const records = await fetchCombinedPengukuranRecords();
      setPengukuranRecords(records);
    } finally {
      setIsLoadingRecords(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setSelectedSheetTab(resolveUlpSheetName(user.usid));
      setLastSyncDisplay(getLastSpreadsheetSyncTime());
      setConfirmReset(false);
      setConfirmFormatAll(false);
      setConfirmReformatAndClear(false);
      setFeedback(null);
      loadCombinedRecords();
    }
  }, [isOpen, initialTab, user.usid]);

  const recordsByUlpSheet = useMemo(() => {
    const map = new Map<string, PengukuranRecord[]>();
    for (const def of ULP_SHEET_DEFINITIONS) {
      map.set(def.sheetName, []);
    }
    const sorted = [...pengukuranRecords].sort((a, b) =>
      String(a.id || '').localeCompare(String(b.id || ''))
    );
    for (const rec of sorted) {
      const sName = resolveUlpSheetName(rec.usid || rec.ulp);
      const arr = map.get(sName) || [];
      arr.push(rec);
      map.set(sName, arr);
    }
    return map;
  }, [pengukuranRecords]);

  if (!isOpen) return null;

  const ulpInfo = getUlpInfo(user.usid);
  const activeUlpGardu = substations.filter((g) => isSubstationMatchingUlp(g, user.usid));

  const filteredModalGardu = activeUlpGardu.filter((g) => {
    const q = searchGarduQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      g.id.toLowerCase().includes(q) ||
      g.nama.toLowerCase().includes(q) ||
      g.penyulang.toLowerCase().includes(q) ||
      g.alamat.toLowerCase().includes(q)
    );
  });

  const filteredMasterSubstations = substations.filter((g) => {
    const q = masterPreviewQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      g.id.toLowerCase().includes(q) ||
      g.penyulang.toLowerCase().includes(q) ||
      g.ulp.toLowerCase().includes(q) ||
      (g.garduInduk || '').toLowerCase().includes(q)
    );
  });

  const handleDownloadFullSpreadsheet = async () => {
    setIsDownloadingXlsx(true);
    setFeedback(null);
    try {
      await downloadMasterWorkbookWithAllUlpSheets();
      setFeedback({
        type: 'success',
        message: 'Workbook MASTER_GARDU beserta seluruh Sheet ULP berhasil diunduh (.xlsx)!',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: `Gagal mengunduh file Excel: ${err?.message || 'Coba lagi'}`,
      });
    } finally {
      setIsDownloadingXlsx(false);
    }
  };

  const handleExecuteFormatAllEmptySheets = async () => {
    setConfirmFormatAll(false);
    setIsFormattingAll(true);
    setFeedback(null);
    try {
      const res = await initializeAllEmptyUlpSheetsAndDriveFolders((msg) =>
        setFormatProgressMsg(msg)
      );
      setFeedback({
        type: 'success',
        message: `Berhasil memformat ${res.formattedSheets.length} Sheet ULP pada Google Spreadsheet Aktif & menyiapkan ${res.createdFolders.length} Folder ULP di Google Drive!`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Gagal memformat sheet ULP pada Google Spreadsheet.',
      });
    } finally {
      setIsFormattingAll(false);
      setFormatProgressMsg('');
    }
  };

  const handleExecuteReformatAndClearAll = async () => {
    setConfirmReformatAndClear(false);
    setIsFormattingAll(true);
    setFeedback(null);
    try {
      const res = await reformatAndClearAllUlpSheets((msg) => setFormatProgressMsg(msg));
      setFeedback({
        type: 'success',
        message: `Berhasil memformat ulang ${res.updatedSheets.length} Sheet ULP ke struktur 40 kolom (Zona Proteksi & Segment terpisah, Beban Induk, Jurusan 1 & Jurusan 2) dan membersihkan data existing pada Google Spreadsheet!`,
      });
      loadCombinedRecords();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Gagal memformat ulang sheet ULP pada Google Spreadsheet.',
      });
    } finally {
      setIsFormattingAll(false);
      setFormatProgressMsg('');
    }
  };

  const handleLiveRefresh = async () => {
    setIsProcessing(true);
    setFeedback(null);
    try {
      const res = await fetchLiveSubstationsFromSpreadsheet(csvSourceUrl.trim());
      if (res.success && res.substations.length > 0) {
        onSubstationsUpdated(res.substations);
        const ulpCount = res.substations.filter((g) => isSubstationMatchingUlp(g, user.usid)).length;
        setLastSyncDisplay(getLastSpreadsheetSyncTime() || 'Baru Saja');
        setFeedback({
          type: 'success',
          message: `Sukses menyinkronkan ${res.count} data gardu dari Spreadsheet MASTER_GARDU (${ulpCount} gardu untuk ${user.unit})!`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: res.message || 'Gagal menyinkronkan data dari Spreadsheet.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: `Terjadi kendala jaringan: ${err.message || 'Gagal memuat spreadsheet'}`,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePasteImport = () => {
    if (!pastedText.trim()) {
      setFeedback({
        type: 'error',
        message: 'Silakan tempel (paste) baris data CSV/Spreadsheet terlebih dahulu.',
      });
      return;
    }

    setIsProcessing(true);
    try {
      const res = importMasterGarduFromText(pastedText);
      if (res.count > 0) {
        onSubstationsUpdated(res.substations);
        const ulpCount = res.substations.filter((g) => isSubstationMatchingUlp(g, user.usid)).length;
        setLastSyncDisplay(getLastSpreadsheetSyncTime() || 'Baru Saja');
        setFeedback({
          type: 'success',
          message: `Berhasil memproses ${res.count} baris gardu (${ulpCount} gardu untuk ${user.unit}).`,
        });
        setPastedText('');
      } else {
        setFeedback({
          type: 'error',
          message: 'Format data tidak sesuai dengan struktur MASTER_GARDU.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: `Gagal membaca data: ${err.message || 'Format tidak valid'}`,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessing(true);
    setFeedback(null);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });

      let sheetName = workbook.SheetNames.find(
        (n) =>
          n.trim().toUpperCase() === 'MASTER_GARDU' ||
          n.trim().toUpperCase() === 'MASTER _GARDU' ||
          n.toUpperCase().includes('MASTER')
      );

      if (!sheetName) {
        sheetName = workbook.SheetNames[0];
      }

      const worksheet = workbook.Sheets[sheetName];
      const rawRows: any[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });

      const res = importMasterGarduRows(rawRows);
      if (res.count > 0) {
        onSubstationsUpdated(res.substations);
        const ulpCount = res.substations.filter((g) => isSubstationMatchingUlp(g, user.usid)).length;
        setLastSyncDisplay(getLastSpreadsheetSyncTime() || 'Baru Saja');
        setFeedback({
          type: 'success',
          message: `Sukses mengimpor ${res.count} data gardu dari sheet "${sheetName}" (${ulpCount} gardu untuk ${user.unit})!`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: `Tidak ditemukan baris data yang valid pada sheet "${sheetName}".`,
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: `Gagal membaca file: ${err.message || 'File tidak didukung'}`,
      });
    } finally {
      setIsProcessing(false);
      e.target.value = '';
    }
  };

  const handleResetToDefault = () => {
    const def = resetMasterGarduToDefault();
    onSubstationsUpdated(def);
    setConfirmReset(false);
    const ulpCount = def.filter((g) => isSubstationMatchingUlp(g, user.usid)).length;
    setFeedback({
      type: 'success',
      message: `Database lokal direset (${def.length} gardu, ${ulpCount} gardu untuk ${user.unit}). Gunakan Sinkron MASTER_GARDU untuk memuat ulang data CSV.`,
    });
  };

  const activeUlpSheetRecords = recordsByUlpSheet.get(selectedSheetTab) || [];
  const selectedDef = ULP_SHEET_DEFINITIONS.find((d) => d.sheetName === selectedSheetTab);
  const selectedLiveSheetUrl = selectedDef
    ? `https://docs.google.com/spreadsheets/d/${ACTIVE_GOOGLE_SPREADSHEET_ID}/edit?gid=${selectedDef.gid}#gid=${selectedDef.gid}`
    : `https://docs.google.com/spreadsheets/d/${ACTIVE_GOOGLE_SPREADSHEET_ID}/edit?gid=${MASTER_GARDU_SHEET_GID}#gid=${MASTER_GARDU_SHEET_GID}`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-5xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header Modal */}
        <div className="px-5 py-4 bg-gradient-to-r from-sky-900 to-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center font-black shadow-md shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight">
                Google Spreadsheet Aktif &amp; Folder Google Drive Per ULP
              </h2>
              <p className="text-[11px] sm:text-xs text-sky-200">
                Unit Aktif:{' '}
                <span className="text-amber-300 font-bold">
                  Sheet &ldquo;{resolveUlpSheetName(user.usid)}&rdquo;
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 px-4 pt-2 gap-1.5 shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('ulp_sheets')}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === 'ulp_sheets'
                ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            <Table className="w-3.5 h-3.5" />
            <span>Sheet Pengukuran Per ULP ({pengukuranRecords.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('daftar')}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === 'daftar'
                ? 'border-sky-600 text-sky-600 dark:text-sky-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>
              Gardu {ulpInfo.label} ({activeUlpGardu.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('live')}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === 'live'
                ? 'border-sky-600 text-sky-600 dark:text-sky-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Sinkron MASTER_GARDU</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('paste')}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === 'paste'
                ? 'border-sky-600 text-sky-600 dark:text-sky-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span>Tempel CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('upload')}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === 'upload'
                ? 'border-sky-600 text-sky-600 dark:text-sky-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Excel/CSV</span>
          </button>
        </div>

        {/* Feedback Message */}
        {feedback && (
          <div
            className={`mx-4 mt-3 p-3 rounded-xl text-xs font-semibold flex items-center gap-2 shrink-0 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Tab Contents */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
          {activeTab === 'ulp_sheets' && (
            <div className="space-y-3">
              <div className="p-3.5 bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 rounded-2xl space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-extrabold text-emerald-950 dark:text-emerald-100 flex items-center gap-1.5">
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>Integrasi Google Spreadsheet Aktif &amp; Folder Google Drive ULP</span>
                    </div>
                    <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
                      Sheet ULP yang masih kosong otomatis dibuatkan format tabel 40 kolom (A..AN)
                      sesuai input pengukuran dan foto tersimpan per subfolder ULP.
                    </p>
                  </div>

                  <div className="shrink-0">
                    <GoogleSignInButton />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-emerald-200/70 dark:border-emerald-800/60">
                  <a
                    href={selectedLiveSheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-2xs transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>
                      Buka Sheet &ldquo;{selectedSheetTab}&rdquo;
                      {selectedDef ? ` (gid=${selectedDef.gid})` : ''}
                    </span>
                  </a>

                  {selectedDef && (
                    <a
                      href={selectedDef.driveFolderUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-2 bg-sky-700 hover:bg-sky-800 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-2xs transition-colors"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-amber-300" />
                      <span>Buka Drive {selectedDef.label}</span>
                    </a>
                  )}

                  <a
                    href={GOOGLE_DRIVE_ROOT_FOLDER_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 bg-slate-700 hover:bg-slate-800 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-2xs transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Drive Induk UP3</span>
                  </a>

                  {isGoogleConnected && !confirmFormatAll && !confirmReformatAndClear && (
                    <>
                      <button
                        type="button"
                        onClick={() => setConfirmReformatAndClear(true)}
                        disabled={isFormattingAll}
                        title="Terapkan format 40 Kolom (Zona Proteksi & Segment terpisah, Beban Induk, Jurusan 1 & 2) dan hapus data lama pada seluruh Sheet ULP"
                        className="px-3 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isFormattingAll ? 'animate-spin' : ''}`} />
                        <span>
                          {isFormattingAll
                            ? formatProgressMsg || 'Memproses...'
                            : 'Format Ulang 40 Kolom & Bersihkan Data Lama'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfirmFormatAll(true)}
                        disabled={isFormattingAll}
                        className="px-3 py-2 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>
                          {isFormattingAll
                            ? formatProgressMsg || 'Memformat Sheet...'
                            : 'Format Semua Sheet ULP Kosong & Folder Drive'}
                        </span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={handleDownloadFullSpreadsheet}
                    disabled={isDownloadingXlsx}
                    className="px-3 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ml-auto"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{isDownloadingXlsx ? 'Menyiapkan .xlsx...' : 'Unduh .xlsx'}</span>
                  </button>
                </div>

                {confirmFormatAll && (
                  <div className="p-3 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      Konfirmasi: Buat format header pengukuran 40 kolom (Zona Proteksi &amp; Segment
                      terpisah, Beban Induk, Jurusan 1 &amp; 2) pada seluruh Sheet ULP yang masih
                      kosong di Google Spreadsheet &amp; siapkan subfolder tiap ULP di Google Drive?
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmFormatAll(false)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={handleExecuteFormatAllEmptySheets}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold cursor-pointer"
                      >
                        Ya, Format Sekarang
                      </button>
                    </div>
                  </div>
                )}

                {confirmReformatAndClear && (
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5 text-rose-950 dark:text-rose-200">
                      <span className="font-black">PERINGATAN:</span>
                      <p className="font-medium text-[11px]">
                        Seluruh data baris lama pada 7 sheet ULP di Google Spreadsheet akan{' '}
                        <strong>dibersihkan / dihapus</strong> dan format baru 40 Kolom (A..AN:
                        Zona Proteksi &amp; Segment terpisah, Induk, Jurusan 1, Jurusan 2) akan
                        diterapkan langsung.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmReformatAndClear(false)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={handleExecuteReformatAndClearAll}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black cursor-pointer shadow-sm"
                      >
                        Ya, Format &amp; Hapus Data Lama
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Sheet Selector Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedSheetTab('MASTER_GARDU')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
                    selectedSheetTab === 'MASTER_GARDU'
                      ? 'bg-slate-900 text-amber-300 border-slate-900 dark:bg-amber-400 dark:text-slate-950 dark:border-amber-400 shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span>MASTER_GARDU</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-black/15 dark:bg-black/20">
                    {substations.length}
                  </span>
                </button>

                {ULP_SHEET_DEFINITIONS.map((def) => {
                  const count = (recordsByUlpSheet.get(def.sheetName) || []).length;
                  const isSelected = selectedSheetTab === def.sheetName;
                  const isUserSheet = resolveUlpSheetName(user.usid) === def.sheetName;

                  return (
                    <button
                      key={def.sheetName}
                      type="button"
                      onClick={() => setSelectedSheetTab(def.sheetName)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                          : isUserSheet
                          ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-800 hover:bg-sky-100'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>{def.sheetName}</span>
                      <span
                        className={`text-[10px] font-mono px-1.5 rounded ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        gid={def.gid}
                      </span>
                      {count > 0 && (
                        <span className="text-[10px] font-mono px-1.5 rounded bg-amber-300 text-slate-950 font-extrabold">
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedSheetTab === 'MASTER_GARDU' ? (
                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Pratinjau Sheet <strong>MASTER_GARDU</strong> ({filteredMasterSubstations.length}{' '}
                      dari {substations.length} Gardu Distribusi)
                    </span>
                    <div className="relative w-full sm:w-64">
                      <input
                        type="text"
                        value={masterPreviewQuery}
                        onChange={(e) => setMasterPreviewQuery(e.target.value)}
                        placeholder="Cari trafo, penyulang, GI, ULP..."
                        className="w-full pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                    </div>
                  </div>

                  <div className="border border-slate-300 dark:border-slate-700 rounded-xl overflow-x-auto max-h-72">
                    <table className="w-full text-[11px] border-collapse whitespace-nowrap">
                      <thead className="sticky top-0 z-10 bg-slate-800 text-white">
                        <tr>
                          <th rowSpan={2} className="border border-slate-600 px-2.5 py-1.5 text-left">
                            GARDU INDUK
                          </th>
                          <th rowSpan={2} className="border border-slate-600 px-2.5 py-1.5 text-left">
                            PENYULANG
                          </th>
                          <th rowSpan={2} className="border border-slate-600 px-2.5 py-1.5 text-left">
                            ZONA PROTEKSI
                          </th>
                          <th rowSpan={2} className="border border-slate-600 px-2.5 py-1.5 text-left">
                            TRAFO
                          </th>
                          <th rowSpan={2} className="border border-slate-600 px-2.5 py-1.5 text-center">
                            KONSTRUKSI
                          </th>
                          <th rowSpan={2} className="border border-slate-600 px-2.5 py-1.5 text-center">
                            KHUSUS / UMUM
                          </th>
                          <th
                            colSpan={2}
                            className="border border-slate-600 px-2.5 py-1 text-center bg-slate-900 text-amber-300"
                          >
                            KOORDINAT GARDU
                          </th>
                          <th rowSpan={2} className="border border-slate-600 px-2.5 py-1.5 text-right">
                            TRAFO 3P
                          </th>
                          <th rowSpan={2} className="border border-slate-600 px-2.5 py-1.5 text-right">
                            TRAFO 1P
                          </th>
                          <th rowSpan={2} className="border border-slate-600 px-2.5 py-1.5 text-left">
                            ULP
                          </th>
                        </tr>
                        <tr className="bg-slate-700 text-slate-100">
                          <th className="border border-slate-600 px-2.5 py-1 text-right">X (LAT)</th>
                          <th className="border border-slate-600 px-2.5 py-1 text-right">Y (LNG)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                        {filteredMasterSubstations.slice(0, 120).map((g) => (
                          <tr key={g.id} className="hover:bg-sky-50/60 dark:hover:bg-slate-800/70">
                            <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 font-medium">
                              {g.garduInduk || '-'}
                            </td>
                            <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                              {g.penyulang}
                            </td>
                            <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-slate-500">
                              {g.zonaProteksi || '-'}
                            </td>
                            <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 font-mono font-bold text-sky-700 dark:text-sky-400">
                              {g.id}
                            </td>
                            <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-center uppercase">
                              {g.konstruksi}
                            </td>
                            <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-center">
                              {g.khususUmum || 'UMUM'}
                            </td>
                            <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-right font-mono">
                              {g.koordinatLat.toFixed(6)}
                            </td>
                            <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-right font-mono">
                              {g.koordinatLng.toFixed(6)}
                            </td>
                            <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-right font-mono font-bold">
                              {g.fasa === '3 Fasa' ? g.kapasitasKva : ''}
                            </td>
                            <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-right font-mono font-bold">
                              {g.fasa === '1 Fasa' ? g.kapasitasKva : ''}
                            </td>
                            <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 font-bold">
                              {g.ulp.replace(/^ULP\s+/i, '')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Format Tabel Sheet ULP:{' '}
                      <strong className="text-emerald-700 dark:text-emerald-400">
                        {selectedSheetTab}
                      </strong>{' '}
                      {selectedDef ? (
                        <code className="text-[11px] text-slate-500">(gid={selectedDef.gid})</code>
                      ) : null}{' '}
                      · {activeUlpSheetRecords.length} Baris Tersimpan
                    </span>
                    <button
                      type="button"
                      onClick={loadCombinedRecords}
                      disabled={isLoadingRecords}
                      className="text-[11px] font-bold text-sky-700 dark:text-sky-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${isLoadingRecords ? 'animate-spin' : ''}`} />
                      <span>Muat Ulang Baris</span>
                    </button>
                  </div>

                  <div className="border border-slate-300 dark:border-slate-700 rounded-xl overflow-x-auto max-h-72">
                    <table className="w-full text-[11px] border-collapse whitespace-nowrap">
                      <thead className="sticky top-0 z-10">
                        <tr className="bg-emerald-900 text-white">
                          <th rowSpan={2} className="border border-emerald-700 px-2.5 py-1.5 text-center">
                            NO
                          </th>
                          <th rowSpan={2} className="border border-emerald-700 px-2.5 py-1.5 text-left">
                            TANGGAL &amp; WAKTU (WITA)
                          </th>
                          <th
                            colSpan={9}
                            className="border border-emerald-700 px-2.5 py-1 text-center bg-sky-900 text-amber-300"
                          >
                            IDENTITAS GARDU DISTRIBUSI (SESUAI MASTER_GARDU)
                          </th>
                          <th colSpan={3} className="border border-emerald-700 px-2.5 py-1 text-center bg-slate-800">
                            KOORDINAT LOKASI GPS
                          </th>
                          <th
                            colSpan={6}
                            className="border border-emerald-700 px-2.5 py-1 text-center bg-amber-700 text-white"
                          >
                            PENGUKURAN BEBAN INDUK (PANGKAL TRAFO)
                          </th>
                          <th colSpan={5} className="border border-emerald-700 px-2.5 py-1 text-center bg-indigo-900">
                            PENGUKURAN BEBAN JURUSAN 1
                          </th>
                          <th colSpan={5} className="border border-emerald-700 px-2.5 py-1 text-center bg-indigo-950">
                            PENGUKURAN BEBAN JURUSAN 2
                          </th>
                          <th
                            colSpan={4}
                            className="border border-emerald-700 px-2.5 py-1 text-center bg-emerald-800 text-amber-200"
                          >
                            ANALISIS PEMBEBANAN TRAFO
                          </th>
                          <th colSpan={4} className="border border-emerald-700 px-2.5 py-1 text-center bg-slate-800">
                            DOKUMENTASI FOTO &amp; CATATAN LAPANGAN
                          </th>
                          <th colSpan={2} className="border border-emerald-700 px-2.5 py-1 text-center bg-sky-950">
                            IDENTITAS PELAKSANA
                          </th>
                        </tr>
                        <tr className="bg-slate-800 text-slate-100">
                          {PENGUKURAN_HEADER_ROW_2.slice(2).map((colTitle, idx) => (
                            <th
                              key={`${idx}-${colTitle}`}
                              className="border border-slate-600 px-2.5 py-1 text-left font-bold"
                            >
                              {colTitle}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                        {activeUlpSheetRecords.length > 0 ? (
                          activeUlpSheetRecords.map((rec, idx) => {
                            const rowCells = pengukuranRecordToSheetRow(rec, idx + 1);
                            return (
                              <tr
                                key={rec.id}
                                className="hover:bg-emerald-50/50 dark:hover:bg-slate-800/70"
                              >
                                {rowCells.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className={`border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 ${
                                      cIdx === 6
                                        ? 'font-mono font-bold text-sky-700 dark:text-sky-400'
                                        : cIdx >= 14 && cIdx <= 33
                                        ? 'font-mono text-right font-semibold'
                                        : ''
                                    }`}
                                  >
                                    {String(cell)}
                                  </td>
                                ))}
                              </tr>
                            );
                          })
                        ) : (
                          <tr>
                            <td
                              colSpan={40}
                              className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                            >
                              Format 40 kolom (Zona Proteksi &amp; Segment terpisah) siap digunakan
                              pada Sheet <strong>{selectedSheetTab}</strong>. Isi form pengukuran
                              lalu klik <strong>Simpan &amp; Kirim</strong> untuk membuat header
                              otomatis &amp; mengisi baris ke Google Spreadsheet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'daftar' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <input
                    type="text"
                    value={searchGarduQuery}
                    onChange={(e) => setSearchGarduQuery(e.target.value)}
                    placeholder={`Cari dari ${activeUlpGardu.length} gardu ${ulpInfo.label} ${
                      ulpInfo.prefix ? `(${ulpInfo.prefix})` : ''
                    }...`}
                    className="w-full pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                </div>

                {confirmReset ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleResetToDefault}
                      className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                    >
                      Ya, Reset ({substations.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="px-2.5 py-1 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-[11px] font-bold cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="text-[11px] text-slate-600 dark:text-slate-400 hover:text-sky-600 flex items-center gap-1 font-semibold shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Cache MASTER_GARDU</span>
                  </button>
                )}
              </div>

              <div className="border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                {filteredModalGardu.length > 0 ? (
                  filteredModalGardu.map((g) => (
                    <div
                      key={g.id}
                      className="p-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 flex items-center justify-between text-xs gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-sky-700 dark:text-sky-400 bg-sky-50 dark:bg-sky-950 px-1.5 py-0.5 rounded shrink-0">
                            {g.id}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                            {g.nama}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate">{g.alamat}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-bold text-sky-800 dark:text-sky-300 bg-sky-100 dark:bg-sky-900/60 px-2 py-0.5 rounded text-[11px]">
                          {g.kapasitasKva} kVA
                        </span>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {g.fasa} · {g.konstruksi}
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Tidak ada gardu yang cocok dengan pencarian &ldquo;{searchGarduQuery}&rdquo;.
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'live' && (
            <div className="space-y-4">
              <div className="p-4 bg-gradient-to-br from-sky-50 to-indigo-50 dark:from-sky-950/30 dark:to-indigo-950/30 border border-sky-200 dark:border-sky-800/60 rounded-2xl space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-sky-950 dark:text-sky-100 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    Sinkronisasi Database Sheet &ldquo;{MASTER_GARDU_SHEET_NAME}&rdquo;
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                    Memuat ulang daftar gardu distribusi dari Spreadsheet Aktif atau file{' '}
                    <strong>MASTER_GARDU</strong> terlampir. Terakhir sinkron:{' '}
                    <strong>{lastSyncDisplay || 'Tersedia Otomatis'}</strong>.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleLiveRefresh}
                  disabled={isProcessing}
                  className="w-full py-3 px-4 bg-sky-600 hover:bg-sky-500 active:scale-[0.99] disabled:opacity-50 text-white rounded-xl text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-sky-600/20 transition-all cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${isProcessing ? 'animate-spin' : ''}`} />
                  <span>
                    {isProcessing
                      ? 'Sedang Memuat & Menyinkronkan Data...'
                      : 'MUAT ULANG DATA MASTER_GARDU SEKARANG'}
                  </span>
                </button>
              </div>

              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                  URL Sumber Export CSV Google Spreadsheet:
                </label>
                <input
                  type="text"
                  value={csvSourceUrl}
                  onChange={(e) => setCsvSourceUrl(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>
          )}

          {activeTab === 'paste' && (
            <div className="space-y-3">
              <div className="text-xs text-slate-600 dark:text-slate-400">
                Salin (Copy) teks baris dari sheet <strong>&ldquo;MASTER_GARDU&rdquo;</strong> lalu
                tempel di kotak berikut:
              </div>
              <textarea
                rows={7}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Tempel baris CSV MASTER_GARDU di sini..."
                className="w-full p-3 font-mono text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={handlePasteImport}
                  disabled={isProcessing}
                  className="px-4 py-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isProcessing ? 'Memproses...' : 'Proses & Terapkan Data'}</span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'upload' && (
            <div className="space-y-4">
              <div className="text-xs text-slate-600 dark:text-slate-400">
                Pilih file <strong>Excel (.xlsx)</strong> atau <strong>CSV</strong> dengan struktur
                sheet <strong>MASTER_GARDU</strong> untuk memperbarui daftar gardu:
              </div>
              <label className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-sky-500 rounded-3xl p-6 flex flex-col items-center justify-center cursor-pointer transition-colors bg-slate-50/50 dark:bg-slate-800/40">
                <Upload className="w-8 h-8 text-sky-600 mb-2" />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Klik untuk pilih file .xlsx atau .csv
                </span>
                <span className="text-[11px] text-slate-500 mt-1">
                  Mendukung format 37 kolom MASTER_GARDU UP3 Bulukumba
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileUpload}
                  className="hidden"
                  disabled={isProcessing}
                />
              </label>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-850 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <span className="text-[11px] text-slate-500 font-semibold">
            {substations.length} gardu MASTER_GARDU ({activeUlpGardu.length} {ulpInfo.label}) ·{' '}
            {pengukuranRecords.length} data pengukuran tersimpan
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
