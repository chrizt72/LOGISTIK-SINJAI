import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  CheckCircle2,
  Search,
  Plus,
  Trash2,
  FileText,
  Share2,
  MapPin,
  AlertCircle,
  Loader2,
  Users,
  Check,
  X,
  Navigation,
  Zap,
  PlusCircle,
  History,
  Camera,
} from 'lucide-react';
import { TrafoManagementSection } from './TrafoManagementSection';
import { HvbEvidenSection } from './HvbEvidenSection';
import {
  HVB_PELAKSANA_UNITS,
  YantekDatabaseSegment,
  YantekWorkItemInput,
  HvbRealisasiReport,
  HvbEvidenRecord,
} from '../types/warehouse';
import {
  SpreadsheetMetadata,
  extractSpreadsheetId,
  getAccessToken,
  googleSignIn,
  hasValidCachedAccessToken,
  isLogistikSpreadsheetTitle,
  syncHvbReportsToAllTeknikSheets,
} from '../services/googleWorkspace';
import { DEFAULT_TEKNIK_SINJAI_DATA } from '../data/teknikSinjaiDatabase';
import {
  downloadHvbReportPdf,
  shareHvbReportViaWhatsApp,
} from '../utils/yantekPdfExport';
import {
  formatPemeliharaanKms,
  getRealisasiPemeliharaanDetails,
} from '../utils/pemeliharaanCalculation';
import {
  SegmentRouteMeasureCard,
  SegmentRouteMeasurementResult,
} from './SegmentRouteMeasureCard';
import { formatKmsDistance } from '../utils/routeDistance';

interface RealisasiHvbViewProps {
  segments: YantekDatabaseSegment[];
  pekerjaanCatalog: string[];
  reports: HvbRealisasiReport[];
  evidenRecords?: HvbEvidenRecord[];
  accessToken: string | null;
  needsAuth: boolean;
  onUpdateDatabaseFromSheet: (
    newSegments: YantekDatabaseSegment[],
    newPekerjaan: string[]
  ) => void;
  onReportCreated: (newReport: HvbRealisasiReport, allReports: HvbRealisasiReport[]) => void;
  onEvidenCreated?: (newEviden: HvbEvidenRecord, allEviden: HvbEvidenRecord[]) => void;
  onDeleteEviden?: (evidenId: string) => Promise<void>;
  onDeleteReport?: (reportId: string) => Promise<void>;
  onTriggerSound?: (kind: 'scan' | 'error' | 'commit') => void;
}

const TEKNIK_SHEET_STORAGE_KEY = 'simlog_sinjai_teknik_sheet_v1';

