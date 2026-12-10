import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Camera,
  Image as ImageIcon,
  MapPin,
  Crosshair,
  User as UserIcon,
  Send,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  MessageCircle,
  ExternalLink,
  X,
  Loader2,
  Search,
  Check,
  Compass,
  PlusCircle,
} from 'lucide-react';
import {
  UsulanUlpKategori,
  USULAN_ULP_KATEGORI_OPTIONS,
  UsulanUlpReport,
  UsulanUlpUploadedFile,
  YantekDatabaseSegment,
} from '../types/warehouse';
import { DEFAULT_TEKNIK_SINJAI_DATA } from '../data/teknikSinjaiDatabase';
import {
  getAccessToken,
  googleSignIn,
  ensureUsulanUlpDateFolder,
  uploadUsulanUlpPhotoToDrive,
  syncUsulanReportsToAllTeknikSheets,
  deleteUsulanReportFromAllTeknikSheets,
  fetchUsulanReportsFromTeknikSheet,
  fetchPublicUsulanReportsFromSheetCsv,
  mergeUsulanUlpReports,
  saveStoredUsulanUlpReports,
  buildUsulanDedupKeys,
  isUsulanReportCompleted,
  USULAN_SHEET_GID,
} from '../services/googleWorkspace';
import { buildGoogleMapsOpenUrl } from '../utils/routeDistance';
import { UsulanMapsSection, UsulanCoordinatePickerMap } from './UsulanMapsSection';

interface UsulanUlpViewProps {
  reports: UsulanUlpReport[];
  segments?: YantekDatabaseSegment[];
  accessToken: string | null;
  needsAuth: boolean;
  onReportCreated: (newReport: UsulanUlpReport, allReports: UsulanUlpReport[]) => void;
  onReportsSynced?: (allReports: UsulanUlpReport[]) => void;
  onDeleteReport?: (report: UsulanUlpReport) => Promise<void>;
  onTriggerSound?: (kind: 'scan' | 'error' | 'commit') => void;
}

interface PendingPhotoItem {
  id: string;
  file: File;
  previewUrl: string;
  sizeKb: number;
  source: 'kamera' | 'galeri';
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatNowTimestamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

function buildUsulanWhatsAppText(report: UsulanUlpReport): string {
  const mapsUrl = buildGoogleMapsOpenUrl(report.koordinatUsulan, report.judulUsulan);
  const fotoLinks = Array.isArray(report.fotoLinks)
    ? report.fotoLinks.map((f) => String(f?.webViewLink || '').trim()).filter(Boolean)
    : [];

  return [
    `*USULAN TEKNIK — PLN ULP SINJAI*`,
    `----------------------------------------`,
    `• *Waktu Input:* ${report.timestampInput || '-'}`,
    `• *Tanggal Usulan:* ${report.tanggalUsulan || '-'}`,
    `• *Jenis / Kategori:* ${report.kategoriUsulan}`,
    `• *Judul Usulan:* ${report.judulUsulan}`,
    `• *Penyulang:* ${report.penyulang || '-'}`,
    `• *Keypoint:* ${report.keypoint || '-'}`,
    `• *Segment:* ${report.segment || '-'}`,
    `• *Koordinat:* ${report.koordinatUsulan || '-'}`,
    ...(mapsUrl ? [`• *Google Maps:* ${mapsUrl}`] : []),
    `• *Nama Penginput:* ${report.namaPenginput || '-'}`,
    ...(fotoLinks.length > 0
      ? [`• *Foto Dokumentasi (${fotoLinks.length}):*\n${fotoLinks.map((u, idx) => `  ${idx + 1}. ${u}`).join('\n')}`]
      : report.driveFolderUrl
      ? [`• *Folder Foto:* ${report.driveFolderUrl}`]
      : [`• *Foto Dokumentasi:* ${report.fotoLinks?.length || 0} foto`]),
  ].join('\n');
}

async function compressPhotoForDrive(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) {
    return file;
  }
  return new Promise((resolve) => {
    const img = new window.Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const maxDim = 1600;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            resolve(blob || file);
          },
          'image/jpeg',
          0.82
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

export const UsulanUlpView: React.FC<UsulanUlpViewProps> = ({
  reports,
  segments = [],
  accessToken,
  needsAuth,
  onReportCreated,
  onReportsSynced,
  onDeleteReport,
  onTriggerSound,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'input' | 'maps'>('input');
  const [showCoordPickerMap, setShowCoordPickerMap] = useState<boolean>(false);
  const [isSyncingFromSheet, setIsSyncingFromSheet] = useState<boolean>(false);
  const [sheetUrlState, setSheetUrlState] = useState<string | null>(null);
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string | null>(null);
  const [sheetSyncError, setSheetSyncError] = useState<string | null>(null);
  const hasAutoSyncedRef = useRef<boolean>(false);
  const reportsRef = useRef<UsulanUlpReport[]>(reports);
  useEffect(() => {
    reportsRef.current = reports;
  }, [reports]);

  const activeReports = useMemo(
    () => reports.filter((r) => !isUsulanReportCompleted(r)),
    [reports]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    const raf = window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeSubTab]);

  // Kolom 1: Dropdown Kategori Usulan (USULAN PERLUASAN / USULAN PERBAIKAN / PANGKAS/TEBANG BUTUH PADAM)
  const [kategoriUsulan, setKategoriUsulan] = useState<UsulanUlpKategori>('USULAN PERLUASAN');
  // Kolom 2: Judul Usulan
  const [judulUsulan, setJudulUsulan] = useState<string>('');
  // Kolom 3: Pemilihan Segment (mengikuti database Yantek & HVB)
  const [segmentQuery, setSegmentQuery] = useState<string>('');
  const [isSegmentDropdownOpen, setIsSegmentDropdownOpen] = useState<boolean>(false);
  const [pendingSegmentForConfirm, setPendingSegmentForConfirm] =
    useState<YantekDatabaseSegment | null>(null);
  const [confirmedSegment, setConfirmedSegment] = useState<YantekDatabaseSegment | null>(null);
  // Kolom 4: Input Foto (Kamera Langsung & Galeri)
  const [selectedPhotos, setSelectedPhotos] = useState<PendingPhotoItem[]>([]);
  // Kolom 5: Koordinat Usulan (Manual & Ambil Koordinat Otomatis)
  const [koordinatUsulan, setKoordinatUsulan] = useState<string>('');
  const [isLocatingGps, setIsLocatingGps] = useState<boolean>(false);
  const [gpsNotice, setGpsNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  // Kolom 6: Nama Penginput (Kosong secara default agar petugas langsung mengisi)
  const [namaPenginput, setNamaPenginput] = useState<string>('');

  // Submission & Sync states
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitProgressText, setSubmitProgressText] = useState<string>('');
  const [formBanner, setFormBanner] = useState<{
    type: 'success' | 'error' | 'warning';
    title: string;
    message: string;
  } | null>(null);

  const [successPopup, setSuccessPopup] = useState<{
    report: UsulanUlpReport;
    syncedToSheet: boolean;
    sheetUrl?: string;
    syncErrorMessage?: string;
  } | null>(null);

  const [isRetryingPopupSync, setIsRetryingPopupSync] = useState<boolean>(false);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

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
    const matches = selectableSegments.filter(
      (s) =>
        s.segment.toUpperCase().includes(q) ||
        s.penyulang.toUpperCase().includes(q) ||
        s.keypoint.toUpperCase().includes(q)
    );
    return matches.sort((a, b) => {
      const aStarts = a.segment.toUpperCase().startsWith(q) ? 0 : 1;
      const bStarts = b.segment.toUpperCase().startsWith(q) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return a.rowNumber - b.rowNumber;
    });
  }, [selectableSegments, segmentQuery]);

