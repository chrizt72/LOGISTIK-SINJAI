import React, { useState, useEffect, useMemo } from 'react';
import {
  Database,
  RefreshCw,
  Search,
  ExternalLink,
  AlertCircle,
  Loader2,
  FileSpreadsheet,
  X,
  Eye,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';
import { DataGarduSheetRow, DataGarduSheetSnapshot } from '../types/warehouse';
import {
  DATA_GARDU_SHEET_GID,
  getAccessToken,
  getStoredDataGarduSnapshot,
  googleSignIn,
  hasValidCachedAccessToken,
  syncAndReadDataGarduFromGoogleSheet,
} from '../services/googleWorkspace';

interface DataGarduSectionProps {
  accessToken: string | null;
  onTriggerSound?: (kind: 'scan' | 'error' | 'commit') => void;
}

const ITEMS_PER_PAGE = 50;

function displayCell(value?: string): string {
  const v = String(value || '').trim();
  return v.length > 0 ? v : '-';
}

function cleanColumnHint(label: string | undefined, fallback: string): string {
  const cleaned = String(label || '')
    .replace(/\s*\([A-Z]{1,2}(?:\s*,\s*[A-Z]{1,2})*\)\s*$/i, '')
    .trim();
  return cleaned || fallback;
}

function resolveBebanFields(
  row: DataGarduSheetRow,
  rawHeaders?: { bebanAA?: string; bebanAB?: string; bebanAC?: string }
): { bebanPersen: string; bebanKva: string; statusBeban: string } {
  const entries = [
    { val: String(row.bebanAA || '').trim(), hdr: String(rawHeaders?.bebanAA || '').toUpperCase() },
    { val: String(row.bebanAB || '').trim(), hdr: String(rawHeaders?.bebanAB || '').toUpperCase() },
    { val: String(row.bebanAC || '').trim(), hdr: String(rawHeaders?.bebanAC || '').toUpperCase() },
  ];

  let persenIdx = entries.findIndex(
    (e) => e.hdr.includes('%') || e.hdr.includes('PERSEN')
  );
  let kvaIdx = entries.findIndex(
    (e, idx) => idx !== persenIdx && e.hdr.includes('KVA')
  );
  let statusIdx = entries.findIndex(
    (e, idx) =>
      idx !== persenIdx &&
      idx !== kvaIdx &&
      (e.hdr.includes('STATUS') || e.hdr.includes('KET'))
  );

  const used = new Set<number>(
    [persenIdx, kvaIdx, statusIdx].filter((i) => i >= 0)
  );

  if (statusIdx < 0) {
    statusIdx = entries.findIndex(
      (e, idx) =>
        !used.has(idx) &&
        /OVER\s*LOAD|NORMAL|UNDER\s*LOAD|SEIMBANG/i.test(e.val)
    );
    if (statusIdx >= 0) used.add(statusIdx);
  }
  if (persenIdx < 0) {
    persenIdx = entries.findIndex(
      (e, idx) => !used.has(idx) && e.val.includes('%')
    );
    if (persenIdx >= 0) used.add(persenIdx);
  }

  // Fallback to positional mapping (AA -> Beban %, AB -> Beban KVA, AC -> Status Beban)
  const remaining = [0, 1, 2].filter((i) => !used.has(i));
  if (persenIdx < 0 && remaining.length > 0) {
    persenIdx = remaining.shift()!;
  }
  if (kvaIdx < 0 && remaining.length > 0) {
    kvaIdx = remaining.shift()!;
  }
  if (statusIdx < 0 && remaining.length > 0) {
    statusIdx = remaining.shift()!;
  }

  return {
    bebanPersen: entries[persenIdx]?.val || '',
    bebanKva: entries[kvaIdx]?.val || '',
    statusBeban: entries[statusIdx]?.val || '',
  };
}

function getStatusBebanBadgeClass(status: string): string {
  const s = String(status || '').trim().toUpperCase();
  if (!s || s === '-') {
    return 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400';
  }
  if (s.includes('OVERLOAD') || s.includes('OVER LOAD')) {
    return 'bg-red-600 text-white border border-red-700';
  }
  if (s.includes('UNDERLOAD') || s.includes('UNDER LOAD')) {
    return 'bg-emerald-600 text-white border border-emerald-700';
  }
  if (s.includes('NORMAL')) {
    return 'bg-blue-600 text-white border border-blue-700';
  }
  return 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100';
}

export const DataGarduSection: React.FC<DataGarduSectionProps> = ({
  accessToken,
  onTriggerSound,
}) => {
  const [snapshot, setSnapshot] = useState<DataGarduSheetSnapshot | null>(() =>
    getStoredDataGarduSnapshot()
  );
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [showUrlLinker, setShowUrlLinker] = useState<boolean>(false);
  const [sheetUrlInput, setSheetUrlInput] = useState<string>(
    () => getStoredDataGarduSnapshot()?.spreadsheetUrl || ''
  );

  // Filter & pagination state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [penyulangFilter, setPenyulangFilter] = useState<string>('ALL');
  const [fasaFilter, setFasaFilter] = useState<string>('ALL');
  const [measurementFilter, setMeasurementFilter] = useState<
    'ALL' | 'MEASURED' | 'UNMEASURED'
  >('ALL');
  const [statusBebanFilter, setStatusBebanFilter] = useState<string>('ALL');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [selectedRow, setSelectedRow] = useState<DataGarduSheetRow | null>(null);

  const handleSyncFromSheet = async (customUrlOrId?: string) => {
    setSyncError(null);
    setIsSyncing(true);
    try {
      let token =
        accessToken || (hasValidCachedAccessToken() ? await getAccessToken() : null);
      if (!token) {
        const signInRes = await googleSignIn();
        token = signInRes?.accessToken || null;
      }
      if (!token) {
        throw new Error(
          'Silakan login akun Google terlebih dahulu untuk membaca Sheet MASTER GARDU.'
        );
      }

      const fresh = await syncAndReadDataGarduFromGoogleSheet(token, customUrlOrId);
      setSnapshot(fresh);
      setSheetUrlInput(fresh.spreadsheetUrl);
      setShowUrlLinker(false);
      setCurrentPage(1);
      if (onTriggerSound) onTriggerSound('commit');
    } catch (err: any) {
      if (onTriggerSound) onTriggerSound('error');
      setSyncError(
        err?.message ||
          `Gagal membaca data dari Sheet "MASTER GARDU" (gid=${DATA_GARDU_SHEET_GID}).`
      );
    } finally {
      setIsSyncing(false);
    }
  };

  // Auto-fetch once on open if accessToken is active and snapshot is empty
  useEffect(() => {
    if (!snapshot && accessToken && !isSyncing) {
      handleSyncFromSheet();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const rows = useMemo(() => snapshot?.rows || [], [snapshot]);
  const headers = useMemo(
    () => ({
      teganganW: cleanColumnHint(snapshot?.headers?.teganganW, 'Tegangan 1'),
      teganganX: cleanColumnHint(snapshot?.headers?.teganganX, 'Tegangan 2'),
      bebanAA: cleanColumnHint(snapshot?.headers?.bebanAA, 'Beban %'),
      bebanAB: cleanColumnHint(snapshot?.headers?.bebanAB, 'Beban KVA'),
      bebanAC: cleanColumnHint(snapshot?.headers?.bebanAC, 'Status Beban'),
    }),
    [snapshot?.headers]
  );

  const penyulangOptions = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => {
      if (r.penyulang) set.add(r.penyulang);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const fasaOptions = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => {
      if (r.fasaTrafo) set.add(r.fasaTrafo);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (penyulangFilter !== 'ALL' && row.penyulang !== penyulangFilter) {
        return false;
      }
      if (fasaFilter !== 'ALL' && row.fasaTrafo !== fasaFilter) {
        return false;
      }
      const hasMeasurement = Boolean(
        row.tanggalPengukuranTerakhir ||
          row.arusR ||
          row.arusS ||
          row.arusT ||
          row.arusN ||
          row.teganganW ||
          row.teganganX
      );
      if (measurementFilter === 'MEASURED' && !hasMeasurement) return false;
      if (measurementFilter === 'UNMEASURED' && hasMeasurement) return false;

      if (statusBebanFilter !== 'ALL') {
        const beban = resolveBebanFields(row, snapshot?.headers);
        const s = String(beban.statusBeban || '').trim().toUpperCase();
        if (statusBebanFilter === 'NORMAL') {
          if (!s.includes('NORMAL')) return false;
        } else if (statusBebanFilter === 'OVERLOAD') {
          if (!s.includes('OVERLOAD') && !s.includes('OVER LOAD')) return false;
        } else if (statusBebanFilter === 'UNDERLOAD') {
          if (!s.includes('UNDERLOAD') && !s.includes('UNDER LOAD')) return false;
        }
      }

      if (!q) return true;
      const haystack = [
        row.kodeGardu || '',
        row.namaGardu || '',
        row.konstruksi,
        row.penyulang,
        row.keypoint,
        row.segment,
        row.kvaTrafo,
        row.fasaTrafo,
        row.tanggalPengukuranTerakhir,
        row.petugasPenginput,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [rows, penyulangFilter, fasaFilter, measurementFilter, statusBebanFilter, searchQuery, snapshot?.headers]);

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, penyulangFilter, fasaFilter, measurementFilter, statusBebanFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredRows.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredRows, safePage]);

  const summaryStats = useMemo(() => {
    let measured = 0;
    let totalKva = 0;
    for (const r of rows) {
      if (
        r.tanggalPengukuranTerakhir ||
        r.arusR ||
        r.arusS ||
        r.arusT ||
        r.teganganW
      ) {
        measured++;
      }
      const parsedKva = parseFloat(String(r.kvaTrafo || '').replace(/[^\d.,]/g, '').replace(',', '.'));
      if (Number.isFinite(parsedKva)) {
        totalKva += parsedKva;
      }
    }
    return {
      total: rows.length,
      measured,
      unmeasured: Math.max(0, rows.length - measured),
      totalKva,
    };
  }, [rows]);

  return (
    <div className="space-y-4">
      {/* Action Bar & Sinkronisasi Sheet DATA TEKNIK SINJAI */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-4 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => handleSyncFromSheet()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0b4f6c] hover:bg-[#083d54] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 transition-colors shadow-xs"
            >
              {isSyncing ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <RefreshCw className="w-4 h-4 text-[#facc15] shrink-0" />
              )}
              <span>{snapshot ? 'Refresh Data Gardu' : 'Muat Data dari Sheet'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowUrlLinker((v) => !v)}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Tautkan URL Sheet</span>
            </button>

            {snapshot?.spreadsheetUrl && (
              <a
                href={snapshot.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                <span>Buka Sheet</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            )}
          </div>
        </div>

        {showUrlLinker && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="text"
              value={sheetUrlInput}
              onChange={(e) => setSheetUrlInput(e.target.value)}
              placeholder={`Tempel URL Google Spreadsheet "DATA TEKNIK SINJAI" (gid=${DATA_GARDU_SHEET_GID})...`}
              className="flex-1 min-h-[40px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
            />
            <button
              type="button"
              disabled={isSyncing || !sheetUrlInput.trim()}
              onClick={() => handleSyncFromSheet(sheetUrlInput.trim())}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap"
            >
              Hubungkan &amp; Muat
            </button>
          </div>
        )}

        {syncError && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">{syncError}</p>
              <p className="text-[11px] opacity-90">
                Pastikan akun Google yang login memiliki akses ke file Spreadsheet{' '}
                <strong>DATA TEKNIK SINJAI</strong> yang berisi tab{' '}
                <strong>MASTER GARDU</strong> (gid={DATA_GARDU_SHEET_GID}), atau tempel URL
                spreadsheet melalui tombol <strong>Tautkan URL Sheet</strong>.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Ringkasan KPI */}
      {snapshot && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Total Data Gardu
            </div>
            <div className="text-xl font-extrabold font-mono text-[#083d54] dark:text-white mt-0.5 tabular-nums">
              {summaryStats.total}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Sudah Ada Pengukuran
            </div>
            <div className="text-xl font-extrabold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
              {summaryStats.measured}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Belum Diukur
            </div>
            <div className="text-xl font-extrabold font-mono text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">
              {summaryStats.unmeasured}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Total Kapasitas (kVA)
            </div>
            <div className="text-xl font-extrabold font-mono text-[#0b4f6c] dark:text-cyan-300 mt-0.5 tabular-nums">
              {summaryStats.totalKva.toLocaleString('id-ID')}
            </div>
          </div>
        </div>
      )}

      {/* Filter & Pencarian */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari penyulang, segment, konstruksi, petugas..."
              className="w-full min-h-[40px] pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
            />
          </div>

          <select
            value={penyulangFilter}
            onChange={(e) => setPenyulangFilter(e.target.value)}
            aria-label="Filter Penyulang"
            className="min-h-[40px] px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-medium"
          >
            <option value="ALL">Semua Penyulang ({penyulangOptions.length})</option>
            {penyulangOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={fasaFilter}
            onChange={(e) => setFasaFilter(e.target.value)}
            aria-label="Filter Fasa Trafo"
            className="min-h-[40px] px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-medium"
          >
            <option value="ALL">Semua Fasa Trafo</option>
            {fasaOptions.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <select
            value={measurementFilter}
            onChange={(e) =>
              setMeasurementFilter(
                e.target.value as 'ALL' | 'MEASURED' | 'UNMEASURED'
              )
            }
            aria-label="Filter Status Pengukuran"
            className="min-h-[40px] px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-medium"
          >
            <option value="ALL">Semua Status Pengukuran</option>
            <option value="MEASURED">Sudah Ada Pengukuran</option>
            <option value="UNMEASURED">Belum Ada Pengukuran</option>
          </select>

          <select
            value={statusBebanFilter}
            onChange={(e) => setStatusBebanFilter(e.target.value)}
            aria-label="Filter Status Beban"
            className="min-h-[40px] px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-medium"
          >
            <option value="ALL">Semua Status Beban</option>
            <option value="NORMAL">Normal</option>
            <option value="OVERLOAD">Overload</option>
            <option value="UNDERLOAD">Underload</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            Menampilkan <strong>{paginatedRows.length}</strong> dari{' '}
            <strong>{filteredRows.length}</strong> gardu
            {rows.length !== filteredRows.length ? ` (total ${rows.length})` : ''}
          </span>
          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Prev</span>
              </button>
              <span className="font-mono font-bold px-2 text-slate-700 dark:text-slate-200">
                Hal {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Empty State */}
      {!snapshot && !isSyncing && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
          <Database className="w-10 h-10 text-[#0b4f6c] dark:text-[#facc15] mx-auto" />
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Data Gardu Belum Dimuat
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Tekan tombol <strong>Muat Data dari Sheet</strong> untuk membaca Sheet{' '}
              <strong>MASTER GARDU</strong> (gid={DATA_GARDU_SHEET_GID}) dari Spreadsheet{' '}
              <strong>DATA TEKNIK SINJAI</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleSyncFromSheet()}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0b4f6c] hover:bg-[#083d54] text-white text-xs font-bold inline-flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4 text-[#facc15]" />
            <span>Muat Data dari Sheet</span>
          </button>
        </div>
      )}

      {/* Loading State */}
      {isSyncing && !snapshot && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2.5">
          <Loader2 className="w-8 h-8 text-[#0b4f6c] dark:text-[#facc15] animate-spin mx-auto" />
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Mengambil data dari Spreadsheet DATA TEKNIK SINJAI · MASTER GARDU...
          </p>
        </div>
      )}

      {/* Mobile Cards */}
      {snapshot && (
        <div className="md:hidden space-y-2.5">
          {paginatedRows.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center text-xs text-slate-500">
              Tidak ada data gardu yang sesuai dengan filter pencarian.
            </div>
          ) : (
            paginatedRows.map((row) => {
              const beban = resolveBebanFields(row, snapshot?.headers);
              return (
                <div
                  key={`mob-${row.rowNumber}`}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 space-y-2.5 text-xs shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          #{row.rowNumber}
                        </span>
                        {row.kodeGardu && (
                          <span className="font-mono text-xs font-extrabold text-[#083d54] dark:text-[#facc15]">
                            {row.kodeGardu}
                          </span>
                        )}
                        {row.konstruksi && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-cyan-50 dark:bg-cyan-950/60 text-[#0b4f6c] dark:text-cyan-300">
                            {row.konstruksi}
                          </span>
                        )}
                      </div>
                      {row.namaGardu && (
                        <div className="font-bold text-slate-900 dark:text-white truncate">
                          {row.namaGardu}
                        </div>
                      )}
                      <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        {displayCell(row.penyulang)} · {displayCell(row.keypoint)} ·{' '}
                        {displayCell(row.segment)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedRow(row)}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-[11px] flex items-center gap-1 shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Detail</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      <div className="text-[10px] text-slate-500">kVA Trafo</div>
                      <div className="font-mono font-bold text-slate-900 dark:text-white">
                        {displayCell(row.kvaTrafo)}
                      </div>
                    </div>
                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      <div className="text-[10px] text-slate-500">Fasa Trafo</div>
                      <div className="font-bold text-slate-900 dark:text-white">
                        {displayCell(row.fasaTrafo)}
                      </div>
                    </div>
                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      <div className="text-[10px] text-slate-500">Tgl Ukur Terakhir</div>
                      <div className="font-mono font-bold text-slate-900 dark:text-white truncate">
                        {displayCell(row.tanggalPengukuranTerakhir)}
                      </div>
                    </div>
                  </div>

                  {/* Arus Pengukuran R, S, T, N */}
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase text-slate-700 dark:text-slate-200">
                      Arus Pengukuran
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 font-mono text-[11px] text-center">
                      <div className="bg-red-600 text-white rounded-lg py-1.5 px-1.5 shadow-2xs">
                        <span className="text-[9px] font-bold opacity-90 block">R</span>
                        <strong className="font-extrabold">
                          {displayCell(row.arusR)}
                        </strong>
                      </div>
                      <div className="bg-yellow-400 text-slate-950 rounded-lg py-1.5 px-1.5 shadow-2xs">
                        <span className="text-[9px] font-bold opacity-85 block">S</span>
                        <strong className="font-extrabold">
                          {displayCell(row.arusS)}
                        </strong>
                      </div>
                      <div className="bg-black text-white rounded-lg py-1.5 px-1.5 shadow-2xs">
                        <span className="text-[9px] font-bold opacity-85 block">T</span>
                        <strong className="font-extrabold">
                          {displayCell(row.arusT)}
                        </strong>
                      </div>
                      <div className="bg-blue-600 text-white rounded-lg py-1.5 px-1.5 shadow-2xs">
                        <span className="text-[9px] font-bold opacity-90 block">N</span>
                        <strong className="font-extrabold">
                          {displayCell(row.arusN)}
                        </strong>
                      </div>
                    </div>
                  </div>

                  {/* Tegangan Pengukuran */}
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-1 text-[11px]">
                    <div className="text-[10px] font-bold text-slate-500 uppercase">
                      Tegangan Pengukuran
                    </div>
                    <div className="grid grid-cols-2 gap-2 font-mono text-slate-800 dark:text-slate-200">
                      <div>
                        {headers.teganganW}: <strong>{displayCell(row.teganganW)}</strong>
                      </div>
                      <div>
                        {headers.teganganX}: <strong>{displayCell(row.teganganX)}</strong>
                      </div>
                    </div>
                  </div>

                  {/* Beban %, Beban KVA, Status Beban */}
                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      <div className="text-[10px] text-slate-500 font-semibold">Beban %</div>
                      <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                        {displayCell(beban.bebanPersen)}
                      </div>
                    </div>
                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      <div className="text-[10px] text-slate-500 font-semibold">Beban KVA</div>
                      <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                        {displayCell(beban.bebanKva)}
                      </div>
                    </div>
                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      <div className="text-[10px] text-slate-500 font-semibold">Status Beban</div>
                      <div className="mt-0.5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${getStatusBebanBadgeClass(
                            beban.statusBeban
                          )}`}
                        >
                          {displayCell(beban.statusBeban)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between pt-0.5">
                    <span>Petugas Penginput:</span>
                    <strong className="text-slate-800 dark:text-slate-200">
                      {displayCell(row.petugasPenginput)}
                    </strong>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Desktop Table */}
      {snapshot && (
        <div className="hidden md:block bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#083d54] text-white text-[11px] font-bold uppercase tracking-wide">
                  <th className="py-3 px-3 whitespace-nowrap">Baris / Gardu</th>
                  <th className="py-3 px-3 whitespace-nowrap">Konstruksi</th>
                  <th className="py-3 px-3 whitespace-nowrap">Penyulang</th>
                  <th className="py-3 px-3 whitespace-nowrap">Keypoint</th>
                  <th className="py-3 px-3 whitespace-nowrap">Segment</th>
                  <th className="py-3 px-3 whitespace-nowrap text-right">kVA Trafo</th>
                  <th className="py-3 px-3 whitespace-nowrap">Fasa</th>
                  <th className="py-3 px-3 whitespace-nowrap">Tgl Ukur Terakhir</th>
                  <th className="py-3 px-3 whitespace-nowrap text-center bg-red-600 text-white">
                    Arus R
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap text-center bg-yellow-400 text-slate-950">
                    Arus S
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap text-center bg-black text-white">
                    Arus T
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap text-center bg-blue-600 text-white">
                    Arus N
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap text-center">
                    {headers.teganganW}
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap text-center">
                    {headers.teganganX}
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap text-center">
                    Beban %
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap text-center">
                    Beban KVA
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap text-center">
                    Status Beban
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap">Petugas Penginput</th>
                  <th className="py-3 px-3 whitespace-nowrap text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {paginatedRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={19}
                      className="py-8 text-center text-slate-500 dark:text-slate-400"
                    >
                      Tidak ada data gardu yang sesuai dengan filter pencarian.
                    </td>
                  </tr>
                ) : (
                  paginatedRows.map((row) => {
                    const beban = resolveBebanFields(row, snapshot?.headers);
                    return (
                      <tr
                        key={`desk-${row.rowNumber}`}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-mono text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            #{row.rowNumber}
                            {row.kodeGardu ? ` · ${row.kodeGardu}` : ''}
                          </div>
                          {row.namaGardu && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[160px] truncate">
                              {row.namaGardu}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-medium text-slate-800 dark:text-slate-200">
                          {displayCell(row.konstruksi)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-bold text-[#083d54] dark:text-cyan-300">
                          {displayCell(row.penyulang)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {displayCell(row.keypoint)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {displayCell(row.segment)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                          {displayCell(row.kvaTrafo)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {displayCell(row.fasaTrafo)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono tabular-nums text-slate-700 dark:text-slate-200">
                          {displayCell(row.tanggalPengukuranTerakhir)}
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap text-center font-mono tabular-nums">
                          <span className="inline-block min-w-[40px] px-2 py-0.5 rounded-md bg-red-600 text-white font-bold">
                            {displayCell(row.arusR)}
                          </span>
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap text-center font-mono tabular-nums">
                          <span className="inline-block min-w-[40px] px-2 py-0.5 rounded-md bg-yellow-400 text-slate-950 font-bold">
                            {displayCell(row.arusS)}
                          </span>
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap text-center font-mono tabular-nums">
                          <span className="inline-block min-w-[40px] px-2 py-0.5 rounded-md bg-black text-white font-bold">
                            {displayCell(row.arusT)}
                          </span>
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap text-center font-mono tabular-nums">
                          <span className="inline-block min-w-[40px] px-2 py-0.5 rounded-md bg-blue-600 text-white font-bold">
                            {displayCell(row.arusN)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-center font-mono tabular-nums">
                          {displayCell(row.teganganW)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-center font-mono tabular-nums">
                          {displayCell(row.teganganX)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-center font-mono tabular-nums font-semibold">
                          {displayCell(beban.bebanPersen)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-center font-mono tabular-nums font-semibold">
                          {displayCell(beban.bebanKva)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-center">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${getStatusBebanBadgeClass(
                              beban.statusBeban
                            )}`}
                          >
                            {displayCell(beban.statusBeban)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 dark:text-slate-200">
                          {displayCell(row.petugasPenginput)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-center">
                          <button
                            type="button"
                            onClick={() => setSelectedRow(row)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-[11px] inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Detail</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {selectedRow && (() => {
        const selectedBeban = resolveBebanFields(selectedRow, snapshot?.headers);
        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 pb-[calc(env(safe-area-inset-bottom,0px)+68px)] sm:p-4"
            onClick={() => setSelectedRow(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl sm:rounded-2xl p-4 sm:p-5 max-w-xl w-full max-h-[85vh] overflow-y-auto shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <div className="text-[10px] font-mono font-bold uppercase text-[#0b4f6c] dark:text-[#facc15]">
                    DATA GARDU · BARIS #{selectedRow.rowNumber}
                    {selectedRow.kodeGardu ? ` · ${selectedRow.kodeGardu}` : ''}
                  </div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {selectedRow.namaGardu ||
                      `${displayCell(selectedRow.penyulang)} — ${displayCell(
                        selectedRow.segment
                      )}`}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedRow(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-[10px] text-slate-500">Konstruksi</div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {displayCell(selectedRow.konstruksi)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-[10px] text-slate-500">Penyulang</div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {displayCell(selectedRow.penyulang)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-[10px] text-slate-500">Keypoint</div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {displayCell(selectedRow.keypoint)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-[10px] text-slate-500">Segment</div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {displayCell(selectedRow.segment)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-[10px] text-slate-500">kVA Trafo</div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white">
                    {displayCell(selectedRow.kvaTrafo)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-[10px] text-slate-500">Fasa Trafo</div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {displayCell(selectedRow.fasaTrafo)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 col-span-2">
                  <div className="text-[10px] text-slate-500">
                    Tanggal Pengukuran Terakhir
                  </div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white">
                    {displayCell(selectedRow.tanggalPengukuranTerakhir)}
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase">
                  Arus Pengukuran
                </div>
                <div className="grid grid-cols-4 gap-2 text-center font-mono text-xs">
                  <div className="bg-red-600 text-white p-2 rounded-lg">
                    <div className="text-[10px] font-bold opacity-90">R</div>
                    <strong className="font-extrabold">{displayCell(selectedRow.arusR)}</strong>
                  </div>
                  <div className="bg-yellow-400 text-slate-950 p-2 rounded-lg">
                    <div className="text-[10px] font-bold opacity-85">S</div>
                    <strong className="font-extrabold">{displayCell(selectedRow.arusS)}</strong>
                  </div>
                  <div className="bg-black text-white p-2 rounded-lg">
                    <div className="text-[10px] font-bold opacity-85">T</div>
                    <strong className="font-extrabold">{displayCell(selectedRow.arusT)}</strong>
                  </div>
                  <div className="bg-blue-600 text-white p-2 rounded-lg">
                    <div className="text-[10px] font-bold opacity-90">N</div>
                    <strong className="font-extrabold">{displayCell(selectedRow.arusN)}</strong>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-1 text-xs">
                <div className="text-[10px] font-bold text-slate-500 uppercase">
                  Tegangan Pengukuran
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono">
                  <div>
                    {headers.teganganW}: <strong>{displayCell(selectedRow.teganganW)}</strong>
                  </div>
                  <div>
                    {headers.teganganX}: <strong>{displayCell(selectedRow.teganganX)}</strong>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">
                    Beban %
                  </div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white mt-1">
                    {displayCell(selectedBeban.bebanPersen)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">
                    Beban KVA
                  </div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white mt-1">
                    {displayCell(selectedBeban.bebanKva)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">
                    Status Beban
                  </div>
                  <div className="mt-1">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${getStatusBebanBadgeClass(
                        selectedBeban.statusBeban
                      )}`}
                    >
                      {displayCell(selectedBeban.statusBeban)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between text-xs">
                <span className="text-emerald-800 dark:text-emerald-200 font-semibold">
                  Petugas Penginput
                </span>
                <strong className="text-emerald-950 dark:text-white">
                  {displayCell(selectedRow.petugasPenginput)}
                </strong>
              </div>

              <div className="text-right">
                <button
                  type="button"
                  onClick={() => setSelectedRow(null)}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