export const RealisasiHvbView: React.FC<RealisasiHvbViewProps> = ({
  segments,
  pekerjaanCatalog,
  reports,
  evidenRecords = [],
  accessToken,
  needsAuth,
  onReportCreated,
  onEvidenCreated,
  onDeleteEviden,
  onTriggerSound,
}) => {
  // Sub-menu state: 1. Input Realisasi HVB | 2. Manajemen Trafo | 3. Sisip Trafo | 4. Eviden Pekerjaan | 5. Riwayat Trafo
  const [activeSubMenu, setActiveSubMenu] = useState<
    'input' | 'mutasi' | 'sisip' | 'eviden' | 'riwayat'
  >('input');

  // 1. Pilih Pelaksana state
  const [selectedUnit, setSelectedUnit] = useState<string>(HVB_PELAKSANA_UNITS[0]);
  const [tanggalLaporan, setTanggalLaporan] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );

  // 2. Pilih Segment state + Popup Konfirmasi
  const [segmentQuery, setSegmentQuery] = useState<string>('');
  const [isSegmentDropdownOpen, setIsSegmentDropdownOpen] = useState<boolean>(false);
  const [pendingSegmentForConfirm, setPendingSegmentForConfirm] =
    useState<YantekDatabaseSegment | null>(null);
  const [confirmedSegment, setConfirmedSegment] = useState<YantekDatabaseSegment | null>(
    null
  );

  // 3. Input Pekerjaan + Volume state
  const [pekerjaanQuery, setPekerjaanQuery] = useState<string>('');
  const [isPekerjaanDropdownOpen, setIsPekerjaanDropdownOpen] = useState<boolean>(false);
  const [volumeInput, setVolumeInput] = useState<string>('');
  const [pekerjaanList, setPekerjaanList] = useState<YantekWorkItemInput[]>([]);

  // Koordinat Awal & Akhir
  const [koordinatAwal, setKoordinatAwal] = useState<string>('');
  const [koordinatAkhir, setKoordinatAkhir] = useState<string>('');
  const [isLocatingGps, setIsLocatingGps] = useState<'awal' | 'akhir' | null>(null);
  const [routeMeasurement, setRouteMeasurement] =
    useState<SegmentRouteMeasurementResult | null>(null);

  // Submission & Feedback state
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [completedReportModal, setCompletedReportModal] =
    useState<HvbRealisasiReport | null>(null);
  const [evidenPrefill, setEvidenPrefill] = useState<{
    tanggal: string;
    pekerjaanList: string[];
  } | null>(null);
  const [sheetSyncWarning, setSheetSyncWarning] = useState<string | null>(null);
  const [isRetryingSheetSync, setIsRetryingSheetSync] = useState<boolean>(false);

  const [connectedTeknikSheet, setConnectedTeknikSheet] =
    useState<SpreadsheetMetadata | null>(() => {
      try {
        const raw = localStorage.getItem(TEKNIK_SHEET_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as SpreadsheetMetadata;
        if (parsed?.title && isLogistikSpreadsheetTitle(parsed.title)) {
          return null;
        }
        return parsed;
      } catch {
        return null;
      }
    });
  const [teknikSheetUrlInput, setTeknikSheetUrlInput] = useState<string>(
    connectedTeknikSheet?.spreadsheetUrl || ''
  );

  const pekerjaanInputRef = useRef<HTMLInputElement>(null);
  const volumeInputRef = useRef<HTMLInputElement>(null);
  const lastAutoSyncedHvbKeyRef = useRef<string>('');

  useEffect(() => {
    try {
      if (connectedTeknikSheet) {
        localStorage.setItem(
          TEKNIK_SHEET_STORAGE_KEY,
          JSON.stringify(connectedTeknikSheet)
        );
      } else {
        localStorage.removeItem(TEKNIK_SHEET_STORAGE_KEY);
      }
    } catch {
      // Ignore storage error
    }
  }, [connectedTeknikSheet]);

  // Background auto-sync HVB reports & Eviden to TEKNIK SINJAI when logged in and data exists
  useEffect(() => {
    let cancelled = false;

    const autoDiscoverAndSyncTeknikSinjai = async () => {
      if ((reports.length === 0 && evidenRecords.length === 0) || isSubmitting) return;
      const activeToken = (await getAccessToken()) || accessToken;
      if (!activeToken) return;

      const syncKey = `${reports.length}:${evidenRecords.length}`;
      if (lastAutoSyncedHvbKeyRef.current === syncKey) {
        return;
      }

      try {
        const preferredId =
          connectedTeknikSheet && !isLogistikSpreadsheetTitle(connectedTeknikSheet.title)
            ? connectedTeknikSheet.spreadsheetId
            : extractSpreadsheetId(teknikSheetUrlInput);

        const { primaryMeta } = await syncHvbReportsToAllTeknikSheets(
          activeToken,
          reports,
          preferredId || undefined,
          evidenRecords
        );

        if (cancelled) return;
        lastAutoSyncedHvbKeyRef.current = syncKey;
        setConnectedTeknikSheet(primaryMeta);
        setTeknikSheetUrlInput(primaryMeta.spreadsheetUrl);
        setSheetSyncWarning(null);
      } catch (err) {
        lastAutoSyncedHvbKeyRef.current = '';
        console.warn('Auto-discover TEKNIK SINJAI for HVB skipped:', err);
      }
    };

    autoDiscoverAndSyncTeknikSinjai();
    return () => {
      cancelled = true;
    };
  }, [accessToken, needsAuth, reports.length, evidenRecords.length, isSubmitting]);

  const selectableSegments = useMemo(() => {
    const validFromProps = segments.filter(
      (s) =>
        s.rowNumber >= 2 &&
        s.rowNumber <= 203 &&
        Boolean(s.segment.trim()) &&
        !/^(UNIT\s+\d+|UNIT\s+KP|HVB\s+)/i.test(s.segment.trim())
    );
    if (validFromProps.length > 0) {
      return validFromProps;
    }
    return DEFAULT_TEKNIK_SINJAI_DATA.segments.filter(
      (s) => s.rowNumber >= 2 && s.rowNumber <= 203 && Boolean(s.segment.trim())
    );
  }, [segments]);

  const filteredSegments = useMemo(() => {
    const q = segmentQuery.trim().toUpperCase();
    if (!q) return selectableSegments;
    const matches = selectableSegments.filter((s) =>
      s.segment.toUpperCase().includes(q)
    );
    return matches.sort((a, b) => {
      const aStarts = a.segment.toUpperCase().startsWith(q) ? 0 : 1;
      const bStarts = b.segment.toUpperCase().startsWith(q) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return a.rowNumber - b.rowNumber;
    });
  }, [selectableSegments, segmentQuery]);

  const filteredPekerjaan = useMemo(() => {
    const q = pekerjaanQuery.trim().toUpperCase();
    if (!q) return pekerjaanCatalog;
    return pekerjaanCatalog.filter((p) => p.toUpperCase().includes(q));
  }, [pekerjaanCatalog, pekerjaanQuery]);

  const handleSelectSegmentCandidate = (seg: YantekDatabaseSegment) => {
    setSegmentQuery(seg.segment);
    setIsSegmentDropdownOpen(false);
    setFormError(null);
    setPendingSegmentForConfirm(seg);
  };

  const handleManualSegmentTrigger = () => {
    const q = segmentQuery.trim().toUpperCase();
    if (!q) {
      setFormError('Silakan ketik atau pilih nama Segment terlebih dahulu.');
      setIsSegmentDropdownOpen(true);
      return;
    }
    const exactMatch =
      selectableSegments.find((s) => s.segment.toUpperCase() === q) ||
      filteredSegments[0];
    if (!exactMatch) {
      setFormError(
        `Segment "${segmentQuery.trim()}" tidak ditemukan. Silakan pilih Segment dari daftar yang tersedia.`
      );
      setIsSegmentDropdownOpen(true);
      return;
    }
    setIsSegmentDropdownOpen(false);
    setFormError(null);
    setPendingSegmentForConfirm(exactMatch);
  };

  const handleConfirmSegmentAndUnit = () => {
    if (!pendingSegmentForConfirm) return;
    setConfirmedSegment(pendingSegmentForConfirm);
    setSegmentQuery(pendingSegmentForConfirm.segment);
    setPendingSegmentForConfirm(null);
    setFormError(null);
    if (onTriggerSound) onTriggerSound('scan');

    setTimeout(() => {
      pekerjaanInputRef.current?.focus();
    }, 120);
  };

  const handleAddPekerjaanItem = () => {
    const cleanPekerjaan = pekerjaanQuery.trim();
    const numericVol = Number(volumeInput);

    if (!cleanPekerjaan) {
      setFormError('Silakan pilih atau ketik Detail Pekerjaan terlebih dahulu.');
      pekerjaanInputRef.current?.focus();
      return;
    }
    if (!Number.isFinite(numericVol) || numericVol <= 0) {
      setFormError('Volume harus diisi dengan angka lebih dari 0.');
      volumeInputRef.current?.focus();
      return;
    }

    setPekerjaanList((prev) => {
      const existingIdx = prev.findIndex(
        (item) => item.detailPekerjaan.trim().toUpperCase() === cleanPekerjaan.toUpperCase()
      );
      if (existingIdx >= 0) {
        const updated = [...prev];
        updated[existingIdx] = {
          ...updated[existingIdx],
          volume: numericVol,
        };
        return updated;
      }
      return [
        ...prev,
        {
          id: `HVB-PKJ-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          detailPekerjaan: cleanPekerjaan,
          volume: numericVol,
        },
      ];
    });
    setPekerjaanQuery('');
    setVolumeInput('');
    setIsPekerjaanDropdownOpen(false);
    setFormError(null);
    if (onTriggerSound) onTriggerSound('scan');

    setTimeout(() => {
      pekerjaanInputRef.current?.focus();
    }, 80);
  };

  const handleRemovePekerjaanItem = (id: string) => {
    setPekerjaanList((prev) => prev.filter((item) => item.id !== id));
  };

  const handleGetGpsCoordinate = (target: 'awal' | 'akhir') => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setFormError('Browser tidak mendukung fitur GPS otomatis. Silakan ketik koordinat.');
      return;
    }
    setIsLocatingGps(target);
    setFormError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coordStr = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(
          6
        )}`;
        if (target === 'awal') {
          setKoordinatAwal(coordStr);
        } else {
          setKoordinatAkhir(coordStr);
        }
        setIsLocatingGps(null);
      },
      () => {
        setIsLocatingGps(null);
        setFormError(
          'Gagal mengambil titik GPS otomatis. Pastikan izin lokasi aktif atau ketik secara manual.'
        );
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const syncSingleReportToHvbSheet = async (
    reportToSync: HvbRealisasiReport,
    allHvbList: HvbRealisasiReport[] = reports,
    overrideToken?: string | null
  ): Promise<boolean> => {
    const combinedHvb = [
      reportToSync,
      ...allHvbList.filter((r) => r.id !== reportToSync.id),
    ];

    const activeToken = overrideToken || (await getAccessToken()) || accessToken;
    if (!activeToken) {
      lastAutoSyncedHvbKeyRef.current = '';
      setSheetSyncWarning(
        'Sesi Google berakhir. Klik tombol "Sinkronkan ke Spreadsheet" di bawah untuk mengirim laporan ke Sheet HVB (gid=1954293988).'
      );
      return false;
    }

    const preferredId =
      connectedTeknikSheet && !isLogistikSpreadsheetTitle(connectedTeknikSheet.title)
        ? connectedTeknikSheet.spreadsheetId
        : extractSpreadsheetId(teknikSheetUrlInput);

    try {
      const { primaryMeta } = await syncHvbReportsToAllTeknikSheets(
        activeToken,
        combinedHvb,
        preferredId || undefined,
        evidenRecords
      );

      lastAutoSyncedHvbKeyRef.current = `${combinedHvb.length}:${evidenRecords.length}`;
      setConnectedTeknikSheet(primaryMeta);
      setTeknikSheetUrlInput(primaryMeta.spreadsheetUrl);
      setSheetSyncWarning(null);
      return true;
    } catch (sheetErr) {
      lastAutoSyncedHvbKeyRef.current = '';
      console.warn('Sync HVB warning:', sheetErr);
      setSheetSyncWarning(
        'Laporan tersimpan di aplikasi, namun sesi Google perlu disegarkan. Klik tombol "Sinkronkan ke Spreadsheet" di bawah untuk mengirim ke Sheet HVB (gid=1954293988).'
      );
      return false;
    }
  };

  const handleRetrySyncFromModal = async () => {
    if (!completedReportModal || isRetryingSheetSync) return;
    setIsRetryingSheetSync(true);
    try {
      let tokenToUse: string | null = null;
      if (!hasValidCachedAccessToken()) {
        const authRes = await googleSignIn();
        tokenToUse = authRes?.accessToken || null;
      } else {
        tokenToUse = (await getAccessToken()) || accessToken;
      }
      if (tokenToUse) {
        await syncSingleReportToHvbSheet(completedReportModal, reports, tokenToUse);
      }
    } catch (err) {
      console.warn('Retry sync HVB failed:', err);
    } finally {
      setIsRetryingSheetSync(false);
    }
  };

  const handleSubmitLaporanSelesai = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormError(null);
    setSheetSyncWarning(null);

    if (!selectedUnit) {
      setFormError('Silakan pilih Tim Pelaksana terlebih dahulu.');
      return;
    }

    if (!confirmedSegment) {
      if (segmentQuery.trim()) {
        handleManualSegmentTrigger();
      } else {
        setFormError('Silakan pilih dan konfirmasi Segment terlebih dahulu.');
      }
      return;
    }

    const rawPekerjaanList: YantekWorkItemInput[] = [...pekerjaanList];
    const pendingPekerjaan = pekerjaanQuery.trim();
    if (
      pendingPekerjaan &&
      !rawPekerjaanList.some(
        (item) => item.detailPekerjaan.trim().toUpperCase() === pendingPekerjaan.toUpperCase()
      )
    ) {
      const vol = Number(volumeInput);
      if (Number.isFinite(vol) && vol > 0) {
        rawPekerjaanList.push({
          id: `HVB-PKJ-${Date.now()}`,
          detailPekerjaan: pendingPekerjaan,
          volume: vol,
        });
      }
    }

    const seenPekerjaanNames = new Set<string>();
    const finalPekerjaanList = rawPekerjaanList.filter((item) => {
      const key = item.detailPekerjaan.trim().toUpperCase();
      if (!key || seenPekerjaanNames.has(key)) return false;
      seenPekerjaanNames.add(key);
      return true;
    });

    if (finalPekerjaanList.length === 0) {
      setFormError('Silakan input minimal 1 Detail Pekerjaan beserta Volume.');
      pekerjaanInputRef.current?.focus();
      return;
    }

    if (!koordinatAwal.trim() || !koordinatAkhir.trim()) {
      setFormError('Titik Koordinat Awal dan Titik Koordinat Akhir wajib diisi.');
      return;
    }

    // Obtain a fresh Google token synchronously inside the click gesture if expired
    let freshClickToken: string | null = null;
    if (!hasValidCachedAccessToken()) {
      try {
        const authRes = await googleSignIn();
        if (authRes?.accessToken) {
          freshClickToken = authRes.accessToken;
        }
      } catch {
        // Handled gracefully in syncSingleReportToHvbSheet
      }
    }

    setIsSubmitting(true);
    try {
      const pemeliharaanSummary = getRealisasiPemeliharaanDetails(finalPekerjaanList);
      const nowIso = new Date().toISOString().slice(0, 19).replace('T', ' ');
      let savedReport: HvbRealisasiReport = {
        id: `HVB-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        reportRowNumber: reports.length + 2,
        timestampLaporan: nowIso,
        tanggalLaporan,
        unitPelaksana: selectedUnit,
        penyulang: confirmedSegment.penyulang,
        keypoint: confirmedSegment.keypoint,
        segment: confirmedSegment.segment,
        panjangKms: confirmedSegment.panjangKms,
        pekerjaanList: finalPekerjaanList,
        koordinatAwal: koordinatAwal.trim(),
        koordinatAkhir: koordinatAkhir.trim(),
        realisasiPemeliharaanKms: pemeliharaanSummary.realisasiPemeliharaanKms,
        panjangRealisasiRuteKms: routeMeasurement?.realisasiRuteKms,
        statusSegment: routeMeasurement?.statusSegment,
      };
      let updatedReports: HvbRealisasiReport[] = [savedReport, ...reports];

      try {
        const res = await fetch('/api/hvb/reports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tanggalLaporan,
            unitPelaksana: selectedUnit,
            penyulang: confirmedSegment.penyulang,
            keypoint: confirmedSegment.keypoint,
            segment: confirmedSegment.segment,
            panjangKms: confirmedSegment.panjangKms,
            pekerjaanList: finalPekerjaanList,
            koordinatAwal: koordinatAwal.trim(),
            koordinatAkhir: koordinatAkhir.trim(),
            realisasiPemeliharaanKms: pemeliharaanSummary.realisasiPemeliharaanKms,
            panjangRealisasiRuteKms: routeMeasurement?.realisasiRuteKms,
            statusSegment: routeMeasurement?.statusSegment,
          }),
        });

        const rawText = await res.text();
        const trimmed = rawText.trim();
        if (trimmed && !trimmed.startsWith('<')) {
          const data = JSON.parse(trimmed);
          if (!res.ok || data?.success === false) {
            throw new Error(data?.message || 'Gagal menyimpan laporan.');
          }
          if (data?.report) {
            savedReport = data.report;
          }
          if (Array.isArray(data?.reports)) {
            updatedReports = data.reports;
          }
        }
      } catch (apiErr: any) {
        if (
          apiErr instanceof Error &&
          !apiErr.message.includes('Unexpected token') &&
          !apiErr.message.includes('is not valid JSON') &&
          !apiErr.message.includes('Failed to fetch')
        ) {
          throw apiErr;
        }
      }

      onReportCreated(savedReport, updatedReports);
      await syncSingleReportToHvbSheet(savedReport, updatedReports, freshClickToken);

      if (onTriggerSound) onTriggerSound('commit');

      setPekerjaanList([]);
      setPekerjaanQuery('');
      setVolumeInput('');
      setKoordinatAwal('');
      setKoordinatAkhir('');
      setRouteMeasurement(null);
      setCompletedReportModal(savedReport);
    } catch (err: any) {
      if (onTriggerSound) onTriggerSound('error');
      setFormError(err?.message || 'Gagal mengirim laporan.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-Menu Realisasi HVB: 1. Input HVB, 2. Manajemen Trafo, 3. Sisip Trafo, 4. Eviden Pekerjaan, 5. Riwayat Trafo */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-1.5 sm:p-2 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 shadow-xs">
        <button
          type="button"
          onClick={() => setActiveSubMenu('input')}
          className={`min-h-[42px] px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
            activeSubMenu === 'input'
              ? 'bg-[#083d54] text-[#facc15] shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <FileText className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Input Realisasi HVB</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubMenu('mutasi')}
          className={`min-h-[42px] px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
            activeSubMenu === 'mutasi'
              ? 'bg-[#0b4f6c] text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Zap className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
          <span className="truncate">Manajemen Trafo</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubMenu('sisip')}
          className={`min-h-[42px] px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
            activeSubMenu === 'sisip'
              ? 'bg-purple-600 text-white shadow-sm'
              : 'text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-950/40'
          }`}
        >
          <PlusCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Sisip Trafo</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubMenu('eviden')}
          className={`min-h-[42px] px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
            activeSubMenu === 'eviden'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
          }`}
        >
          <Camera className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Eviden Pekerjaan</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubMenu('riwayat')}
          className={`col-span-2 sm:col-auto min-h-[42px] px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
            activeSubMenu === 'riwayat'
              ? 'bg-[#126b82] text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <History className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Riwayat Trafo</span>
        </button>
      </div>

      {activeSubMenu === 'eviden' ? (
        <HvbEvidenSection
          pekerjaanCatalog={pekerjaanCatalog}
          reports={reports}
          evidenRecords={evidenRecords}
          accessToken={accessToken}
          connectedTeknikSheet={connectedTeknikSheet}
          teknikSheetUrlInput={teknikSheetUrlInput}
          prefilledTanggal={evidenPrefill?.tanggal}
          prefilledPekerjaanList={evidenPrefill?.pekerjaanList}
          onConsumePrefill={() => setEvidenPrefill(null)}
          onTeknikSheetSynced={(meta) => {
            setConnectedTeknikSheet(meta);
            setTeknikSheetUrlInput(meta.spreadsheetUrl);
            setSheetSyncWarning(null);
          }}
          onEvidenCreated={(newEviden, allEviden) => {
            if (onEvidenCreated) {
              onEvidenCreated(newEviden, allEviden);
            }
          }}
          onDeleteEviden={onDeleteEviden}
          onTriggerSound={onTriggerSound}
        />
      ) : activeSubMenu !== 'input' ? (
        <TrafoManagementSection
          mode={activeSubMenu}
          onChangeMode={(nextMode) => setActiveSubMenu(nextMode)}
          sourceMenu="HVB"
          segments={segments}
          unitOptions={HVB_PELAKSANA_UNITS}
          defaultUnit={selectedUnit}
          accessToken={accessToken}
          onTriggerSound={onTriggerSound}
        />
      ) : (
        <>
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        {formError && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 flex items-start gap-2.5 text-xs text-rose-900 dark:text-rose-200">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="font-medium">{formError}</span>
          </div>
        )}

        <form onSubmit={handleSubmitLaporanSelesai} className="space-y-5">
          {/* LANGKAH 1: DATA PELAKSANA */}
          <div className="p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-[#0b4f6c] text-[#facc15] font-mono text-xs font-bold flex items-center justify-center">
                1
              </span>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Data Pelaksana
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tim Pelaksana <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Users className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    value={selectedUnit}
                    onChange={(e) => {
                      setSelectedUnit(e.target.value);
                      setFormError(null);
                    }}
                    className="w-full min-h-[46px] pl-10 pr-4 py-2.5 text-xs sm:text-sm font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {HVB_PELAKSANA_UNITS.map((unitName) => (
                      <option key={unitName} value={unitName}>
                        {unitName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tanggal <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  value={tanggalLaporan}
                  onChange={(e) => setTanggalLaporan(e.target.value)}
                  className="w-full min-h-[46px] px-3.5 py-2.5 text-xs sm:text-sm font-mono font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>
          </div>

          {/* LANGKAH 2: PILIH SEGMENT */}
          <div className="p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white font-mono text-xs font-bold flex items-center justify-center">
                2
              </span>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Pilih Segment Pekerjaan
              </h3>
            </div>

            <div className="relative">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Nama Segment <span className="text-rose-500">*</span>
              </label>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={segmentQuery}
                    onFocus={() => setIsSegmentDropdownOpen(true)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSegmentQuery(val);
                      if (
                        confirmedSegment &&
                        val.trim().toUpperCase() !== confirmedSegment.segment.toUpperCase()
                      ) {
                        setConfirmedSegment(null);
                      }
                      setIsSegmentDropdownOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleManualSegmentTrigger();
                      }
                    }}
                    placeholder="Ketik atau pilih nama segment..."
                    className="w-full min-h-[46px] pl-10 pr-9 py-2.5 text-xs sm:text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  {segmentQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSegmentQuery('');
                        setConfirmedSegment(null);
                        setIsSegmentDropdownOpen(true);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      title="Bersihkan"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleManualSegmentTrigger}
                  className="min-h-[46px] px-4 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl flex items-center justify-center gap-1.5 shrink-0 transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Pilih Segment</span>
                </button>
              </div>

              {isSegmentDropdownOpen && (
                <div className="mt-1.5 max-h-60 overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl divide-y divide-slate-100 dark:divide-slate-800 z-30">
                  <div className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800/80 flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    <span>Daftar Segment</span>
                    <button
                      type="button"
                      onClick={() => setIsSegmentDropdownOpen(false)}
                      className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
                    >
                      Tutup
                    </button>
                  </div>
                  {filteredSegments.length > 0 ? (
                    filteredSegments.map((seg) => (
                      <button
                        key={`${seg.rowNumber}-${seg.segment}-${seg.keypoint}`}
                        type="button"
                        onClick={() => handleSelectSegmentCandidate(seg)}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                      >
                        <div className="font-mono font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                          {seg.segment}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          <span>Penyulang: {seg.penyulang}</span>
                          <span aria-hidden="true">·</span>
                          <span>Keypoint: {seg.keypoint}</span>
                        </div>
                      </button>
                    ))
                  ) : (
                    <div className="px-3.5 py-3 text-xs text-slate-500 dark:text-slate-400">
                      Segment tidak ditemukan.
                    </div>
                  )}
                </div>
              )}
            </div>

            {confirmedSegment && (
              <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono flex-1">
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                      TIM PELAKSANA
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {selectedUnit}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                      SEGMENT
                    </span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                      {confirmedSegment.segment}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                      KEYPOINT
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {confirmedSegment.keypoint}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                      PENYULANG
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {confirmedSegment.penyulang}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setPendingSegmentForConfirm(confirmedSegment)}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-xl shrink-0"
                >
                  Ubah
                </button>
              </div>
            )}
          </div>

          {/* LANGKAH 3: DETAIL PEKERJAAN & KOORDINAT */}
          <div
            className={`p-4 rounded-2xl border space-y-4 transition-opacity ${
              confirmedSegment
                ? 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800'
                : 'bg-slate-50/40 dark:bg-slate-800/20 border-slate-200/70 dark:border-slate-800/60'
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white font-mono text-xs font-bold flex items-center justify-center">
                3
              </span>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Detail Pekerjaan &amp; Koordinat
              </h3>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
              <div className="lg:col-span-7 relative">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Detail Pekerjaan <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={pekerjaanInputRef}
                    type="text"
                    value={pekerjaanQuery}
                    onFocus={() => setIsPekerjaanDropdownOpen(true)}
                    onChange={(e) => {
                      setPekerjaanQuery(e.target.value);
                      setIsPekerjaanDropdownOpen(true);
                    }}
                    placeholder="Ketik atau pilih detail pekerjaan..."
                    className="w-full min-h-[46px] pl-10 pr-9 py-2.5 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  {pekerjaanQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setPekerjaanQuery('');
                        setIsPekerjaanDropdownOpen(true);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {isPekerjaanDropdownOpen && filteredPekerjaan.length > 0 && (
                  <div className="mt-1.5 max-h-56 overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl divide-y divide-slate-100 dark:divide-slate-800 z-20">
                    <div className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800/80 flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      <span>Daftar Pekerjaan</span>
                      <button
                        type="button"
                        onClick={() => setIsPekerjaanDropdownOpen(false)}
                        className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
                      >
                        Tutup
                      </button>
                    </div>
                    {filteredPekerjaan.map((pek, idx) => (
                      <button
                        key={`${idx}-${pek}`}
                        type="button"
                        onClick={() => {
                          setPekerjaanQuery(pek);
                          setIsPekerjaanDropdownOpen(false);
                          setTimeout(() => volumeInputRef.current?.focus(), 60);
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-xs sm:text-sm text-slate-800 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors"
                      >
                        {pek}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Volume <span className="text-rose-500">*</span>
                </label>
                <input
                  ref={volumeInputRef}
                  type="number"
                  min="0.01"
                  step="any"
                  value={volumeInput}
                  onChange={(e) => setVolumeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddPekerjaanItem();
                    }
                  }}
                  placeholder="Isi jumlah"
                  className="w-full min-h-[46px] px-3.5 py-2.5 text-xs sm:text-sm font-mono font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 tabular-nums"
                />
              </div>

              <div className="lg:col-span-3 lg:pt-5">
                <button
                  type="button"
                  onClick={handleAddPekerjaanItem}
                  className="w-full min-h-[46px] px-4 py-2.5 text-xs sm:text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl flex items-center justify-center gap-1.5 transition-colors shadow-xs"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Tambah Pekerjaan</span>
                </button>
              </div>
            </div>

            {pekerjaanList.length > 0 && (
              <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                  <span>Daftar Pekerjaan ({pekerjaanList.length})</span>
                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    Total Volume:{' '}
                    {pekerjaanList.reduce((acc, item) => acc + (Number(item.volume) || 0), 0)}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pekerjaanList.map((item, index) => (
                    <div
                      key={item.id}
                      className="py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono font-bold text-slate-500 tabular-nums">
                          {index + 1}.
                        </span>
                        <span className="font-medium text-slate-900 dark:text-white">
                          {item.detailPekerjaan}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          Vol: {item.volume}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemovePekerjaanItem(item.id)}
                          className="p-1 text-rose-500 hover:text-rose-700 rounded-lg"
                          title="Hapus"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Titik Koordinat Awal <span className="text-rose-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleGetGpsCoordinate('awal')}
                    disabled={isLocatingGps === 'awal'}
                    className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
                  >
                    {isLocatingGps === 'awal' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <>
                        <Navigation className="w-3 h-3" />
                        <span>Ambil GPS</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    required
                    value={koordinatAwal}
                    onChange={(e) => setKoordinatAwal(e.target.value)}
                    placeholder="-5.124512, 120.253610"
                    className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 text-xs sm:text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Titik Koordinat Akhir <span className="text-rose-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleGetGpsCoordinate('akhir')}
                    disabled={isLocatingGps === 'akhir'}
                    className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
                  >
                    {isLocatingGps === 'akhir' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <>
                        <Navigation className="w-3 h-3" />
                        <span>Ambil GPS</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    required
                    value={koordinatAkhir}
                    onChange={(e) => setKoordinatAkhir(e.target.value)}
                    placeholder="-5.128940, 120.258120"
                    className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 text-xs sm:text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>
            </div>

            <SegmentRouteMeasureCard
              koordinatAwal={koordinatAwal}
              koordinatAkhir={koordinatAkhir}
              panjangSegmentKms={confirmedSegment?.panjangKms || ''}
              segmentName={confirmedSegment?.segment}
              accentColor="emerald"
              onMeasured={setRouteMeasurement}
            />

            <div className="pt-2 flex items-center justify-end border-t border-slate-200 dark:border-slate-800">
              <button
                type="submit"
                disabled={isSubmitting}
                aria-label="Kirim Laporan"
                className="w-full sm:w-auto sm:min-w-[180px] min-h-[50px] px-6 py-3 text-xs sm:text-sm font-bold text-white bg-[#0b4f6c] hover:bg-[#083d54] disabled:opacity-60 rounded-xl flex items-center justify-center gap-2 shadow-sm transition-colors"
              >
                {isSubmitting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Kirim Laporan</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* LOADING OVERLAY MODAL (SIMBOL LOADING SAAT PENGIRIMAN DATA) */}
      {isSubmitting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#083d54]/60 backdrop-blur-xs p-4">
          <div className="w-24 h-24 rounded-3xl bg-white dark:bg-slate-900 border border-cyan-200 dark:border-cyan-800 shadow-2xl flex items-center justify-center">
            <Loader2 className="w-11 h-11 text-[#0b4f6c] dark:text-[#facc15] animate-spin" />
          </div>
        </div>
      )}

      {/* POP UP 1: KONFIRMASI SEGMENT */}
      {pendingSegmentForConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4"
          onClick={() => setPendingSegmentForConfirm(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white font-display">
                  Konfirmasi Segment
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingSegmentForConfirm(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs font-mono">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400">Tim Pelaksana:</span>
                <span className="font-bold text-slate-900 dark:text-white">{selectedUnit}</span>
              </div>
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400">Segment:</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  {pendingSegmentForConfirm.segment}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400">Keypoint:</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {pendingSegmentForConfirm.keypoint}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Penyulang:</span>
                <span className="font-bold text-sky-700 dark:text-sky-400">
                  {pendingSegmentForConfirm.penyulang}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingSegmentForConfirm(null)}
                className="min-h-[44px] px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-xl transition-colors"
              >
                Pilih Ulang
              </button>
              <button
                type="button"
                onClick={handleConfirmSegmentAndUnit}
                className="min-h-[44px] px-4 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl flex items-center justify-center gap-1.5 transition-colors shadow-xs"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>Konfirmasi</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POP UP 2: DATA BERHASIL DIKIRIM */}
      {completedReportModal &&
        (() => {
          const pemeliharaanDetails = getRealisasiPemeliharaanDetails(
            completedReportModal.pekerjaanList
          );
          const totalPemeliharaanKms =
            completedReportModal.realisasiPemeliharaanKms ??
            pemeliharaanDetails.realisasiPemeliharaanKms;

          return (
            <div
              className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-xs p-3 sm:p-4 pb-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] sm:pb-4"
              onClick={() => setCompletedReportModal(null)}
            >
              <div
                className="w-full max-w-lg max-h-[calc(100vh-7rem)] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 sm:p-5 space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600">
                      <CheckCircle2 className="w-5 h-5 shrink-0" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white font-display">
                      Data Berhasil Dikirim
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCompletedReportModal(null)}
                    className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                  <div className="font-mono font-bold text-slate-900 dark:text-white">
                    {completedReportModal.unitPelaksana} · {completedReportModal.segment}
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    Penyulang: {completedReportModal.penyulang} · Keypoint:{' '}
                    {completedReportModal.keypoint}
                  </div>
                  <div className="pt-1 border-t border-slate-200 dark:border-slate-700 space-y-1">
                    {completedReportModal.pekerjaanList.map((item, i) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 font-mono">
                        <span className="min-w-0 break-words">
                          {i + 1}. {item.detailPekerjaan}
                        </span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                          Vol: {item.volume}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Kolom Realisasi Pemeliharaan (KMS) */}
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-800 dark:text-slate-100">
                        Realisasi Pemeliharaan
                      </span>
                      <span className="font-mono text-sm font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {formatPemeliharaanKms(totalPemeliharaanKms)} KMS
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-emerald-800/80 dark:text-emerald-300/80 tabular-nums">
                      (Perampalan Pohon: {formatPemeliharaanKms(pemeliharaanDetails.volumePerampalan)} + Penebangan Pohon: {formatPemeliharaanKms(pemeliharaanDetails.volumePenebangan)}) × 0,1 = {formatPemeliharaanKms(totalPemeliharaanKms)} KMS
                    </div>
                  </div>

                  {(completedReportModal.panjangRealisasiRuteKms !== undefined ||
                    completedReportModal.statusSegment) && (
                    <div
                      className={`p-2.5 rounded-xl border space-y-1.5 ${
                        completedReportModal.statusSegment === 'SEGMENT BELUM SELESAI'
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800'
                          : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-800 dark:text-slate-100">
                          Panjang Rute Peta (Jalan)
                        </span>
                        <span className="font-mono text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                          {completedReportModal.panjangRealisasiRuteKms !== undefined
                            ? `${formatKmsDistance(completedReportModal.panjangRealisasiRuteKms)} KMS`
                            : '-'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                        <span className="text-slate-600 dark:text-slate-300">
                          Target Segment: {completedReportModal.panjangKms ? `${completedReportModal.panjangKms} KMS` : '-'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wide ${
                            completedReportModal.statusSegment === 'SEGMENT BELUM SELESAI'
                              ? 'bg-amber-200 dark:bg-amber-900/70 text-amber-950 dark:text-amber-100'
                              : 'bg-emerald-200 dark:bg-emerald-900/70 text-emerald-950 dark:text-emerald-100'
                          }`}
                        >
                          {completedReportModal.statusSegment === 'SEGMENT BELUM SELESAI'
                            ? 'Segment Belum Selesai'
                            : 'Segment Selesai'}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="pt-1 border-t border-slate-200 dark:border-slate-700 font-mono text-[11px] text-slate-500">
                    Koordinat: {completedReportModal.koordinatAwal} s/d{' '}
                    {completedReportModal.koordinatAkhir}
                  </div>
                </div>

                {/* ARAHAN & SHORTCUT MENUJU MENU EVIDEN PEKERJAAN */}
                <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 space-y-2.5 text-xs">
                  <div className="flex items-start gap-2.5 text-sky-950 dark:text-sky-100">
                    <Camera className="w-4 h-4 text-[#0b4f6c] dark:text-[#facc15] shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-bold">
                        Langkah Selanjutnya: Upload Eviden Pekerjaan
                      </div>
                      <p className="text-[11px] text-sky-800 dark:text-sky-200/90 leading-relaxed">
                        Silakan lanjutkan mengisi menu <strong>Eviden Pekerjaan</strong> untuk mengupload foto dokumentasi sesuai detail pekerjaan yang telah dilaporkan.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const prefillDetails = completedReportModal.pekerjaanList
                        .map((p) => p.detailPekerjaan.trim())
                        .filter(Boolean);
                      setEvidenPrefill({
                        tanggal: completedReportModal.tanggalLaporan,
                        pekerjaanList: prefillDetails,
                      });
                      setCompletedReportModal(null);
                      setActiveSubMenu('eviden');
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 text-xs font-extrabold text-white bg-[#0b4f6c] hover:bg-[#083d54] rounded-xl flex items-center justify-center gap-2 transition-colors shadow-xs"
                  >
                    <Camera className="w-4 h-4 text-[#facc15] shrink-0" />
                    <span>Buka Menu Eviden Pekerjaan</span>
                  </button>
                </div>

            {sheetSyncWarning && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 space-y-2.5 text-xs">
                <div className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{sheetSyncWarning}</span>
                </div>
                <button
                  type="button"
                  disabled={isRetryingSheetSync}
                  onClick={handleRetrySyncFromModal}
                  className="w-full min-h-[42px] px-4 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-60 rounded-xl flex items-center justify-center gap-2 transition-colors"
                >
                  {isRetryingSheetSync ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Sinkronkan ke Spreadsheet</span>
                    </>
                  )}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => downloadHvbReportPdf(completedReportModal)}
                className="min-h-[46px] px-4 py-2.5 text-xs font-bold text-slate-900 dark:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-300 dark:border-slate-700 rounded-xl flex items-center justify-center gap-2 transition-colors"
              >
                <FileText className="w-4 h-4 text-rose-600 shrink-0" />
                <span>Unduh PDF</span>
              </button>

              <button
                type="button"
                onClick={() => shareHvbReportViaWhatsApp(completedReportModal)}
                className="min-h-[46px] px-4 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl flex items-center justify-center gap-2 transition-colors shadow-xs"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>Bagikan WhatsApp</span>
              </button>
            </div>

            <div className="pt-1 text-right">
              <button
                type="button"
                onClick={() => setCompletedReportModal(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Tutup
              </button>
            </div>
            </div>
          </div>
          );
        })()}
        </>
      )}
    </div>
  );
};