  const handleSelectSegmentCandidate = (seg: YantekDatabaseSegment) => {
    setSegmentQuery(seg.segment);
    setIsSegmentDropdownOpen(false);
    setFormBanner(null);
    setPendingSegmentForConfirm(seg);
  };

  const handleManualSegmentTrigger = () => {
    const q = segmentQuery.trim().toUpperCase();
    if (!q) {
      setFormBanner({
        type: 'error',
        title: 'Segment Belum Dipilih',
        message: 'Silakan ketik atau pilih nama Segment terlebih dahulu.',
      });
      setIsSegmentDropdownOpen(true);
      onTriggerSound?.('error');
      return;
    }
    const exactMatch =
      selectableSegments.find((s) => s.segment.toUpperCase() === q) || filteredSegments[0];
    if (!exactMatch) {
      setFormBanner({
        type: 'error',
        title: 'Segment Tidak Ditemukan',
        message: `Segment "${segmentQuery.trim()}" tidak ditemukan. Silakan pilih Segment dari daftar yang tersedia.`,
      });
      setIsSegmentDropdownOpen(true);
      onTriggerSound?.('error');
      return;
    }
    setIsSegmentDropdownOpen(false);
    setFormBanner(null);
    setPendingSegmentForConfirm(exactMatch);
  };

  const handleConfirmSegment = () => {
    if (!pendingSegmentForConfirm) return;
    setConfirmedSegment(pendingSegmentForConfirm);
    setSegmentQuery(pendingSegmentForConfirm.segment);
    setPendingSegmentForConfirm(null);
    setFormBanner(null);
    onTriggerSound?.('scan');
  };

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      selectedPhotos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddPhotos = (fileList: FileList | null, source: 'kamera' | 'galeri') => {
    if (!fileList || fileList.length === 0) return;
    const added: PendingPhotoItem[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      if (!file.type.startsWith('image/')) continue;
      added.push({
        id: `photo-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
        source,
      });
    }
    if (added.length > 0) {
      setSelectedPhotos((prev) => [...prev, ...added]);
      setFormBanner(null);
      onTriggerSound?.('scan');
    }
  };

  const handleRemovePhoto = (photoId: string) => {
    setSelectedPhotos((prev) => {
      const target = prev.find((p) => p.id === photoId);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((p) => p.id !== photoId);
    });
  };

  const handleGetGpsCoordinates = () => {
    setGpsNotice(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsNotice({
        type: 'error',
        text: 'Perangkat/browser ini tidak mendukung GPS otomatis. Silakan ketik koordinat secara manual.',
      });
      onTriggerSound?.('error');
      return;
    }

    setIsLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        const acc = Math.round(pos.coords.accuracy || 0);
        setKoordinatUsulan(`${lat}, ${lng}`);
        setIsLocatingGps(false);
        setGpsNotice({
          type: 'success',
          text: `Koordinat GPS terdeteksi (akurasi ±${acc} m). Anda tetap dapat mengedit manual jika perlu.`,
        });
        onTriggerSound?.('scan');
      },
      (err) => {
        setIsLocatingGps(false);
        let msg = 'Gagal mengambil koordinat GPS. Silakan aktifkan Lokasi/GPS atau isi manual.';
        if (err.code === err.PERMISSION_DENIED) {
          msg =
            'Izin lokasi/GPS ditolak browser. Aktifkan izin lokasi di pengaturan browser atau ketik koordinat secara manual.';
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          msg = 'Sinyal GPS tidak tersedia saat ini. Silakan coba lagi atau ketik manual.';
        } else if (err.code === err.TIMEOUT) {
          msg = 'Waktu pencarian GPS habis. Pastikan GPS aktif lalu coba lagi, atau isi manual.';
        }
        setGpsNotice({ type: 'error', text: msg });
        onTriggerSound?.('error');
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  };

  const resolveActiveGoogleToken = async (): Promise<string | null> => {
    let token = accessToken;
    if (!token || needsAuth) {
      token = await getAccessToken();
    }
    if (!token) {
      try {
        const signInRes = await googleSignIn();
        if (signInRes?.accessToken) {
          token = signInRes.accessToken;
        }
      } catch {
        // User cancelled or popup blocked
      }
    }
    return token;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormBanner(null);

    const cleanedJudul = judulUsulan.trim();
    const cleanedKoordinat = koordinatUsulan.trim();
    const cleanedNama = namaPenginput.trim();

    if (!cleanedJudul) {
      setFormBanner({
        type: 'error',
        title: 'Judul Usulan Kosong',
        message: 'Silakan isi kolom Judul Usulan terlebih dahulu.',
      });
      onTriggerSound?.('error');
      return;
    }

    if (!confirmedSegment) {
      setFormBanner({
        type: 'error',
        title: 'Segment Belum Dipilih',
        message: 'Silakan pilih dan konfirmasi Segment terlebih dahulu.',
      });
      setIsSegmentDropdownOpen(true);
      onTriggerSound?.('error');
      return;
    }

    if (selectedPhotos.length === 0) {
      setFormBanner({
        type: 'error',
        title: 'Foto Usulan Belum Ada',
        message: 'Silakan ambil foto langsung lewat Kamera atau upload foto dari Galeri.',
      });
      onTriggerSound?.('error');
      return;
    }

    if (!cleanedKoordinat) {
      setFormBanner({
        type: 'error',
        title: 'Koordinat Usulan Kosong',
        message:
          'Silakan isi Koordinat Usulan secara manual atau tekan tombol "Ambil Koordinat".',
      });
      onTriggerSound?.('error');
      return;
    }

    if (!cleanedNama) {
      setFormBanner({
        type: 'error',
        title: 'Nama Penginput Kosong',
        message: 'Silakan isi Nama Penginput (nama petugas yang mengisi).',
      });
      onTriggerSound?.('error');
      return;
    }

    setIsSubmitting(true);
    setSubmitProgressText('Memverifikasi sesi Google Workspace...');

    const tanggalUsulan = getTodayIsoDate();
    const timestampInput = formatNowTimestamp();

    try {
      const token = await resolveActiveGoogleToken();

      let driveFolderId: string | undefined;
      let driveFolderUrl: string | undefined;
      const uploadedFotoLinks: UsulanUlpUploadedFile[] = [];
      let photoUploadWarning = '';

      if (token) {
        try {
          setSubmitProgressText('Menyiapkan folder foto Usulan di Google Drive...');
          const folder = await ensureUsulanUlpDateFolder(token, tanggalUsulan);
          driveFolderId = folder.folderId;
          driveFolderUrl = folder.folderUrl;

          const safeSlug = cleanedJudul
            .replace(/[^a-zA-Z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 32);

          for (let i = 0; i < selectedPhotos.length; i++) {
            const item = selectedPhotos[i];
            setSubmitProgressText(
              `Mengunggah foto ${i + 1} dari ${selectedPhotos.length} ke Google Drive...`
            );
            const compressed = await compressPhotoForDrive(item.file);
            const fileName = `USULAN_${tanggalUsulan}_${safeSlug || 'ULP'}_${i + 1}.jpg`;
            const uploaded = await uploadUsulanUlpPhotoToDrive(
              token,
              folder.folderId,
              compressed,
              fileName,
              `${kategoriUsulan} - ${cleanedJudul} | Segment: ${confirmedSegment.segment} (${confirmedSegment.penyulang}) | Koordinat: ${cleanedKoordinat} | Penginput: ${cleanedNama}`
            );
            uploadedFotoLinks.push(uploaded);
          }
        } catch (uploadErr: any) {
          photoUploadWarning =
            uploadErr?.message || 'Gagal mengunggah sebagian foto ke Google Drive.';
        }
      } else {
        photoUploadWarning =
          'Sesi Google belum aktif sehingga foto belum terunggah ke Google Drive dan data belum tersinkron ke Spreadsheet.';
      }

      const localReport: UsulanUlpReport = {
        id: `USL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestampInput,
        tanggalUsulan,
        kategoriUsulan,
        judulUsulan: cleanedJudul,
        penyulang: confirmedSegment.penyulang,
        keypoint: confirmedSegment.keypoint,
        segment: confirmedSegment.segment,
        koordinatUsulan: cleanedKoordinat,
        namaPenginput: cleanedNama,
        driveFolderId,
        driveFolderUrl,
        fotoLinks: uploadedFotoLinks,
        statusUsulan: 'TERKIRIM',
      };

      setSubmitProgressText('Menyimpan data Usulan ULP...');
      let savedReport = localReport;
      let serverReports: UsulanUlpReport[] = [];

      try {
        const res = await fetch('/api/usulan/reports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(localReport),
        });
        const rawText = await res.text();
        const trimmed = rawText.trim();
        if (res.ok && trimmed && !trimmed.startsWith('<')) {
          const data = JSON.parse(trimmed);
          if (data?.report) savedReport = data.report;
          if (Array.isArray(data?.reports)) serverReports = data.reports;
        }
      } catch {
        // Static Netlify hosting fallback: keep localReport in state & localStorage
      }

      const updatedAllReports = mergeUsulanUlpReports(
        [savedReport, ...reportsRef.current],
        serverReports
      );

      saveStoredUsulanUlpReports(updatedAllReports);
      onReportCreated(savedReport, updatedAllReports);

      // Sync immediately to Google Spreadsheet TEKNIK SINJAI -> Sheet "USULAN" (gid=881646096)
      let syncedToSheet = false;
      let sheetUrl: string | undefined;
      let syncErrorMessage: string | undefined = photoUploadWarning || undefined;

      if (token) {
        try {
          setSubmitProgressText('Mengirim laporan ke Spreadsheet Sheet "USULAN"...');
          const syncRes = await syncUsulanReportsToAllTeknikSheets(token, updatedAllReports);
          syncedToSheet = syncRes.syncedCount > 0;
          if (syncRes.primaryMeta?.spreadsheetId) {
            sheetUrl = `https://docs.google.com/spreadsheets/d/${syncRes.primaryMeta.spreadsheetId}/edit#gid=${USULAN_SHEET_GID}`;
          }
        } catch (syncErr: any) {
          syncErrorMessage =
            syncErr?.message ||
            'Gagal sinkronisasi otomatis ke Sheet "USULAN". Gunakan tombol Kirim Ulang di bawah.';
        }
      }

      // Reset form inputs (keeping Nama Penginput empty by default!)
      selectedPhotos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      setSelectedPhotos([]);
      setJudulUsulan('');
      setSegmentQuery('');
      setConfirmedSegment(null);
      setIsSegmentDropdownOpen(false);
      setKoordinatUsulan('');
      setNamaPenginput('');
      setGpsNotice(null);

      onTriggerSound?.('commit');
      setSuccessPopup({
        report: savedReport,
        syncedToSheet,
        sheetUrl,
        syncErrorMessage,
      });
    } catch (err: any) {
      setFormBanner({
        type: 'error',
        title: 'Gagal Mengirim Usulan',
        message: err?.message || 'Terjadi kesalahan saat memproses Usulan ULP.',
      });
      onTriggerSound?.('error');
    } finally {
      setIsSubmitting(false);
      setSubmitProgressText('');
    }
  };

  const handleRetryPopupSync = async () => {
    setIsRetryingPopupSync(true);

    try {
      const token = await resolveActiveGoogleToken();
      if (!token) {
        const errMsg =
          'Sesi Google Workspace belum aktif. Silakan login Google terlebih dahulu.';
        if (successPopup) {
          setSuccessPopup({ ...successPopup, syncErrorMessage: errMsg });
        }
        return;
      }

      const syncRes = await syncUsulanReportsToAllTeknikSheets(token, reports);
      const sheetUrl = syncRes.primaryMeta?.spreadsheetId
        ? `https://docs.google.com/spreadsheets/d/${syncRes.primaryMeta.spreadsheetId}/edit#gid=${USULAN_SHEET_GID}`
        : undefined;

      onTriggerSound?.('commit');
      if (successPopup) {
        setSuccessPopup({
          ...successPopup,
          syncedToSheet: true,
          sheetUrl,
          syncErrorMessage: undefined,
        });
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Gagal menyinkronkan ke Spreadsheet Sheet "USULAN".';
      if (successPopup) {
        setSuccessPopup({ ...successPopup, syncErrorMessage: errMsg });
      }
      onTriggerSound?.('error');
    } finally {
      setIsRetryingPopupSync(false);
    }
  };

  const handleSyncIncomingFromSheet = async (interactive: boolean) => {
    setIsSyncingFromSheet(true);
    setSheetSyncError(null);
    try {
      let incomingReports: UsulanUlpReport[] = [];

      try {
        const serverRes = await fetch('/api/usulan/reports');
        const serverText = await serverRes.text();
        const trimmedServer = serverText.trim();
        if (serverRes.ok && trimmedServer && !trimmedServer.startsWith('<')) {
          const serverData = JSON.parse(trimmedServer);
          if (Array.isArray(serverData?.reports)) {
            incomingReports = mergeUsulanUlpReports(incomingReports, serverData.reports);
          }
        }
      } catch {
        // Ignore if static/offline
      }

      const token = interactive
        ? await resolveActiveGoogleToken()
        : accessToken && !needsAuth
        ? accessToken
        : null;

      if (token) {
        const res = await fetchUsulanReportsFromTeknikSheet(token);
        if (res.sheetUrl) {
          setSheetUrlState(res.sheetUrl);
        }
        if (res.reports.length > 0) {
          incomingReports = mergeUsulanUlpReports(incomingReports, res.reports);
        }
        const merged =
          incomingReports.length > 0
            ? mergeUsulanUlpReports(reportsRef.current, incomingReports)
            : reportsRef.current;
        if (incomingReports.length > 0) {
          saveStoredUsulanUlpReports(merged);
          onReportsSynced?.(merged);
        }
        if (interactive) {
          try {
            const syncRes = await syncUsulanReportsToAllTeknikSheets(
              token,
              merged,
              res.spreadsheetId
            );
            if (syncRes.primaryMeta?.spreadsheetId) {
              setSheetUrlState(
                `https://docs.google.com/spreadsheets/d/${syncRes.primaryMeta.spreadsheetId}/edit#gid=${USULAN_SHEET_GID}`
              );
            }
          } catch {
            // Keep fetched read data even if format write fails
          }
        }
      } else {
        const publicReports = await fetchPublicUsulanReportsFromSheetCsv().catch(() => []);
        if (publicReports.length > 0) {
          incomingReports = mergeUsulanUlpReports(incomingReports, publicReports);
        }
        if (incomingReports.length > 0) {
          const merged = mergeUsulanUlpReports(reportsRef.current, incomingReports);
          saveStoredUsulanUlpReports(merged);
          onReportsSynced?.(merged);
        } else if (interactive) {
          setSheetSyncError(
            'Sesi Google Workspace belum aktif. Silakan login Google untuk membaca usulan dari Sheet USULAN.'
          );
          onTriggerSound?.('error');
          return;
        }
      }

      const now = new Date();
      setLastSyncedLabel(
        `${now.toLocaleDateString('id-ID')} ${now.toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
        })}`
      );
      if (interactive) {
        onTriggerSound?.('scan');
      }
    } catch (err: any) {
      if (interactive) {
        setSheetSyncError(
          err?.message || 'Gagal mengambil data Usulan dari Spreadsheet Sheet USULAN.'
        );
        onTriggerSound?.('error');
      }
    } finally {
      setIsSyncingFromSheet(false);
    }
  };

  const handleCompleteUsulanReport = async (targetReport: UsulanUlpReport) => {
    setSheetSyncError(null);
    const targetKeys = buildUsulanDedupKeys(targetReport);
    let foundInList = false;

    const updatedAllReports = reportsRef.current.map((item) => {
      const itemKeys = buildUsulanDedupKeys(item);
      const isMatch =
        item.id === targetReport.id ||
        (targetKeys.tsKey && itemKeys.tsKey === targetKeys.tsKey) ||
        (targetKeys.contentKey && itemKeys.contentKey === targetKeys.contentKey);
      if (isMatch) {
        foundInList = true;
        return { ...item, statusUsulan: 'SELESAI' };
      }
      return item;
    });

    if (!foundInList) {
      updatedAllReports.unshift({ ...targetReport, statusUsulan: 'SELESAI' });
    }

    try {
      await fetch(`/api/usulan/reports/${encodeURIComponent(targetReport.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ statusUsulan: 'SELESAI' }),
      });
    } catch {
      // Static Netlify hosting fallback: keep local state & localStorage updated
    }

    saveStoredUsulanUlpReports(updatedAllReports);
    onReportsSynced?.(updatedAllReports);

    try {
      const token = await resolveActiveGoogleToken();
      if (!token) {
        setSheetSyncError(
          'Usulan telah ditandai SELESAI di aplikasi dan dihilangkan dari daftar, namun sesi Google belum aktif untuk memperbarui Sheet USULAN. Silakan login Google agar sinkronisasi otomatis dapat berjalan.'
        );
        onTriggerSound?.('commit');
        return;
      }

      const syncRes = await syncUsulanReportsToAllTeknikSheets(token, updatedAllReports);
      if (syncRes.primaryMeta?.spreadsheetId) {
        setSheetUrlState(
          `https://docs.google.com/spreadsheets/d/${syncRes.primaryMeta.spreadsheetId}/edit#gid=${USULAN_SHEET_GID}`
        );
      }
      const now = new Date();
      setLastSyncedLabel(
        `${now.toLocaleDateString('id-ID')} ${now.toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
        })}`
      );
      onTriggerSound?.('commit');
    } catch (err: any) {
      setSheetSyncError(
        err?.message ||
          'Usulan sudah dihilangkan dari aplikasi, tetapi gagal memperbarui status SELESAI di Sheet USULAN. Periksa koneksi atau sesi login Google Anda.'
      );
      onTriggerSound?.('error');
    }
  };

  const handleDeleteUsulanReport = async (targetReport: UsulanUlpReport) => {
    const updated = (reportsRef.current || reports).filter((r) => r.id !== targetReport.id);
    saveStoredUsulanUlpReports(updated);
    onReportsSynced?.(updated);
    try {
      await fetch(`/api/usulan/reports/${encodeURIComponent(targetReport.id)}`, {
        method: 'DELETE',
      });
    } catch {
      // ignore
    }
    const token = await resolveActiveGoogleToken();
    if (token) {
      try {
        const syncRes = await deleteUsulanReportFromAllTeknikSheets(token, targetReport, updated);
        if (syncRes.primaryMeta?.spreadsheetId) {
          setSheetUrlState(
            `https://docs.google.com/spreadsheets/d/${syncRes.primaryMeta.spreadsheetId}/edit#gid=${USULAN_SHEET_GID}`
          );
        }
        const now = new Date();
        setLastSyncedLabel(
          `${now.toLocaleDateString('id-ID')} ${now.toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
          })}`
        );
      } catch (err: any) {
        console.warn('Gagal sinkronisasi hapus usulan ke Google Spreadsheet:', err);
      }
    }
    if (onDeleteReport) {
      try {
        await onDeleteReport(targetReport);
      } catch {
        // ignore
      }
    }
    onTriggerSound?.('commit');
  };

  useEffect(() => {
    if (hasAutoSyncedRef.current && activeSubTab !== 'maps') return;
    if (accessToken && !needsAuth) {
      hasAutoSyncedRef.current = true;
    }
    handleSyncIncomingFromSheet(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, needsAuth, activeSubTab]);

  const currentMapsUrl = buildGoogleMapsOpenUrl(koordinatUsulan);

  return (
    <div className="space-y-5">
      {/* Sub-Menu Navigasi Usulan ULP (Input Baru & Google Maps Usulan Masuk) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2 shadow-xs">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setActiveSubTab('input')}
            className={`min-h-[46px] px-3 sm:px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
              activeSubTab === 'input'
                ? 'bg-[#083d54] text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <PlusCircle className="w-4 h-4 shrink-0" />
            <span>Input Usulan Baru</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('maps')}
            className={`min-h-[46px] px-3 sm:px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
              activeSubTab === 'maps'
                ? 'bg-[#083d54] text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Compass className="w-4 h-4 shrink-0 text-[#facc15]" />
            <span>Usulan Masuk &amp; Maps</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-mono ${
                activeSubTab === 'maps'
                  ? 'bg-white/20 text-white'
                  : 'bg-sky-100 dark:bg-sky-900/60 text-[#083d54] dark:text-cyan-200'
              }`}
            >
              {activeReports.length}
            </span>
          </button>
        </div>
      </div>

      {activeSubTab === 'maps' ? (
        <UsulanMapsSection
          reports={activeReports}
          isSyncingFromSheet={isSyncingFromSheet}
          sheetUrl={sheetUrlState}
          lastSyncedLabel={lastSyncedLabel}
          syncError={sheetSyncError}
          onSyncFromSheet={() => handleSyncIncomingFromSheet(true)}
          onCompleteReport={handleCompleteUsulanReport}
          onDeleteReport={handleDeleteUsulanReport}
          onTriggerSound={onTriggerSound}
        />
      ) : (
        <>
          {formBanner && (
            <div
              className={`rounded-2xl p-3.5 sm:p-4 border flex items-start gap-3 ${
                formBanner.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
                  : formBanner.type === 'warning'
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-100'
              }`}
            >
              {formBanner.type === 'success' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 min-w-0">
                <div className="text-xs sm:text-sm font-bold">{formBanner.title}</div>
                <div className="text-xs mt-0.5 opacity-90">{formBanner.message}</div>
              </div>
              <button
                type="button"
                onClick={() => setFormBanner(null)}
                className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                aria-label="Tutup notifikasi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

      {/* Main Form Card */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xs space-y-5"
      >
        <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white font-display">
            Form Input Usulan ULP
          </h3>
        </div>

        {/* KOLOM 1: DROPDOWN PILIHAN KATEGORI USULAN */}
        <div className="space-y-1.5">
          <label
            htmlFor="usulan-kategori"
            className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100"
          >
            1. Jenis / Kategori Usulan <span className="text-rose-500">*</span>
          </label>
          <div className="relative">
            <select
              id="usulan-kategori"
              value={kategoriUsulan}
              onChange={(e) => setKategoriUsulan(e.target.value as UsulanUlpKategori)}
              className="w-full min-h-[46px] px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800/90 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0b4f6c] focus:border-[#0b4f6c] transition-shadow"
            >
              {USULAN_ULP_KATEGORI_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* KOLOM 2: JUDUL USULAN */}
        <div className="space-y-1.5">
          <label
            htmlFor="usulan-judul"
            className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100"
          >
            2. Judul Usulan <span className="text-rose-500">*</span>
          </label>
          <input
            id="usulan-judul"
            type="text"
            required
            value={judulUsulan}
            onChange={(e) => setJudulUsulan(e.target.value)}
            placeholder="Contoh: Perluasan JTR Dusun Bonto / Perbaikan Tiang Miring / Pangkas Pohon Dekat JTM"
            className="w-full min-h-[46px] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800/90 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0b4f6c] focus:border-[#0b4f6c] placeholder:text-slate-400"
          />
        </div>

        {/* KOLOM 3: PEMILIHAN SEGMENT (SEPERTI REALISASI YANTEK & HVB) */}
        <div className="space-y-2">
          <label className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
            3. Pilih Segment <span className="text-rose-500">*</span>
          </label>

          {/* Prediksi Segment di Atas Input agar Tidak Tertutup Keyboard */}
          {isSegmentDropdownOpen && (
            <div className="mb-2 max-h-56 overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl divide-y divide-slate-100 dark:divide-slate-800 z-30">
              <div className="sticky top-0 px-3 py-1.5 bg-slate-100 dark:bg-slate-800 flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300 z-10 shadow-xs">
                <span>Daftar Prediksi Segment ({filteredSegments.length})</span>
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
                    className="w-full px-3.5 py-2.5 text-left hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-1"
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
                className="w-full min-h-[46px] pl-10 pr-9 py-2.5 text-xs sm:text-sm font-mono text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800/90 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0b4f6c] focus:border-[#0b4f6c] placeholder:font-sans placeholder:text-slate-400"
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
              className="min-h-[46px] px-4 py-2.5 text-xs font-bold text-white bg-[#0b4f6c] hover:bg-[#083d54] rounded-xl flex items-center justify-center gap-1.5 shrink-0 transition-colors"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Pilih Segment</span>
            </button>
          </div>

          {confirmedSegment && (
            <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono flex-1">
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
                className="text-xs font-semibold text-sky-700 dark:text-sky-300 hover:underline self-start sm:self-center shrink-0"
              >
                Ganti Segment
              </button>
            </div>
          )}
        </div>

        {/* KOLOM 4: INPUT FOTO (KAMERA LANGSUNG & UPLOAD GALERI) */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
              4. Input Foto Usulan <span className="text-rose-500">*</span>
            </label>
            {selectedPhotos.length > 0 && (
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                {selectedPhotos.length} foto siap diunggah
              </span>
            )}
          </div>

          {/* Hidden Camera Input (Direct Camera Capture) */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleAddPhotos(e.target.files, 'kamera');
              e.target.value = '';
            }}
          />

          {/* Hidden Gallery Input (Multi-Select Upload from Gallery) */}
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              handleAddPhotos(e.target.files, 'galeri');
              e.target.value = '';
            }}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="min-h-[50px] px-4 py-3 bg-[#0b4f6c] hover:bg-[#083d54] text-white rounded-xl font-semibold text-xs sm:text-sm transition-colors flex items-center justify-center gap-2 shadow-xs"
            >
              <Camera className="w-4 h-4 text-[#facc15] shrink-0" />
              <span>Foto Langsung (Kamera)</span>
            </button>

            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              className="min-h-[50px] px-4 py-3 bg-cyan-50 hover:bg-cyan-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-[#083d54] dark:text-cyan-200 border border-cyan-300/80 dark:border-cyan-800 rounded-xl font-semibold text-xs sm:text-sm transition-colors flex items-center justify-center gap-2"
            >
              <ImageIcon className="w-4 h-4 text-[#0b4f6c] dark:text-cyan-300 shrink-0" />
              <span>Upload dari Galeri</span>
            </button>
          </div>

          {selectedPhotos.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-1">
              {selectedPhotos.map((photo, index) => (
                <div
                  key={photo.id}
                  className="relative group rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                >
                  <img
                    src={photo.previewUrl}
                    alt={`Foto Usulan ${index + 1}`}
                    className="w-full h-32 object-cover"
                  />
                  <div className="px-2 py-1.5 bg-white/95 dark:bg-slate-900/95 flex items-center justify-between gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="truncate font-medium">
                      #{index + 1} · {photo.source === 'kamera' ? 'Kamera' : 'Galeri'}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">
                      {photo.sizeKb} KB
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemovePhoto(photo.id)}
                    className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-rose-600/90 hover:bg-rose-700 text-white flex items-center justify-center shadow-sm"
                    aria-label={`Hapus foto ${index + 1}`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada foto dipilih. Anda dapat mengambil foto langsung menggunakan Kamera HP atau
              memilih foto dari Galeri.
            </div>
          )}
        </div>

        {/* KOLOM 5: KOORDINAT USULAN (MANUAL & AMBIL KOORDINAT OTOMATIS) */}
        <div className="space-y-1.5">
          <label
            htmlFor="usulan-koordinat"
            className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100"
          >
            5. Koordinat Usulan <span className="text-rose-500">*</span>
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="usulan-koordinat"
                type="text"
                required
                value={koordinatUsulan}
                onChange={(e) => setKoordinatUsulan(e.target.value)}
                placeholder="Isi manual (contoh: -5.124560, 120.254120) atau tekan Ambil Koordinat"
                className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 text-sm font-mono text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800/90 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0b4f6c] focus:border-[#0b4f6c] placeholder:font-sans placeholder:text-slate-400"
              />
            </div>
            <button
              type="button"
              disabled={isLocatingGps}
              onClick={handleGetGpsCoordinates}
              className="min-h-[46px] px-4 py-2.5 bg-[#ea580c] hover:bg-[#c2410c] text-white rounded-xl font-semibold text-xs sm:text-sm transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-70 shadow-xs"
            >
              {isLocatingGps ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Crosshair className="w-4 h-4 shrink-0" />
              )}
              <span>{isLocatingGps ? 'Mencari GPS...' : 'Ambil Koordinat'}</span>
            </button>
          </div>
          {gpsNotice && (
            <div
              className={`text-xs flex items-center gap-1.5 pt-0.5 ${
                gpsNotice.type === 'success'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {gpsNotice.type === 'success' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{gpsNotice.text}</span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setShowCoordPickerMap((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
            >
              <Compass className="w-3.5 h-3.5 text-[#0b4f6c] dark:text-cyan-400" />
              <span>{showCoordPickerMap ? 'Tutup Peta Google Maps' : 'Pilih Titik di Google Maps'}</span>
            </button>

            {currentMapsUrl && (
              <a
                href={currentMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0b4f6c] dark:text-cyan-300 hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka titik di Google Maps</span>
              </a>
            )}
          </div>
          {showCoordPickerMap && (
            <div className="pt-1.5">
              <UsulanCoordinatePickerMap
                koordinatValue={koordinatUsulan}
                onPickCoordinate={(formatted) => {
                  setKoordinatUsulan(formatted);
                  setGpsNotice({
                    type: 'success',
                    text: `Titik dipilih dari Google Maps (${formatted}).`,
                  });
                  onTriggerSound?.('scan');
                }}
              />
            </div>
          )}
        </div>

        {/* KOLOM 6: NAMA PENGINPUT (DEFAULT KOSONG) */}
        <div className="space-y-1.5">
          <label
            htmlFor="usulan-penginput"
            className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100"
          >
            6. Nama Penginput <span className="text-rose-500">*</span>
          </label>
          <div className="relative">
            <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="usulan-penginput"
              type="text"
              required
              autoComplete="off"
              value={namaPenginput}
              onChange={(e) => setNamaPenginput(e.target.value)}
              placeholder="Ketik nama petugas yang menginput usulan"
              className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800/90 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0b4f6c] focus:border-[#0b4f6c] placeholder:text-slate-400"
            />
          </div>
        </div>

        {/* SUBMIT BUTTON: KIRIM KE SPREADSHEET */}
        <div className="pt-2">
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full min-h-[52px] px-5 py-3.5 bg-gradient-to-r from-[#083d54] via-[#0b4f6c] to-[#126b82] hover:from-[#062d3f] hover:to-[#0d5568] text-white font-bold text-sm sm:text-base rounded-xl shadow-md transition-all flex items-center justify-center gap-2.5 disabled:opacity-70"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                <span>{submitProgressText || 'Mengirim ke Spreadsheet...'}</span>
              </>
            ) : (
              <>
                <Send className="w-5 h-5 text-[#facc15] shrink-0" />
                <span>Kirim ke Spreadsheet</span>
              </>
            )}
          </button>
        </div>
      </form>

          {activeReports.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveSubTab('maps')}
              className="w-full rounded-2xl border border-sky-200 dark:border-sky-800/80 bg-sky-50/80 dark:bg-sky-950/30 hover:bg-sky-100/80 dark:hover:bg-sky-950/50 px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#0b4f6c] text-white flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4 text-[#facc15]" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    Lihat {activeReports.length} Usulan Masuk di Google Maps
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                    Buka peta sebaran dan navigasi langsung ke setiap titik usulan
                  </div>
                </div>
              </div>
              <ExternalLink className="w-4 h-4 text-[#0b4f6c] dark:text-cyan-300 shrink-0" />
            </button>
          )}
        </>
      )}

      {/* POPUP KONFIRMASI PENGIRIMAN USULAN ULP */}
      {successPopup && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] sm:pb-4"
          onClick={() => setSuccessPopup(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl sm:rounded-2xl p-5 space-y-4 shadow-2xl max-h-[82vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white font-display">
                    Usulan ULP Berhasil Dikirim
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {successPopup.syncedToSheet
                      ? 'Data & format Sheet "USULAN" telah diperbarui.'
                      : 'Tersimpan lokal — sinkronisasi Spreadsheet perlu dicek.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSuccessPopup(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Tutup popup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Kategori:</span>
                <span className="font-bold text-slate-900 dark:text-white text-right">
                  {successPopup.report.kategoriUsulan}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Judul Usulan:</span>
                <span className="font-semibold text-slate-900 dark:text-white text-right break-words max-w-[65%]">
                  {successPopup.report.judulUsulan}
                </span>
              </div>
              {successPopup.report.segment && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Segment:</span>
                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300 text-right break-words max-w-[65%]">
                    {successPopup.report.segment}
                    {successPopup.report.penyulang ? ` (${successPopup.report.penyulang})` : ''}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Koordinat:</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white text-right">
                  {successPopup.report.koordinatUsulan}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Nama Penginput:</span>
                <span className="font-semibold text-slate-900 dark:text-white text-right">
                  {successPopup.report.namaPenginput}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Foto Terunggah:</span>
                <span className="font-semibold text-emerald-700 dark:text-emerald-300 text-right">
                  {successPopup.report.fotoLinks.length} foto di Drive
                </span>
              </div>
            </div>

            {successPopup.syncErrorMessage && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-100 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{successPopup.syncErrorMessage}</span>
                </div>
                <button
                  type="button"
                  disabled={isRetryingPopupSync}
                  onClick={handleRetryPopupSync}
                  className="w-full min-h-[38px] px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-lg flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {isRetryingPopupSync ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Coba Sinkronkan Ulang ke Sheet USULAN</span>
                </button>
              </div>
            )}

            <div className="flex flex-col gap-2 pt-1">
              {buildGoogleMapsOpenUrl(
                successPopup.report.koordinatUsulan,
                successPopup.report.judulUsulan
              ) && (
                <a
                  href={
                    buildGoogleMapsOpenUrl(
                      successPopup.report.koordinatUsulan,
                      successPopup.report.judulUsulan
                    ) || '#'
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] px-4 py-2.5 bg-[#0b4f6c] hover:bg-[#083d54] text-white text-xs sm:text-sm font-bold rounded-xl flex items-center justify-center gap-1.5 transition-colors"
                >
                  <MapPin className="w-4 h-4 text-[#facc15] shrink-0" />
                  <span>Buka Lokasi di Google Maps</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              )}
              <div className="flex flex-col sm:flex-row gap-2">
                <a
                  href={`https://api.whatsapp.com/send?text=${encodeURIComponent(
                    buildUsulanWhatsAppText(successPopup.report)
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-h-[44px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold rounded-xl flex items-center justify-center gap-1.5 transition-colors"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>Kirim Hasil ke WA</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setSuccessPopup(null);
                    setActiveSubTab('maps');
                  }}
                  className="flex-1 min-h-[44px] px-4 py-2.5 bg-sky-100 hover:bg-sky-200 dark:bg-sky-950/60 dark:hover:bg-sky-900/70 text-[#083d54] dark:text-cyan-200 text-xs sm:text-sm font-bold rounded-xl transition-colors"
                >
                  Lihat di Peta Usulan
                </button>
              </div>
              <button
                type="button"
                onClick={() => setSuccessPopup(null)}
                className="w-full min-h-[44px] px-4 py-2.5 bg-[#083d54] hover:bg-[#062d3f] text-white text-xs sm:text-sm font-bold rounded-xl transition-colors"
              >
                Selesai / Input Baru
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POPUP KONFIRMASI SEGMENT */}
      {pendingSegmentForConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] sm:pb-4"
          onClick={() => setPendingSegmentForConfirm(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl sm:rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white font-display">
                  Konfirmasi Segment Usulan
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pastikan Segment, Keypoint, dan Penyulang sudah sesuai.
                </p>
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
                <span className="text-slate-500 dark:text-slate-400">Segment:</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400 text-right">
                  {pendingSegmentForConfirm.segment}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400">Keypoint:</span>
                <span className="font-bold text-slate-900 dark:text-white text-right">
                  {pendingSegmentForConfirm.keypoint}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Penyulang:</span>
                <span className="font-bold text-sky-700 dark:text-sky-400 text-right">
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
                onClick={handleConfirmSegment}
                className="min-h-[44px] px-4 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl flex items-center justify-center gap-1.5 transition-colors shadow-xs"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>Konfirmasi</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
