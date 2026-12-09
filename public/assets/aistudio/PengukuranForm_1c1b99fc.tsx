import React, { useState, useEffect } from 'react';
import {
  Search,
  QrCode,
  MapPin,
  Clock,
  Camera,
  Upload,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  AlertCircle,
  Eye,
  Trash2,
  Zap,
  Building2,
  UserCheck,
  User,
  ChevronDown,
  ChevronUp,
  Table,
  Sparkles,
  RefreshCw,
  FolderOpen,
  RotateCcw,
  History,
} from 'lucide-react';
import { PengukuranRecord, Substation, UserSession } from '../types/gardu';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { MasterGarduModal } from './MasterGarduModal';
import { PhotoRequirementModal } from './PhotoRequirementModal';
import {
  addWatermarkToImage,
  savePengukuranRecord,
  syncRecordToGoogleSpreadsheet,
  getSyncConfig,
  isSubstationMatchingUlp,
  normalizeUlp,
  fetchLiveSubstationsFromSpreadsheet,
  getUlpInfo,
  findLatestMeasurementForGardu,
  fetchUlpMeasurementHistoryFromSheet,
  formatBase64Size,
  findSubstationByBarcode,
  updateSubstationKvaInStorage,
  GOOGLE_DRIVE_ROOT_FOLDER_URL,
} from '../services/storageService';
import {
  getUlpSheetTarget,
  PERUBAHAN_DATA_EDIT_URL,
  PERUBAHAN_DATA_SHEET_GID,
  PERUBAHAN_DATA_SHEET_NAME,
} from '../utils/spreadsheetSchema';
import {
  subscribeGoogleAuthState,
  syncPengukuranToActiveGoogleWorkspace,
  syncPerubahanDataToGoogleWorkspace,
  ensurePerubahanDataSheetReadySilently,
  WorkspaceSyncResult,
  googleSignIn,
  getConnectedGoogleEmail,
  withTimeout,
} from '../services/googleWorkspaceService';
import { GoogleSignInButton } from './GoogleSignInButton';
import { PengukuranSavePopup, SavePopupStage } from './PengukuranSavePopup';
import { submitPendingKvaApproval } from '../services/firestoreService';

interface PengukuranFormProps {
  substations: Substation[];
  user: UserSession;
  isOnline?: boolean;
  preselectedGardu?: Substation | null;
  onRecordSaved?: (record: PengukuranRecord) => void;
  onSubstationsUpdated?: (updated: Substation[]) => void;
  onNavigateToQueue?: () => void;
}

export const PengukuranForm: React.FC<PengukuranFormProps> = ({
  substations,
  user,
  isOnline = true,
  preselectedGardu = null,
  onRecordSaved,
  onSubstationsUpdated,
  onNavigateToQueue,
}) => {
  // Modal Sheet MASTER_GARDU & Sheet ULP state
  const [isMasterModalOpen, setIsMasterModalOpen] = useState(false);
  const [masterModalTab, setMasterModalTab] = useState<'ulp_sheets' | 'daftar' | 'live'>('ulp_sheets');
  const [isRefreshingSheet, setIsRefreshingSheet] = useState(false);
  const [refreshToast, setRefreshToast] = useState<string | null>(null);
  const [formValidationError, setFormValidationError] = useState<string | null>(null);

  const ulpSheetTarget = getUlpSheetTarget(user.usid);
  const activeUlpSheetName = ulpSheetTarget.sheetName;

  // Google Workspace Auth state
  const [isGoogleConnected, setIsGoogleConnected] = useState(false);
  const [googleEmail, setGoogleEmail] = useState<string | null>(getConnectedGoogleEmail());
  useEffect(() => {
    const unsub = subscribeGoogleAuthState((state) => {
      setIsGoogleConnected(state.isConnected);
      setGoogleEmail(state.user?.email || null);
      if (state.isConnected) {
        ensurePerubahanDataSheetReadySilently();
      }
    });
    return unsub;
  }, []);

  const handleQuickRefreshSheet = async () => {
    setIsRefreshingSheet(true);
    setRefreshToast(null);
    try {
      const res = await fetchLiveSubstationsFromSpreadsheet();
      if (res.success && res.substations.length > 0) {
        if (onSubstationsUpdated) {
          onSubstationsUpdated(res.substations);
        }
        const myCount = res.substations.filter((g) => isSubstationMatchingUlp(g, user.usid)).length;
        setRefreshToast(`✅ Sukses refresh ${res.count} gardu riil (${myCount} gardu untuk ${user.unit})!`);
      } else {
        setRefreshToast(res.message || 'Gagal menyinkronkan data');
      }
    } catch (err: any) {
      setRefreshToast('Gagal memuat: ' + (err?.message || 'Kendala jaringan'));
    } finally {
      setIsRefreshingSheet(false);
      setTimeout(() => setRefreshToast(null), 4000);
    }
  };

  // Filter gardu distribusi secara ketat sesuai ULP yang dipilih saat login (Kolom B = ULP)
  const ulpInfo = getUlpInfo(user.usid);
  const unitSubstations = substations.filter((g) => isSubstationMatchingUlp(g, user.usid));

  // Search & Selected Substation - Selalu kosong secara default saat login/akses
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGardu, setSelectedGardu] = useState<Substation | null>(null);
  const [showDropdown, setShowDropdown] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  // Riwayat pengukuran ULP & informasi pengukuran terakhir untuk gardu terpilih
  const [ulpHistoryRecords, setUlpHistoryRecords] = useState<PengukuranRecord[]>([]);
  const [lastGarduRecordInfo, setLastGarduRecordInfo] = useState<{
    tanggalWaktu: string;
    petugas?: string;
  } | null>(null);
  const userEditedMeasurementsRef = React.useRef(false);


  // 1. BEBAN INDUK (PANGKAL TRAFO)
  // Arus Fasa R, S, T, N (Ampere)
  const [arusR, setArusR] = useState<string>('');
  const [arusS, setArusS] = useState<string>('');
  const [arusT, setArusT] = useState<string>('');
  const [arusN, setArusN] = useState<string>('');

  // Tegangan Nominal Tertinggi Fasa - Netral (V_LN: Volt) - HANYA 1 KOLOM PENGISIAN
  const [teganganLN, setTeganganLN] = useState<string>('');
  // Tegangan Nominal Tertinggi Fasa - Fasa (V_LL: Volt) - HANYA 1 KOLOM PENGISIAN
  const [teganganFF, setTeganganFF] = useState<string>('');

  // 2. BEBAN JURUSAN 1
  const [arusR_J1, setArusR_J1] = useState<string>('');
  const [arusS_J1, setArusS_J1] = useState<string>('');
  const [arusT_J1, setArusT_J1] = useState<string>('');
  const [arusN_J1, setArusN_J1] = useState<string>('');
  // Tegangan Nominal Tertinggi Fasa - Netral Jurusan 1 - HANYA 1 KOLOM PENGISIAN
  const [teganganLN_J1, setTeganganLN_J1] = useState<string>('');

  // 3. BEBAN JURUSAN 2
  const [arusR_J2, setArusR_J2] = useState<string>('');
  const [arusS_J2, setArusS_J2] = useState<string>('');
  const [arusT_J2, setArusT_J2] = useState<string>('');
  const [arusN_J2, setArusN_J2] = useState<string>('');
  // Tegangan Nominal Tertinggi Fasa - Netral Jurusan 2 - HANYA 1 KOLOM PENGISIAN
  const [teganganLN_J2, setTeganganLN_J2] = useState<string>('');

  // Kapasitas Trafo & Fasa Trafo Input (Default dari Spreadsheet Sumber, dapat diubah sesuai kondisi trafo di lapangan)
  const [trafoKvaInput, setTrafoKvaInput] = useState<string>('');
  const [trafoFasaInput, setTrafoFasaInput] = useState<'3 Fasa' | '1 Fasa'>('3 Fasa');

  const resetMeasurementFieldsToZero = () => {
    // Induk
    setArusR('');
    setArusS('');
    setArusT('');
    setArusN('');
    setTeganganLN('');
    setTeganganFF('');
    // Jurusan 1
    setArusR_J1('');
    setArusS_J1('');
    setArusT_J1('');
    setArusN_J1('');
    setTeganganLN_J1('');
    // Jurusan 2
    setArusR_J2('');
    setArusS_J2('');
    setArusT_J2('');
    setArusN_J2('');
    setTeganganLN_J2('');

    setLastGarduRecordInfo(null);
    userEditedMeasurementsRef.current = false;
  };

  const applyLatestMeasurementForGardu = (
    gardu: Substation,
    recordsPool: PengukuranRecord[]
  ) => {
    const defaultGarduFasa: '3 Fasa' | '1 Fasa' =
      (gardu.fasa || '').includes('1') ? '1 Fasa' : '3 Fasa';
    const latest = findLatestMeasurementForGardu(gardu, recordsPool);
    if (latest) {
      setLastGarduRecordInfo({
        tanggalWaktu: latest.tanggalWaktu || '-',
        petugas: latest.petugas,
      });
      // Tampilkan data pengukuran terakhir dari spreadsheet sesuai permintaan user
      setArusR(latest.arusR > 0 ? String(latest.arusR) : '');
      setArusS(latest.arusS > 0 ? String(latest.arusS) : '');
      setArusT(latest.arusT > 0 ? String(latest.arusT) : '');
      setArusN(latest.arusN > 0 ? String(latest.arusN) : '');
      setTeganganLN(
        latest.teganganLN ? String(latest.teganganLN) : latest.teganganRN ? String(latest.teganganRN) : ''
      );
      setTeganganFF(
        latest.teganganFF ? String(latest.teganganFF) : latest.teganganRS ? String(latest.teganganRS) : ''
      );
      // Jurusan 1
      setArusR_J1(latest.arusR_J1 ? String(latest.arusR_J1) : '');
      setArusS_J1(latest.arusS_J1 ? String(latest.arusS_J1) : '');
      setArusT_J1(latest.arusT_J1 ? String(latest.arusT_J1) : '');
      setArusN_J1(latest.arusN_J1 ? String(latest.arusN_J1) : '');
      setTeganganLN_J1(latest.teganganLN_J1 ? String(latest.teganganLN_J1) : '');
      // Jurusan 2
      setArusR_J2(latest.arusR_J2 ? String(latest.arusR_J2) : '');
      setArusS_J2(latest.arusS_J2 ? String(latest.arusS_J2) : '');
      setArusT_J2(latest.arusT_J2 ? String(latest.arusT_J2) : '');
      setArusN_J2(latest.arusN_J2 ? String(latest.arusN_J2) : '');
      setTeganganLN_J2(latest.teganganLN_J2 ? String(latest.teganganLN_J2) : '');
      // Kapasitas kVA & Fasa Trafo
      setTrafoKvaInput(String(latest.kapasitasKva || gardu.kapasitasKva || 100));
      setTrafoFasaInput(
        (latest.fasa || '').includes('1') ? '1 Fasa' : defaultGarduFasa
      );
      userEditedMeasurementsRef.current = false;
    } else {
      setLastGarduRecordInfo(null);
      resetMeasurementFieldsToZero();
      setTrafoKvaInput(String(gardu.kapasitasKva || 100));
      setTrafoFasaInput(defaultGarduFasa);
    }
  };

  // Reset pencarian, gardu terpilih, dan seluruh kolom pengukuran ke kosong saat login atau ganti ULP,
  // sekaligus memuat riwayat pengukuran ULP
  useEffect(() => {
    setSelectedGardu(null);
    setSearchQuery('');
    setGpsLocation(null);
    setTrafoKvaInput('');
    setTrafoFasaInput('3 Fasa');
    resetMeasurementFieldsToZero();

    let cancelled = false;
    fetchUlpMeasurementHistoryFromSheet(user.usid).then((records) => {
      if (!cancelled) {
        setUlpHistoryRecords(records);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [user.usid]);

  // Bila riwayat sheet baru selesai dimuat setelah gardu dipilih, perbarui kolom dengan pengukuran terakhir
  useEffect(() => {
    if (selectedGardu && ulpHistoryRecords.length > 0) {
      const latest = findLatestMeasurementForGardu(selectedGardu, ulpHistoryRecords);
      if (latest) {
        setLastGarduRecordInfo({
          tanggalWaktu: latest.tanggalWaktu || '-',
          petugas: latest.petugas,
        });
        if (!userEditedMeasurementsRef.current) {
          setArusR(latest.arusR > 0 ? String(latest.arusR) : '');
          setArusS(latest.arusS > 0 ? String(latest.arusS) : '');
          setArusT(latest.arusT > 0 ? String(latest.arusT) : '');
          setArusN(latest.arusN > 0 ? String(latest.arusN) : '');
          setTeganganLN(
            latest.teganganLN ? String(latest.teganganLN) : latest.teganganRN ? String(latest.teganganRN) : ''
          );
          setTeganganFF(
            latest.teganganFF ? String(latest.teganganFF) : latest.teganganRS ? String(latest.teganganRS) : ''
          );
          setArusR_J1(latest.arusR_J1 ? String(latest.arusR_J1) : '');
          setArusS_J1(latest.arusS_J1 ? String(latest.arusS_J1) : '');
          setArusT_J1(latest.arusT_J1 ? String(latest.arusT_J1) : '');
          setArusN_J1(latest.arusN_J1 ? String(latest.arusN_J1) : '');
          setTeganganLN_J1(latest.teganganLN_J1 ? String(latest.teganganLN_J1) : '');
          setArusR_J2(latest.arusR_J2 ? String(latest.arusR_J2) : '');
          setArusS_J2(latest.arusS_J2 ? String(latest.arusS_J2) : '');
          setArusT_J2(latest.arusT_J2 ? String(latest.arusT_J2) : '');
          setArusN_J2(latest.arusN_J2 ? String(latest.arusN_J2) : '');
          setTeganganLN_J2(latest.teganganLN_J2 ? String(latest.teganganLN_J2) : '');
          setTrafoKvaInput(String(latest.kapasitasKva || selectedGardu.kapasitasKva || 100));
          setTrafoFasaInput(
            (latest.fasa || selectedGardu.fasa || '').includes('1') ? '1 Fasa' : '3 Fasa'
          );
        }
      }
    }
  }, [ulpHistoryRecords, selectedGardu]);

  // Photos
  const [fotoPengukuran, setFotoPengukuran] = useState<string | null>(null);
  const [fotoPanel, setFotoPanel] = useState<string | null>(null);
  const [fotoGardu, setFotoGardu] = useState<string | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState<string | null>(null);

  // Notes
  const [catatan, setCatatan] = useState('');

  // Identitas Unit & Petugas Pengukuran (Kolom Terakhir di Bagian Bawah Form)
  const [namaUnit, setNamaUnit] = useState<string>(() => user.unit || `ULP ${user.usid}`);
  // Kolom nama petugas dikosongkan secara default agar petugas dapat mengisi manual di lapangan
  const [namaPetugas, setNamaPetugas] = useState<string>('');

  // Sinkronkan nama unit saat pergantian akun/USID (kolom nama petugas tetap kosong untuk input manual)
  useEffect(() => {
    setNamaUnit(user.unit || `ULP ${user.usid}`);
    setNamaPetugas('');
  }, [user.unit, user.usid]);

  // Popup Modal Simpan & Kirim State (menggantikan banner notifikasi atas)
  const [isSavePopupOpen, setIsSavePopupOpen] = useState(false);
  const [isPhotoWarningModalOpen, setIsPhotoWarningModalOpen] = useState(false);
  const photoSectionRef = React.useRef<HTMLDivElement>(null);
  const [popupStage, setPopupStage] = useState<SavePopupStage>('confirm');
  const [pendingRecordDraft, setPendingRecordDraft] = useState<PengukuranRecord | null>(null);
  const [popupProgressText, setPopupProgressText] = useState('');
  const [popupSyncResult, setPopupSyncResult] = useState<WorkspaceSyncResult | null>(null);
  const [popupErrorMsg, setPopupErrorMsg] = useState<string | null>(null);
  const [previewPhotoModal, setPreviewPhotoModal] = useState<string | null>(null);

  // Generate local WITA timestamp
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const dateStr = now.toLocaleDateString('id-ID', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
      const timeStr = now.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setCurrentTimestamp(`${dateStr} ${timeStr} WITA`);
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Filter substations by active selected ULP (Kolom B) and search query
  const filteredSubstations = unitSubstations.filter((g) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      g.id.toLowerCase().includes(q) ||
      g.nama.toLowerCase().includes(q) ||
      g.penyulang.toLowerCase().includes(q) ||
      g.alamat.toLowerCase().includes(q)
    );
  });

  // GPS & Time
  const [gpsLocation, setGpsLocation] = useState<{
    lat: number;
    lng: number;
    accuracy?: number;
    alamatDisplay?: string;
  } | null>(null);
  const [isGettingGps, setIsGettingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [currentTimestamp, setCurrentTimestamp] = useState('');

  const handleSelectGardu = (gardu: Substation) => {
    setSelectedGardu(gardu);
    setSearchQuery(`${gardu.id} - ${gardu.nama}`);
    setShowDropdown(false);
    setFormValidationError(null);

    // Tampilkan hasil pengukuran terakhir sesuai nama gardu yang dipilih (atau 0 bila belum pernah diukur)
    applyLatestMeasurementForGardu(gardu, ulpHistoryRecords);

    setGpsLocation({
      lat: gardu.koordinatLat,
      lng: gardu.koordinatLng,
      accuracy: 3.5,
      alamatDisplay: gardu.alamat,
    });
  };

  // Otomatis pilih gardu jika dioper dari scan barcode global (Semua Menu)
  useEffect(() => {
    if (preselectedGardu) {
      handleSelectGardu(preselectedGardu);
    }
  }, [preselectedGardu]);

  const handleBarcodeDetected = (code: string) => {
    // 1. Cari gardu berdasarkan barcode Kolom K / nama Kolom E pada unit aktif
    let match = findSubstationByBarcode(code, unitSubstations);
    // 2. Jika tidak ada di unit aktif, cari di seluruh gardu (lintas ULP)
    if (!match) {
      match = findSubstationByBarcode(code, substations);
    }

    if (match) {
      handleSelectGardu(match);
      setShowDropdown(false);
      setIsScannerOpen(false);
    } else {
      setSearchQuery(code);
      setShowDropdown(true);
      setIsScannerOpen(false);
    }
  };

  // Get GPS Location
  const fetchGpsCoordinates = () => {
    setIsGettingGps(true);
    setGpsError(null);

    if (!navigator.geolocation) {
      setGpsError('Geolocation tidak didukung oleh browser ini.');
      setIsGettingGps(false);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        setGpsLocation({
          lat: latitude,
          lng: longitude,
          accuracy: Math.round(accuracy),
          alamatDisplay: selectedGardu?.alamat || 'Lokasi Terdeteksi via GPS Perangkat',
        });
        setIsGettingGps(false);
      },
      (err) => {
        console.warn('Geolocation error:', err);
        if (selectedGardu) {
          setGpsLocation({
            lat: selectedGardu.koordinatLat,
            lng: selectedGardu.koordinatLng,
            accuracy: 5.0,
            alamatDisplay: `${selectedGardu.alamat} (Koordinat Gardu)`,
          });
          setGpsError('Menggunakan titik koordinat database gardu (Izin GPS perangkat terbatas).');
        } else {
          setGpsLocation({
            lat: -5.1264,
            lng: 120.1518,
            accuracy: 10,
            alamatDisplay: `${user.unit}, UP3 Bulukumba`,
          });
          setGpsError(`Gagal mendeteksi GPS langsung; menggunakan titik referensi ${user.unit}.`);
        }
        setIsGettingGps(false);
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  };

  // Deteksi Fasa Trafo: 1 Fasa vs 3 Fasa
  const originalGarduFasa: '3 Fasa' | '1 Fasa' = Boolean(
    (selectedGardu?.fasa || '').includes('1') || selectedGardu?.fasa === '1 Fasa'
  )
    ? '1 Fasa'
    : '3 Fasa';
  const activeFasa: '3 Fasa' | '1 Fasa' = selectedGardu ? trafoFasaInput : '3 Fasa';
  const isSinglePhase = activeFasa === '1 Fasa';

  // 1. Parse Nilai Beban Induk (Arus R, S, T, N tetap diinput aktif untuk 1 Fasa maupun 3 Fasa)
  const iR = parseFloat(arusR) || 0;
  const iS = parseFloat(arusS) || 0;
  const iT = parseFloat(arusT) || 0;
  const iN = parseFloat(arusN) || 0;

  const vLN = parseFloat(teganganLN) || 0;
  const vFF = parseFloat(teganganFF) || 0;

  // 2. Parse Nilai Beban Jurusan 1
  const iR_J1 = parseFloat(arusR_J1) || 0;
  const iS_J1 = parseFloat(arusS_J1) || 0;
  const iT_J1 = parseFloat(arusT_J1) || 0;
  const iN_J1 = parseFloat(arusN_J1) || 0;
  const vLN_J1 = parseFloat(teganganLN_J1) || 0;

  // 3. Parse Nilai Beban Jurusan 2
  const iR_J2 = parseFloat(arusR_J2) || 0;
  const iS_J2 = parseFloat(arusS_J2) || 0;
  const iT_J2 = parseFloat(arusT_J2) || 0;
  const iN_J2 = parseFloat(arusN_J2) || 0;
  const vLN_J2 = parseFloat(teganganLN_J2) || 0;

  // Kapasitas Trafo Terpasang (kVA) - disesuaikan dengan inputan lapangan
  const parsedInputKva = parseFloat(trafoKvaInput);
  const kapasitasTrafo =
    !isNaN(parsedInputKva) && parsedInputKva > 0
      ? parsedInputKva
      : selectedGardu?.kapasitasKva || 100;

  const isFasaModified = Boolean(selectedGardu && activeFasa !== originalGarduFasa);
  const isKvaModified = Boolean(
    selectedGardu &&
      ((!isNaN(parsedInputKva) &&
        parsedInputKva > 0 &&
        parsedInputKva !== selectedGardu.kapasitasKva) ||
        isFasaModified)
  );

  // Kalkulasi Beban Otomatis (Real-time) Sesuai Formula Resmi:
  // - Trafo 3 Fasa:
  //     % Beban = ( (r+s+t)/3 * (1.7231 * tegangan fasa-fasa) ) / (kapasitas trafo * 1000) * 100
  //     Total Beban kVA = ( (r+s+t)/3 * (1.7231 * tegangan fasa-fasa) ) / 1000
  // - Trafo 1 Fasa:
  //     % Beban = ( (r+s+t) * tegangan fasa netral ) / (kapasitas trafo * 1000) * 100
  //     Total Beban kVA = ( (r+s+t) * tegangan fasa netral ) / 1000
  let totalBebanKva = 0;
  let persenBeban = 0;
  let persenUnbalance = 0;

  const sumI = iR + iS + iT;

  if (isSinglePhase) {
    const effectiveVLN = vLN > 0 ? vLN : (sumI > 0 ? 230 : 0);
    totalBebanKva = Math.round(((sumI * effectiveVLN) / 1000) * 10) / 10;
    persenBeban = kapasitasTrafo > 0
      ? Math.min(999, Math.round(((sumI * effectiveVLN) / (kapasitasTrafo * 1000) * 100) * 10) / 10)
      : 0;
    persenUnbalance = 0;
  } else {
    const iAvg = sumI > 0 ? sumI / 3 : 0;
    const effectiveVFF = vFF > 0 ? vFF : (sumI > 0 ? 400 : 0);
    const dayaVa = iAvg * (1.7231 * effectiveVFF);
    totalBebanKva = Math.round((dayaVa / 1000) * 10) / 10;
    persenBeban = kapasitasTrafo > 0
      ? Math.min(999, Math.round((dayaVa / (kapasitasTrafo * 1000) * 100) * 10) / 10)
      : 0;
    const maxDev = iAvg > 0 ? Math.max(Math.abs(iR - iAvg), Math.abs(iS - iAvg), Math.abs(iT - iAvg)) : 0;
    persenUnbalance = iAvg > 0 ? Math.round((maxDev / iAvg) * 1000) / 10 : 0;
  }

  // Kalkulasi Beban Jurusan 1 & Jurusan 2 (Real-time)
  const sumI_J1 = iR_J1 + iS_J1 + iT_J1;
  const effectiveVLN_J1 = vLN_J1 > 0 ? vLN_J1 : (vLN > 0 ? vLN : (sumI_J1 > 0 ? 230 : 0));
  const totalBebanKva_J1 = isSinglePhase
    ? Math.round(((sumI_J1 * effectiveVLN_J1) / 1000) * 10) / 10
    : Math.round((((sumI_J1 / 3) * (1.7231 * (vFF > 0 ? vFF : 400))) / 1000) * 10) / 10;

  const sumI_J2 = iR_J2 + iS_J2 + iT_J2;
  const effectiveVLN_J2 = vLN_J2 > 0 ? vLN_J2 : (vLN > 0 ? vLN : (sumI_J2 > 0 ? 230 : 0));
  const totalBebanKva_J2 = isSinglePhase
    ? Math.round(((sumI_J2 * effectiveVLN_J2) / 1000) * 10) / 10
    : Math.round((((sumI_J2 / 3) * (1.7231 * (vFF > 0 ? vFF : 400))) / 1000) * 10) / 10;

  let statusBeban: 'Underload' | 'Normal' | 'Overload' = 'Normal';
  if (totalBebanKva === 0) statusBeban = 'Normal';
  else if (persenBeban > 80) statusBeban = 'Overload';
  else if (persenBeban < 40) statusBeban = 'Underload';

  const handlePhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'pengukuran' | 'panel' | 'gardu'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setProcessingPhoto(type);

    const reader = new FileReader();
    reader.onload = async (event) => {
      const rawDataUrl = event.target?.result as string;
      if (!rawDataUrl) {
        setProcessingPhoto(null);
        return;
      }

      const activeGps = gpsLocation || {
        lat: selectedGardu?.koordinatLat || -5.1264,
        lng: selectedGardu?.koordinatLng || 120.1518,
      };

      const garduInfo = selectedGardu
        ? { id: selectedGardu.id, nama: selectedGardu.nama, ulp: user.unit }
        : { id: 'GARDU-PLN', nama: searchQuery || user.unit, ulp: user.unit };

      const typeLabel =
        type === 'pengukuran'
          ? 'Bukti Pengukuran Arus & Tegangan'
          : type === 'panel'
          ? 'Foto Panel PHB-TR'
          : 'Foto Keseluruhan Gardu';

      const activePetugasName = namaPetugas.trim() || `${user.username} (${user.role})`;
      const activeUnitName = namaUnit.trim() || user.unit;

      try {
        const watermarked = await addWatermarkToImage(
          rawDataUrl,
          { ...garduInfo, ulp: activeUnitName },
          activeGps,
          typeLabel,
          currentTimestamp,
          activePetugasName
        );

        if (type === 'pengukuran') setFotoPengukuran(watermarked);
        else if (type === 'panel') setFotoPanel(watermarked);
        else setFotoGardu(watermarked);
      } catch (err) {
        console.error('Failed to watermark image:', err);
        if (type === 'pengukuran') setFotoPengukuran(rawDataUrl);
        else if (type === 'panel') setFotoPanel(rawDataUrl);
        else setFotoGardu(rawDataUrl);
      } finally {
        setProcessingPhoto(null);
      }
    };
    reader.readAsDataURL(file);
  };

  // Buka Popup Konfirmasi Simpan & Kirim saat tombol diklik (tanpa banner di atas halaman)
  const handleSubmitPengukuran = (e: React.FormEvent) => {
    e.preventDefault();

    const targetGardu = selectedGardu;
    if (!targetGardu) {
      setFormValidationError(
        'Silakan pilih nama gardu dari daftar atau scan barcode gardu terlebih dahulu sebelum menyimpan data.'
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Validasi Pengisian Foto Wajib: jika salah satu foto belum terisi, munculkan popup peringatan
    if (!fotoPengukuran || !fotoPanel || !fotoGardu) {
      setIsPhotoWarningModalOpen(true);
      return;
    }

    setFormValidationError(null);

    const activeGps = gpsLocation || {
      lat: targetGardu.koordinatLat,
      lng: targetGardu.koordinatLng,
      accuracy: 4.0,
      alamatDisplay: targetGardu.alamat,
    };

    const syncCfg = getSyncConfig();
    const finalUnit = namaUnit.trim() || user.unit || `ULP ${user.usid}`;
    const finalPetugas = namaPetugas.trim() || user.nama || `${user.username} (${user.role})`;

    const draft: PengukuranRecord = {
      id: `MEAS-${Date.now()}`,
      garduId: targetGardu.id,
      namaGardu: targetGardu.nama,
      garduInduk: targetGardu.garduInduk || '-',
      ulp: finalUnit,
      usid: user.usid,
      penyulang: targetGardu.penyulang,
      zonaProteksi: targetGardu.zonaProteksi || '-',
      segmen: targetGardu.segmen || '-',
      kapasitasKvaLama: targetGardu.kapasitasKva,
      kapasitasKva: kapasitasTrafo,
      fasaLama: originalGarduFasa,
      fasa: activeFasa,
      konstruksi: targetGardu.konstruksi,
      khususUmum: targetGardu.khususUmum || 'UMUM',
      tanggalWaktu: currentTimestamp,
      petugas: finalPetugas,
      koordinat: activeGps,
      // 1. BEBAN INDUK
      arusR: iR,
      arusS: iS,
      arusT: iT,
      arusN: iN,
      teganganLN: vLN,
      teganganRN: vLN,
      teganganSN: vLN,
      teganganTN: vLN,
      teganganFF: vFF,
      teganganRS: vFF,
      teganganST: vFF,
      teganganTR: vFF,

      // 2. BEBAN JURUSAN 1
      arusR_J1: iR_J1,
      arusS_J1: iS_J1,
      arusT_J1: iT_J1,
      arusN_J1: iN_J1,
      teganganLN_J1: vLN_J1,
      teganganRN_J1: vLN_J1,
      teganganSN_J1: vLN_J1,
      teganganTN_J1: vLN_J1,
      totalBebanKva_J1,

      // 3. BEBAN JURUSAN 2
      arusR_J2: iR_J2,
      arusS_J2: iS_J2,
      arusT_J2: iT_J2,
      arusN_J2: iN_J2,
      teganganLN_J2: vLN_J2,
      teganganRN_J2: vLN_J2,
      teganganSN_J2: vLN_J2,
      teganganTN_J2: vLN_J2,
      totalBebanKva_J2,

      // ANALISIS BEBAN
      totalBebanKva,
      persenBeban,
      persenUnbalance,
      statusBeban,
      fotoPengukuranUrl: fotoPengukuran || undefined,
      fotoPanelUrl: fotoPanel || undefined,
      fotoKeseluruhanUrl: fotoGardu || undefined,
      catatan: catatan.trim() || undefined,
      syncedToSpreadsheet: false,
      syncedToDrive: false,
      syncPending: true,
      isOfflineRecord: !isOnline,
      driveFolderId: syncCfg.googleDriveFolder,
    };

    setPendingRecordDraft(draft);
    setPopupSyncResult(null);
    setPopupErrorMsg(null);
    setPopupProgressText('');
    setPopupStage('confirm');
    setIsSavePopupOpen(true);
  };

  // Eksekusi penyimpanan lokal + pengiriman langsung ke Google Spreadsheet Aktif & Folder Drive ULP
  const handleConfirmPopupSend = async () => {
    if (!pendingRecordDraft) return;

    if (!isOnline) {
      setPopupStage('sending');
      setPopupErrorMsg(null);
      setPopupProgressText('Menyimpan rekaman pengukuran ke memori...');
      const offlineRec: PengukuranRecord = {
        ...pendingRecordDraft,
        syncedToSpreadsheet: false,
        syncedToDrive: false,
        syncPending: true,
        isOfflineRecord: true,
      };
      savePengukuranRecord(offlineRec);
      setUlpHistoryRecords((prev) => [offlineRec, ...prev]);
      setPendingRecordDraft(offlineRec);
      if (onRecordSaved) onRecordSaved(offlineRec);

      if (isKvaModified && selectedGardu) {
        submitPendingKvaApproval({
          usid: user.usid,
          ulp: pendingRecordDraft.ulp,
          garduId: selectedGardu.id,
          namaGardu: selectedGardu.nama,
          originalKva: selectedGardu.kapasitasKva,
          proposedKva: kapasitasTrafo,
          originalFasa: originalGarduFasa,
          proposedFasa: activeFasa,
          record: offlineRec,
          petugas: pendingRecordDraft.petugas,
          alasan: `Penyesuaian data trafo di lapangan: Kapasitas ${selectedGardu.kapasitasKva} kVA ➜ ${kapasitasTrafo} kVA, Fasa ${originalGarduFasa} ➜ ${activeFasa}.`,
          syncedToPerubahanData: false,
        }).catch(() => {});
      }

      setPopupSyncResult({
        success: true,
        sheetName: ulpSheetTarget.sheetName,
        sheetGid: ulpSheetTarget.gid,
        sheetUrl: ulpSheetTarget.spreadsheetEditUrl,
        rowNumber: 0,
        ulpDriveFolderName: ulpSheetTarget.driveFolderName,
        ulpDriveFolderUrl: ulpSheetTarget.driveFolderUrl,
        uploadedPhotosCount: 0,
        photoLinks: {},
        message: `Mode Offline Aktif: Data tersimpan di memori perangkat dan siap dikirim ke Sheet "${ulpSheetTarget.sheetName}"${
          isKvaModified ? ` serta Sheet "${PERUBAHAN_DATA_SHEET_NAME}"` : ''
        } saat sinyal tersedia.`,
      });
      setPopupStage('success');
      return;
    }

    // Bila online namun akun Google belum terhubung, minta login Google langsung dari user click handler
    if (!isGoogleConnected) {
      setPopupProgressText('Menghubungkan akun Google Workspace...');
      try {
        const signResult = await googleSignIn();
        if (!signResult?.accessToken) {
          setPopupErrorMsg('Akun Google belum terhubung. Silakan login ke Google untuk menyimpan ke Spreadsheet & Drive.');
          setPopupStage('confirm');
          return;
        }
      } catch (signErr: any) {
        const isClosed = signErr?.code === 'auth/popup-closed-by-user';
        setPopupErrorMsg(
          isClosed
            ? 'Jendela Google Sign-In ditutup. Silakan klik tombol "Masuk dengan Google" pada kartu di atas terlebih dahulu.'
            : (signErr?.message || 'Gagal login Google Workspace. Silakan coba kembali.')
        );
        setPopupStage('confirm');
        return;
      }
    }

    setPopupStage('sending');
    setPopupErrorMsg(null);
    setPopupProgressText(
      isKvaModified
        ? `Mengirim Data Pengukuran ke Sheet "${ulpSheetTarget.sheetName}" & Perubahan kVA ke Sheet "${PERUBAHAN_DATA_SHEET_NAME}"...`
        : 'Mengirim ke Google Spreadsheet & Google Drive (Batas waktu: 20 detik)...'
    );

    try {
      // 1. SELALU kirim Data Pengukuran Beban Gardu + Foto ke Sheet Masing-Masing Unit (40 Kolom)
      const wsResult = await withTimeout(
        syncPengukuranToActiveGoogleWorkspace(
          pendingRecordDraft,
          (stepMsg) => setPopupProgressText(stepMsg)
        ),
        20000,
        'Waktu upload melebihi batas waktu (Timeout 20 detik). Koneksi sinyal lemah.'
      );

      // 2. Bila terdapat perubahan data kVA trafo, kirim juga ke Sheet "PERUBAHAN DATA" (gid=142543718)
      // (Hanya Timestamp, Identitas Gardu Distribusi sesuai MASTER_GARDU, & Koordinat Lokasi GPS)
      let perubahanRowNumber: number | undefined;
      let perubahanSheetUrl: string | undefined;
      if (isKvaModified && selectedGardu) {
        try {
          setPopupProgressText(
            `Menyimpan perubahan kVA (${selectedGardu.kapasitasKva} ➜ ${kapasitasTrafo} kVA) ke Sheet "${PERUBAHAN_DATA_SHEET_NAME}" (gid=${PERUBAHAN_DATA_SHEET_GID})...`
          );
          const perubahanRes = await withTimeout(
            syncPerubahanDataToGoogleWorkspace(
              pendingRecordDraft,
              (stepMsg) => setPopupProgressText(stepMsg)
            ),
            15000,
            'Timeout menulis ke Sheet PERUBAHAN DATA.'
          );
          perubahanRowNumber = perubahanRes.rowNumber;
          perubahanSheetUrl = perubahanRes.sheetUrl || PERUBAHAN_DATA_EDIT_URL;
        } catch (perubahanErr) {
          console.warn('Sync PERUBAHAN DATA warning:', perubahanErr);
        }

        const updatedSubs = updateSubstationKvaInStorage(selectedGardu.id, kapasitasTrafo);
        if (updatedSubs.length > 0 && onSubstationsUpdated) {
          onSubstationsUpdated(updatedSubs);
        }

        await submitPendingKvaApproval({
          usid: user.usid,
          ulp: pendingRecordDraft.ulp,
          garduId: selectedGardu.id,
          namaGardu: selectedGardu.nama,
          originalKva: selectedGardu.kapasitasKva,
          proposedKva: kapasitasTrafo,
          originalFasa: originalGarduFasa,
          proposedFasa: activeFasa,
          record: {
            ...pendingRecordDraft,
            syncedToSpreadsheet: true,
            syncedToDrive: true,
            syncPending: false,
          },
          petugas: pendingRecordDraft.petugas,
          alasan: `Penyesuaian data trafo di lapangan: Kapasitas ${selectedGardu.kapasitasKva} kVA ➜ ${kapasitasTrafo} kVA, Fasa ${originalGarduFasa} ➜ ${activeFasa}.`,
          syncedToPerubahanData: Boolean(perubahanRowNumber),
          perubahanDataRowNumber: perubahanRowNumber,
          unitSheetRowNumber: wsResult.rowNumber,
        }).catch(() => {});
      }

      const syncedRec: PengukuranRecord = {
        ...pendingRecordDraft,
        syncedToSpreadsheet: true,
        syncedToDrive: true,
        syncPending: false,
        isOfflineRecord: false,
      };

      const finalSyncResult: WorkspaceSyncResult =
        isKvaModified && selectedGardu
          ? {
              ...wsResult,
              perubahanDataSheetName: PERUBAHAN_DATA_SHEET_NAME,
              perubahanDataSheetGid: PERUBAHAN_DATA_SHEET_GID,
              perubahanDataSheetUrl: perubahanSheetUrl || PERUBAHAN_DATA_EDIT_URL,
              perubahanDataRowNumber: perubahanRowNumber,
              message: `Berhasil! Data Pengukuran masuk ke Sheet "${wsResult.sheetName}" (Baris #${wsResult.rowNumber}) & Data Perubahan kVA (${selectedGardu.kapasitasKva} kVA ➜ ${kapasitasTrafo} kVA) masuk ke Sheet "${PERUBAHAN_DATA_SHEET_NAME}" (gid=${PERUBAHAN_DATA_SHEET_GID}${
                perubahanRowNumber ? `, Baris #${perubahanRowNumber}` : ''
              })!`,
            }
          : wsResult;

      savePengukuranRecord(syncedRec);
      setUlpHistoryRecords((prev) => [syncedRec, ...prev]);
      await syncRecordToGoogleSpreadsheet(syncedRec, 'PENGUKURAN', true);

      setPendingRecordDraft(syncedRec);
      setPopupSyncResult(finalSyncResult);
      if (onRecordSaved) onRecordSaved(syncedRec);
      setPopupStage('success');
    } catch (err: any) {
      const isTimeout =
        err?.isTimeout ||
        err?.name === 'TimeoutError' ||
        (typeof err?.message === 'string' && err.message.toLowerCase().includes('timeout'));

      // Otomatis simpan ke antrean lokal ("Upload data") agar data aman dan siap disinkronkan ulang
      const queuedRec: PengukuranRecord = {
        ...pendingRecordDraft,
        syncedToSpreadsheet: false,
        syncedToDrive: false,
        syncPending: true,
        isOfflineRecord: true,
      };
      savePengukuranRecord(queuedRec);
      setUlpHistoryRecords((prev) => [queuedRec, ...prev]);
      await syncRecordToGoogleSpreadsheet(queuedRec, 'PENGUKURAN', true);
      if (onRecordSaved) onRecordSaved(queuedRec);

      if (isTimeout) {
        setPendingRecordDraft(queuedRec);
        setPopupSyncResult({
          success: false,
          sheetName: ulpSheetTarget.sheetName,
          sheetGid: ulpSheetTarget.gid,
          sheetUrl: ulpSheetTarget.spreadsheetEditUrl,
          rowNumber: 0,
          ulpDriveFolderName: ulpSheetTarget.driveFolderName,
          ulpDriveFolderUrl: ulpSheetTarget.driveFolderUrl,
          uploadedPhotosCount: 0,
          photoLinks: {},
          message: `Waktu upload melebihi batas (Timeout 20 detik). Data pengukuran gardu ${queuedRec.garduId} otomatis masuk ke menu "Upload data" untuk dilakukan sinkron ulang saat sinyal stabil.`,
        });
        setPopupStage('success');
        return;
      }

      setPopupErrorMsg(
        err?.message || 'Gagal mengirim ke Google Spreadsheet. Data otomatis tersimpan di menu "Upload data".'
      );
      setPopupStage('error');
    }
  };

  const handleSaveLocalOnly = async () => {
    if (!pendingRecordDraft) return;
    savePengukuranRecord(pendingRecordDraft);
    setUlpHistoryRecords((prev) => [pendingRecordDraft, ...prev]);
    await syncRecordToGoogleSpreadsheet(pendingRecordDraft, 'PENGUKURAN', isOnline);
    if (onRecordSaved) onRecordSaved(pendingRecordDraft);
    setPopupSyncResult({
      success: true,
      sheetName: ulpSheetTarget.sheetName,
      sheetGid: ulpSheetTarget.gid,
      sheetUrl: ulpSheetTarget.spreadsheetEditUrl,
      rowNumber: 0,
      ulpDriveFolderName: ulpSheetTarget.driveFolderName,
      ulpDriveFolderUrl: ulpSheetTarget.driveFolderUrl,
      uploadedPhotosCount: 0,
      photoLinks: {},
      message: `Data tersimpan ke Workbook lokal. Hubungkan akun Google kapan saja untuk sinkronisasi otomatis ke Sheet "${ulpSheetTarget.sheetName}".`,
    });
    setPopupStage('success');
  };

  const handleResetForm = () => {
    setIsSavePopupOpen(false);
    setPendingRecordDraft(null);
    setPopupSyncResult(null);
    setPopupErrorMsg(null);
    setSelectedGardu(null);
    setSearchQuery('');
    setGpsLocation(null);
    setFotoPengukuran(null);
    setFotoPanel(null);
    setFotoGardu(null);
    setCatatan('');
    setNamaPetugas('');
    // Kembalikan seluruh kolom hasil pengukuran ke angka 0 hingga nama gardu baru dipilih
    resetMeasurementFieldsToZero();
  };

  return (
    <div className="space-y-4 pb-20">
      {/* Page Kicker & Header */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="text-[10px] text-amber-600 dark:text-amber-400 font-extrabold uppercase tracking-wider">
              PT PLN (Persero) UP3 BULUKUMBA · UID SULSELRABAR
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Pengukuran Beban Gardu {user.unit}
            </h2>
          </div>
          <div className="text-left sm:text-right text-[11px] text-slate-500 dark:text-slate-400 font-mono">
            <div className="font-bold text-sky-700 dark:text-sky-300">{user.unit}</div>
            <div className="text-slate-700 dark:text-slate-300 font-semibold">{currentTimestamp}</div>
          </div>
        </div>
      </div>

      {/* Officer & Target Sheet Info (Clean UI, Google Login is already authenticated on Login Page) */}
      <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-2.5 px-3.5 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          <span>
            Target: Sheet <strong className="font-mono text-emerald-700 dark:text-emerald-400">{ulpSheetTarget.sheetName}</strong> (gid={ulpSheetTarget.gid})
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          <a
            href={ulpSheetTarget.driveFolderUrl}
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-slate-900 dark:hover:text-slate-200"
          >
            Folder: {ulpSheetTarget.driveFolderName}
          </a>
        </div>
      </div>

      {/* Validation Error Banner (replaces browser alert) */}
      {formValidationError && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{formValidationError}</span>
        </div>
      )}

      {/* Main Form */}
      <form onSubmit={handleSubmitPengukuran} className="space-y-4">
        {/* SECTION 1: SEARCH BAR DILENGKAPI LOGO BARCODE & TOMBOL GPS */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                MASUKAN NAMA GARDU ATAU SCAN BARCODE
              </label>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Status Tersinkron Otomatis Saat Login */}
              <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800">
                <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                <span>Tersinkron Otomatis Saat Login</span>
              </span>

              {/* Tombol Refresh Sheet Manual sebagai Opsi Tambahan */}
              <button
                type="button"
                onClick={handleQuickRefreshSheet}
                disabled={isRefreshingSheet}
                title="Tarik ulang data terbaru dari Google Spreadsheet jika terdapat perubahan live"
                className="text-[11px] font-bold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-sky-600 dark:text-sky-400 ${isRefreshingSheet ? 'animate-spin' : ''}`} />
                <span>{isRefreshingSheet ? 'Refreshing...' : 'Refresh Sheet'}</span>
              </button>
            </div>
          </div>

          {/* Refresh Notification Toast Banner */}
          {refreshToast && (
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{refreshToast}</span>
            </div>
          )}

          {/* Search Input with Integrated Dropdown Toggle & Barcode Scanner Icon */}
          <div className="relative">
            <div className="relative flex items-center">
              <input
                type="text"
                value={searchQuery}
                onClick={() => setShowDropdown(true)}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  setShowDropdown(true);
                  if (
                    selectedGardu &&
                    val.trim() !== `${selectedGardu.id} - ${selectedGardu.nama}`
                  ) {
                    setSelectedGardu(null);
                    resetMeasurementFieldsToZero();
                  }
                }}
                onFocus={() => setShowDropdown(true)}
                placeholder={`Cari dari ${unitSubstations.length} gardu ${ulpInfo.label} ${ulpInfo.prefix ? `(${ulpInfo.prefix})` : ''}...`}
                className="w-full pl-9 pr-24 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 font-medium text-slate-900 dark:text-slate-100"
              />
              <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />

              <div className="absolute right-1.5 top-1.5 bottom-1.5 flex items-center gap-1">
                {/* Tombol Toggle Buka/Tutup Daftar Gardu */}
                <button
                  type="button"
                  onClick={() => setShowDropdown((prev) => !prev)}
                  title={showDropdown ? 'Tutup Daftar Gardu' : 'Buka Daftar Gardu'}
                  className="px-2 h-full bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-xl border border-slate-200 dark:border-slate-600 flex items-center justify-center transition-all cursor-pointer"
                >
                  {showDropdown ? (
                    <ChevronUp className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </button>

                {/* Barcode Camera Scanner Icon Button */}
                <button
                  type="button"
                  onClick={() => setIsScannerOpen(true)}
                  title="Buka Kamera Scan Barcode"
                  className="px-2.5 h-full bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900 text-sky-700 dark:text-sky-300 rounded-xl border border-sky-200 dark:border-sky-800 flex items-center justify-center transition-all active:scale-95 group cursor-pointer"
                >
                  <QrCode className="w-5 h-5 group-hover:scale-110 transition-transform text-sky-600 dark:text-sky-400" />
                </button>
              </div>
            </div>

            {/* Autocomplete Dropdown - Selalu muncul saat input difokuskan / diklik */}
            {showDropdown && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700/60 animate-in fade-in slide-in-from-top-2">
                {/* Header Dropdown dengan Info Kolom Sheet MASTER_GARDU */}
                <div className="p-2.5 bg-slate-50 dark:bg-slate-850 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 sticky top-0 z-10">
                  <span className="font-bold flex items-center gap-1.5 text-sky-700 dark:text-sky-300">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    {ulpInfo.label}: {filteredSubstations.length} Gardu {ulpInfo.prefix ? `(${ulpInfo.prefix})` : ''}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400 hidden sm:inline">
                    USID: {user.usid}
                  </span>
                </div>

                {filteredSubstations.length > 0 ? (
                  filteredSubstations.map((gardu) => (
                    <button
                      key={gardu.id}
                      type="button"
                      onClick={() => handleSelectGardu(gardu)}
                      className="w-full p-2.5 text-left hover:bg-sky-50 dark:hover:bg-slate-700/70 transition-colors flex items-center justify-between group cursor-pointer"
                    >
                      <div className="pr-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-sky-700 dark:text-sky-400 bg-sky-50 dark:bg-sky-950 px-1.5 py-0.5 rounded border border-sky-200 dark:border-sky-850">
                            {gardu.id}
                          </span>
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100 group-hover:text-sky-700 dark:group-hover:text-sky-400 transition-colors">
                            {gardu.nama}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                          <span>{gardu.penyulang}</span>
                          <span>&bull;</span>
                          <span>{gardu.alamat}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0 flex flex-col items-end gap-0.5">
                        <span className="font-mono font-black text-xs px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                          {gardu.kapasitasKva} kVA
                        </span>
                        <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                          {gardu.fasa}
                        </span>
                      </div>
                    </button>
                  ))
                ) : (
                  <div className="p-4 text-center space-y-2">
                    <p className="text-xs text-slate-500">
                      Tidak ditemukan gardu yang cocok dengan &quot;{searchQuery}&quot; untuk {user.unit}.
                    </p>
                    <button
                      type="button"
                      onClick={() => setIsMasterModalOpen(true)}
                      className="text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline flex items-center justify-center gap-1 mx-auto"
                    >
                      <Table className="w-3.5 h-3.5" />
                      <span>Impor data dari sheet MASTER_GARDU</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Selected Substation Preview Card */}
          {selectedGardu && (
            <div className="p-3 bg-gradient-to-r from-sky-50 to-indigo-50/40 dark:from-sky-950/40 dark:to-slate-800/80 rounded-xl border border-sky-200 dark:border-sky-850 space-y-2">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-extrabold text-white bg-sky-700 px-2 py-0.5 rounded-md">
                      {selectedGardu.id}
                    </span>
                    <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                      {selectedGardu.nama}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                    {selectedGardu.alamat}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-sm font-black text-sky-800 dark:text-sky-300">
                    {selectedGardu.kapasitasKva} kVA
                  </span>
                  <div className="text-[10px] text-slate-500">{selectedGardu.konstruksi}</div>
                </div>
              </div>

              <div className="pt-2 border-t border-sky-100 dark:border-sky-900 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                {selectedGardu.garduInduk && (
                  <span>GI: <strong>{selectedGardu.garduInduk}</strong></span>
                )}
                <span>Penyulang: <strong>{selectedGardu.penyulang}</strong></span>
                {selectedGardu.zonaProteksi && (
                  <span>Zona Proteksi: <strong>{selectedGardu.zonaProteksi}</strong></span>
                )}
                {selectedGardu.segmen && (
                  <span>Segment: <strong>{selectedGardu.segmen}</strong></span>
                )}
                <span>Fasa: <strong>{selectedGardu.fasa}</strong></span>
                <span>Jenis: <strong>{selectedGardu.khususUmum || 'UMUM'}</strong></span>
              </div>
            </div>
          )}

          {/* GPS Coordinate Button & Coordinates Display */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
            <button
              type="button"
              onClick={fetchGpsCoordinates}
              disabled={isGettingGps}
              className="min-h-[44px] px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors border border-slate-200 dark:border-slate-700 active:scale-[0.98]"
            >
              <MapPin className={`w-4 h-4 text-rose-500 ${isGettingGps ? 'animate-bounce' : ''}`} />
              <span>{isGettingGps ? 'Mendeteksi Titik Koordinat GPS...' : 'Ambil Titik Koordinat Lokasi'}</span>
            </button>

            {gpsLocation && (
              <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/80 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between sm:justify-start gap-2 font-mono">
                <span className="text-emerald-600 dark:text-emerald-400 font-bold">GPS AKTIF:</span>
                <span>
                  {gpsLocation.lat.toFixed(6)}, {gpsLocation.lng.toFixed(6)}
                </span>
                {gpsLocation.accuracy && (
                  <span className="text-slate-400 text-[10px]">
                    (&plusmn;{gpsLocation.accuracy}m)
                  </span>
                )}
              </div>
            )}
          </div>

          {gpsError && (
            <div className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{gpsError}</span>
            </div>
          )}
        </div>

        {/* SECTION 2: INPUT HASIL PENGUKURAN ARUS & TEGANGAN */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-amber-500" />
              Input Hasil Pengukuran Beban Listrik
            </label>
            <div className="flex items-center gap-2">
              {selectedGardu && (
                <button
                  type="button"
                  onClick={resetMeasurementFieldsToZero}
                  className="text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 flex items-center gap-1 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Kosongkan Kolom</span>
                </button>
              )}
            </div>
          </div>

          {/* Info Status Pengukuran Terakhir Sesuai Gardu */}
          {selectedGardu && lastGarduRecordInfo && (
            <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-300 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-2.5">
              <History className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-bold flex flex-wrap items-center gap-1.5">
                  <span>Data Pengukuran Terakhir Dimuat ({selectedGardu.id} - {selectedGardu.nama})</span>
                  <span className="font-mono text-[10px] px-1.5 py-0.2 bg-sky-200/80 dark:bg-sky-900 text-sky-800 dark:text-sky-200 rounded font-normal">
                    {lastGarduRecordInfo.tanggalWaktu}
                  </span>
                </div>
                <div className="text-[11px] text-sky-700 dark:text-sky-300">
                  Seluruh kolom input di bawah telah terisi otomatis sesuai histori pengukuran terakhir. Anda dapat langsung mengedit nilai arus/tegangan untuk mencatat hasil ukur baru (selalu tersimpan ke baris baru spreadsheet).
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* KOLOM KAPASITAS TRAFO (kVA) SEBELUM INPUT BEBAN */}
          {/* Default sesuai spreadsheet sumber, dapat diubah sesuai kondisi fisik di lapangan */}
          {/* Bila nilai diubah, wajib dikirim ke Supervisor untuk approval sebelum masuk Spreadsheet */}
          {/* ========================================================================= */}
          <div className="p-3.5 bg-gradient-to-r from-sky-50 to-indigo-50/60 dark:from-slate-850 dark:to-slate-800 rounded-2xl border border-sky-300 dark:border-sky-800/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-sky-600 text-white font-black text-xs flex items-center justify-center">
                  ⚡
                </span>
                <div>
                  <span className="text-xs font-bold text-sky-950 dark:text-sky-100 uppercase tracking-wide block">
                    Kapasitas (kVA) &amp; Fasa Trafo Distribusi
                  </span>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    Default sesuai MASTER_GARDU ({selectedGardu?.kapasitasKva || 100} kVA · {originalGarduFasa}). Sesuaikan bila fisik lapangan berbeda.
                  </span>
                </div>
              </div>
              {selectedGardu && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300 font-bold border border-sky-200 dark:border-sky-800">
                  Data Lama: {selectedGardu.kapasitasKva} kVA · {originalGarduFasa}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Kapasitas Trafo Baru (kVA) *
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="any"
                    min="5"
                    max="5000"
                    value={trafoKvaInput}
                    onChange={(e) => {
                      setTrafoKvaInput(e.target.value);
                      userEditedMeasurementsRef.current = true;
                    }}
                    placeholder={String(selectedGardu?.kapasitasKva || 100)}
                    className="w-full px-3 py-2 text-sm font-black font-mono bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500 text-slate-900 dark:text-slate-100"
                  />
                  <span className="absolute right-3 top-2.5 text-xs font-bold text-slate-400 pointer-events-none">
                    kVA
                  </span>
                </div>
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Fasa Trafo Baru *
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['3 Fasa', '1 Fasa'] as const).map((fasaOpt) => (
                    <button
                      key={fasaOpt}
                      type="button"
                      onClick={() => {
                        setTrafoFasaInput(fasaOpt);
                        userEditedMeasurementsRef.current = true;
                      }}
                      className={`py-2 px-2 text-xs font-bold rounded-xl font-mono transition-all cursor-pointer border ${
                        activeFasa === fasaOpt
                          ? 'bg-sky-600 text-white border-sky-700 shadow-xs'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-sky-200 dark:border-sky-800 hover:bg-sky-50'
                      }`}
                    >
                      {fasaOpt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-5">
                <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Pilihan Cepat Daya Standar PLN (kVA):
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[25, 50, 100, 160, 200, 250, 315, 400, 630].map((kva) => (
                    <button
                      key={kva}
                      type="button"
                      onClick={() => {
                        setTrafoKvaInput(String(kva));
                        userEditedMeasurementsRef.current = true;
                      }}
                      className={`px-2.5 py-1 text-xs font-bold rounded-lg font-mono transition-all cursor-pointer border ${
                        String(kapasitasTrafo) === String(kva)
                          ? 'bg-sky-600 text-white border-sky-700 shadow-xs'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-slate-700'
                      }`}
                    >
                      {kva}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Peringatan & Info Sinkronisasi bila Kapasitas kVA atau Fasa Trafo diubah */}
            {isKvaModified && (
              <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-xl text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2 animate-in fade-in">
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-bold">
                    Perubahan Data Trafo: Kapasitas ({selectedGardu?.kapasitasKva} kVA ➜ {kapasitasTrafo} kVA) · Fasa ({originalGarduFasa} ➜ {activeFasa})
                  </div>
                  <div className="text-[11px] text-amber-800 dark:text-amber-300">
                    Data pengukuran tetap masuk ke <strong>Sheet Unit ({activeUlpSheetName})</strong>, dan data perubahan Trafo (Kapasitas Lama/Baru &amp; Fasa Lama/Baru) otomatis dicatat ke <strong>Sheet &ldquo;{PERUBAHAN_DATA_SHEET_NAME}&rdquo; (gid={PERUBAHAN_DATA_SHEET_GID})</strong>.
                  </div>
                </div>
              </div>
            )}
          </div>


          {/* ========================================================================= */}
          {/* BAGIAN 1: PENGUKURAN BEBAN INDUK (PANGKAL TRAFO) */}
          {/* ========================================================================= */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/80 rounded-2xl border border-sky-200 dark:border-sky-900/60 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-sky-600 text-white font-black text-xs flex items-center justify-center">
                  1
                </span>
                <span className="text-xs font-bold text-sky-950 dark:text-sky-200 uppercase tracking-wide">
                  Beban Induk (Pangkal Trafo)
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${
                  isSinglePhase
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                    : 'bg-sky-100 text-sky-800 dark:bg-sky-950/80 dark:text-sky-300 border-sky-300 dark:border-sky-700'
                }`}>
                  {isSinglePhase ? 'Trafo 1 Fasa (230V)' : 'Trafo 3 Fasa (380/400V)'}
                </span>
              </div>
            </div>

            {/* 1.1 Arus Fasa Induk R, S, T, N (Ampere) */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Arus Induk (Ampere)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                    Arus R (A)
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={arusR}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setArusR(e.target.value);
                    }}
                    className="w-full mt-1 px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                </div>

                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                    Arus S (A)
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={arusS}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setArusS(e.target.value);
                    }}
                    className="w-full mt-1 px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                </div>

                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    Arus T (A)
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={arusT}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setArusT(e.target.value);
                    }}
                    className="w-full mt-1 px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                </div>

                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-sky-600 dark:text-sky-400">
                    Netral N (A)
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={arusN}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setArusN(e.target.value);
                    }}
                    className="w-full mt-1 px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                </div>
              </div>
            </div>

            {/* 1.2 Tegangan Induk (Hanya 1 Kolom Hasil Tertinggi) */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                <span>Tegangan Induk (Hanya 1 Kolom Pengisian Tertinggi)</span>
                <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                  Input Nominal Pengukuran Tertinggi
                </span>
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                    <span>V Fasa - Netral Tertinggi (V_LN)</span>
                    <span className="text-[10px] text-slate-400 font-normal">Nominal 220-230 V</span>
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={teganganLN}
                    placeholder="230"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setTeganganLN(e.target.value);
                    }}
                    className="w-full mt-1 px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                </div>

                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-sky-700 dark:text-sky-300 flex items-center justify-between">
                    <span>V Fasa - Fasa Tertinggi (V_LL)</span>
                    <span className="text-[10px] text-slate-400 font-normal">Nominal 380-400 V</span>
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={teganganFF}
                    placeholder={isSinglePhase ? '400 (Opsional)' : '400'}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setTeganganFF(e.target.value);
                    }}
                    className="w-full mt-1 px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* ========================================================================= */}
          {/* BAGIAN 2: PENGUKURAN BEBAN JURUSAN 1 */}
          {/* ========================================================================= */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/80 rounded-2xl border border-emerald-200 dark:border-emerald-900/60 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white font-black text-xs flex items-center justify-center">
                  2
                </span>
                <span className="text-xs font-bold text-emerald-950 dark:text-emerald-200 uppercase tracking-wide">
                  Beban Jurusan 1
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-mono font-extrabold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                  Subtotal: {totalBebanKva_J1} kVA
                </span>
              </div>
            </div>

            {/* 2.1 Arus Jurusan 1 (Ampere) */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Arus Jurusan 1 (Ampere)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                    J1 - Arus R (A)
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={arusR_J1}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setArusR_J1(e.target.value);
                    }}
                    className="w-full mt-1 px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                    J1 - Arus S (A)
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={arusS_J1}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setArusS_J1(e.target.value);
                    }}
                    className="w-full mt-1 px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    J1 - Arus T (A)
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={arusT_J1}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setArusT_J1(e.target.value);
                    }}
                    className="w-full mt-1 px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-sky-600 dark:text-sky-400">
                    J1 - Netral N (A)
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={arusN_J1}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setArusN_J1(e.target.value);
                    }}
                    className="w-full mt-1 px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              </div>
            </div>

            {/* 2.2 Tegangan Fasa - Netral Jurusan 1 (Hanya 1 Kolom Pengisian Tertinggi) */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                <span>Tegangan Jurusan 1 (Hanya 1 Kolom Pengisian Tertinggi)</span>
                <span className="text-[10px] text-slate-400">Nominal 220-230 V</span>
              </span>
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  J1 - V Fasa - Netral Tertinggi (V_LN)
                </div>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={teganganLN_J1}
                  placeholder="230"
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    userEditedMeasurementsRef.current = true;
                    setTeganganLN_J1(e.target.value);
                  }}
                  className="w-full mt-1 px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>
            </div>
          </div>

          {/* ========================================================================= */}
          {/* BAGIAN 3: PENGUKURAN BEBAN JURUSAN 2 */}
          {/* ========================================================================= */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/80 rounded-2xl border border-indigo-200 dark:border-indigo-900/60 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white font-black text-xs flex items-center justify-center">
                  3
                </span>
                <span className="text-xs font-bold text-indigo-950 dark:text-indigo-200 uppercase tracking-wide">
                  Beban Jurusan 2
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-mono font-extrabold px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700">
                  Subtotal: {totalBebanKva_J2} kVA
                </span>
              </div>
            </div>

            {/* 3.1 Arus Jurusan 2 (Ampere) */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Arus Jurusan 2 (Ampere)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                    J2 - Arus R (A)
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={arusR_J2}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setArusR_J2(e.target.value);
                    }}
                    className="w-full mt-1 px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>

                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                    J2 - Arus S (A)
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={arusS_J2}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setArusS_J2(e.target.value);
                    }}
                    className="w-full mt-1 px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>

                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    J2 - Arus T (A)
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={arusT_J2}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setArusT_J2(e.target.value);
                    }}
                    className="w-full mt-1 px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>

                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                  <div className="text-[11px] font-bold text-sky-600 dark:text-sky-400">
                    J2 - Netral N (A)
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={arusN_J2}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      userEditedMeasurementsRef.current = true;
                      setArusN_J2(e.target.value);
                    }}
                    className="w-full mt-1 px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>
            </div>

            {/* 3.2 Tegangan Fasa - Netral Jurusan 2 (Hanya 1 Kolom Pengisian Tertinggi) */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                <span>Tegangan Jurusan 2 (Hanya 1 Kolom Pengisian Tertinggi)</span>
                <span className="text-[10px] text-slate-400">Nominal 220-230 V</span>
              </span>
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                  J2 - V Fasa - Netral Tertinggi (V_LN)
                </div>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={teganganLN_J2}
                  placeholder="230"
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    userEditedMeasurementsRef.current = true;
                    setTeganganLN_J2(e.target.value);
                  }}
                  className="w-full mt-1 px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* ========================================================================= */}
          {/* KALKULASI BEBAN OTOMATIS (REAL-TIME) SESUAI 1 FASA / 3 FASA */}
          {/* ========================================================================= */}
          <div className="p-4 bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950 text-white rounded-2xl border border-slate-700 shadow-md space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <div className="text-xs text-amber-300 font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Kalkulasi Beban Otomatis (Real-time)</span>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white/10 text-slate-200">
                Kapasitas: {kapasitasTrafo} kVA · {isSinglePhase ? '1 Fasa' : '3 Fasa'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2 bg-white/5 rounded-xl border border-white/10">
                <div className="text-[10px] text-slate-400 font-medium">Total Beban Trafo</div>
                <div className="text-base sm:text-lg font-black font-mono text-white mt-0.5">
                  {totalBebanKva} <span className="text-xs font-normal">kVA</span>
                </div>
              </div>

              <div className="p-2 bg-white/5 rounded-xl border border-white/10">
                <div className="text-[10px] text-slate-400 font-medium">Persen Beban</div>
                <div
                  className={`text-base sm:text-lg font-black font-mono mt-0.5 ${
                    statusBeban === 'Overload'
                      ? 'text-rose-400'
                      : statusBeban === 'Underload'
                      ? 'text-sky-300'
                      : 'text-emerald-400'
                  }`}
                >
                  {persenBeban}%
                </div>
                <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mt-0.5">
                  ({statusBeban})
                </div>
              </div>

              <div className="p-2 bg-white/5 rounded-xl border border-white/10">
                <div className="text-[10px] text-slate-400 font-medium">Unbalance Beban</div>
                <div className="text-base sm:text-lg font-black font-mono text-amber-300 mt-0.5">
                  {isSinglePhase ? '0%' : `${persenUnbalance}%`}
                </div>
                <div className="text-[9px] text-slate-400 mt-0.5">
                  {isSinglePhase ? 'Fasa Tunggal' : 'Antarfasa'}
                </div>
              </div>
            </div>

            {/* Rincian Beban Per Jurusan */}
            <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 font-mono">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-sky-400"></span>
                <span>Induk: <strong>{totalBebanKva} kVA</strong></span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                <span>Jurusan 1: <strong>{totalBebanKva_J1} kVA</strong></span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-indigo-400"></span>
                <span>Jurusan 2: <strong>{totalBebanKva_J2} kVA</strong></span>
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 3: KOLOM UNGGAH BUKTI FOTO PENGUKURAN, PANEL, DAN KESELURUHAN GARDU (WAJIB) */}
        <div
          ref={photoSectionRef}
          className="bg-white dark:bg-slate-900 rounded-2xl p-4 border-2 border-amber-400/60 dark:border-amber-600/50 shadow-sm space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                Unggah Bukti Foto Lapangan
              </label>
              <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 border border-rose-300 dark:border-rose-800">
                Wajib Diisi
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Foto 1: Foto Pengukuran */}
            <div className="border border-slate-200 dark:border-slate-700 rounded-2xl p-3 flex flex-col items-center justify-center text-center bg-slate-50/50 dark:bg-slate-850">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
                Foto Pengukuran (Tang Ampere)
              </span>

              {fotoPengukuran ? (
                <div className="relative w-full aspect-video rounded-xl overflow-hidden border border-slate-300 dark:border-slate-600">
                  <img
                    src={fotoPengukuran}
                    alt="Bukti Pengukuran"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-2 left-2 bg-emerald-950/80 backdrop-blur-xs text-emerald-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-600/50 shadow-sm">
                    ✓ Terkompresi: {formatBase64Size(fotoPengukuran)}
                  </div>
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent p-2 flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewPhotoModal(fotoPengukuran)}
                      className="h-8 px-2.5 bg-white text-slate-900 rounded-lg text-xs font-bold flex items-center gap-1 shadow-sm active:scale-95 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" /> Lihat
                    </button>
                    <button
                      type="button"
                      onClick={() => setFotoPengukuran(null)}
                      className="h-8 px-2.5 bg-rose-600 text-white rounded-lg text-xs font-bold flex items-center gap-1 shadow-sm active:scale-95 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Ganti
                    </button>
                  </div>
                </div>
              ) : (
                <label className="w-full aspect-video min-h-[105px] border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl flex flex-col items-center justify-center cursor-pointer hover:bg-sky-50/50 dark:hover:bg-slate-800 transition-colors p-2 active:scale-[0.99]">
                  <Camera className="w-6 h-6 text-slate-400 mb-1" />
                  <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                    {processingPhoto === 'pengukuran' ? 'Mengompresi & Watermark...' : '+ Ambil Foto / File'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => handlePhotoUpload(e, 'pengukuran')}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            {/* Foto 2: Foto Panel */}
            <div className="border border-slate-200 dark:border-slate-700 rounded-2xl p-3 flex flex-col items-center justify-center text-center bg-slate-50/50 dark:bg-slate-850">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
                Foto Panel PHB-TR
              </span>

              {fotoPanel ? (
                <div className="relative w-full aspect-video rounded-xl overflow-hidden border border-slate-300 dark:border-slate-600">
                  <img
                    src={fotoPanel}
                    alt="Bukti Panel"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-2 left-2 bg-emerald-950/80 backdrop-blur-xs text-emerald-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-600/50 shadow-sm">
                    ✓ Terkompresi: {formatBase64Size(fotoPanel)}
                  </div>
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent p-2 flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewPhotoModal(fotoPanel)}
                      className="h-8 px-2.5 bg-white text-slate-900 rounded-lg text-xs font-bold flex items-center gap-1 shadow-sm active:scale-95 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" /> Lihat
                    </button>
                    <button
                      type="button"
                      onClick={() => setFotoPanel(null)}
                      className="h-8 px-2.5 bg-rose-600 text-white rounded-lg text-xs font-bold flex items-center gap-1 shadow-sm active:scale-95 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Ganti
                    </button>
                  </div>
                </div>
              ) : (
                <label className="w-full aspect-video min-h-[105px] border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl flex flex-col items-center justify-center cursor-pointer hover:bg-sky-50/50 dark:hover:bg-slate-800 transition-colors p-2 active:scale-[0.99]">
                  <Camera className="w-6 h-6 text-slate-400 mb-1" />
                  <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                    {processingPhoto === 'panel' ? 'Mengompresi & Watermark...' : '+ Ambil Foto / File'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => handlePhotoUpload(e, 'panel')}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            {/* Foto 3: Foto Keseluruhan Gardu */}
            <div className="border border-slate-200 dark:border-slate-700 rounded-2xl p-3 flex flex-col items-center justify-center text-center bg-slate-50/50 dark:bg-slate-850">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
                Foto Keseluruhan Gardu
              </span>

              {fotoGardu ? (
                <div className="relative w-full aspect-video rounded-xl overflow-hidden border border-slate-300 dark:border-slate-600">
                  <img
                    src={fotoGardu}
                    alt="Bukti Gardu"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-2 left-2 bg-emerald-950/80 backdrop-blur-xs text-emerald-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-600/50 shadow-sm">
                    ✓ Terkompresi: {formatBase64Size(fotoGardu)}
                  </div>
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent p-2 flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewPhotoModal(fotoGardu)}
                      className="h-8 px-2.5 bg-white text-slate-900 rounded-lg text-xs font-bold flex items-center gap-1 shadow-sm active:scale-95 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" /> Lihat
                    </button>
                    <button
                      type="button"
                      onClick={() => setFotoGardu(null)}
                      className="h-8 px-2.5 bg-rose-600 text-white rounded-lg text-xs font-bold flex items-center gap-1 shadow-sm active:scale-95 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Ganti
                    </button>
                  </div>
                </div>
              ) : (
                <label className="w-full aspect-video min-h-[105px] border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl flex flex-col items-center justify-center cursor-pointer hover:bg-sky-50/50 dark:hover:bg-slate-800 transition-colors p-2 active:scale-[0.99]">
                  <Camera className="w-6 h-6 text-slate-400 mb-1" />
                  <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                    {processingPhoto === 'gardu' ? 'Mengompresi & Watermark...' : '+ Ambil Foto / File'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => handlePhotoUpload(e, 'gardu')}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </div>

          {/* Catatan Lapangan */}
          <div className="pt-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Catatan Lapangan & Temuan
            </label>
            <textarea
              rows={2}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Contoh: Fuse cut out dalam kondisi baik, grounding 1.8 ohm, suhu kabel normal."
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
        </div>

        {/* SECTION 4: KOLOM TERAKHIR BAGIAN BAWAH - INPUT NAMA UNIT ATAU NAMA PETUGAS PENGUKURAN */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              IDENTITAS UNIT &amp; PETUGAS PENGUKURAN
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            {/* Input Nama Unit */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-sky-600" />
                <span>Nama Unit (ULP)</span>
              </label>
              <input
                type="text"
                value={namaUnit}
                onChange={(e) => setNamaUnit(e.target.value)}
                placeholder="Contoh: ULP SINJAI, ULP BULUKUMBA"
                required
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            {/* Input Nama Petugas */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-sky-600" />
                <span>Nama Petugas yang Melakukan Pengukuran</span>
              </label>
              <input
                type="text"
                value={namaPetugas}
                onChange={(e) => setNamaPetugas(e.target.value)}
                placeholder="Masukkan nama petugas yang melakukan pengukuran..."
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>
        </div>

        {/* SUBMIT BUTTON BAR */}
        <div className="pt-2">
          <button
            type="submit"
            className="w-full min-h-[50px] bg-sky-700 hover:bg-sky-800 text-white rounded-2xl font-black text-sm shadow-lg shadow-sky-900/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <Upload className="w-4 h-4 text-amber-300" />
            <span className="text-center px-1">
              Simpan &amp; Kirim ke Spreadsheet &amp; Drive
            </span>
          </button>
          <div className="text-center text-[10px] text-slate-400 mt-1.5 flex items-center justify-center gap-1">
            <Clock className="w-3 h-3 text-slate-400" />
            <span>Data otomatis diverifikasi &amp; distempel waktu untuk {user.unit}</span>
          </div>
        </div>
      </form>

      {/* Popup Peringatan Pengisian Foto Wajib */}
      <PhotoRequirementModal
        isOpen={isPhotoWarningModalOpen}
        onClose={() => setIsPhotoWarningModalOpen(false)}
        onScrollToPhotos={() => {
          photoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }}
        formTitle={`Pengukuran Gardu (${selectedGardu?.nama || 'Gardu'})`}
        photoItems={[
          {
            key: 'fotoPengukuran',
            label: '1. Foto Pengukuran (Tang Ampere)',
            isFilled: Boolean(fotoPengukuran),
            hint: 'Foto display alat ukur saat pengukuran beban fasa R, S, T, N',
          },
          {
            key: 'fotoPanel',
            label: '2. Foto Panel PHB-TR / Fuse Jurusan',
            isFilled: Boolean(fotoPanel),
            hint: 'Foto fisik panel jurusan, fuse, dan kabel keluar gardu',
          },
          {
            key: 'fotoGardu',
            label: '3. Foto Fisik Gardu / Trafo',
            isFilled: Boolean(fotoGardu),
            hint: 'Foto tampak utuh gardu distribusi dan lingkungan sekitar',
          },
        ]}
      />

      {/* Popup Konfirmasi & Hasil Simpan Pengukuran (Menggantikan Notifikasi Atas) */}
      <PengukuranSavePopup
        isOpen={isSavePopupOpen}
        stage={popupStage}
        draftRecord={pendingRecordDraft}
        isOnline={isOnline}
        isGoogleConnected={isGoogleConnected}
        progressText={popupProgressText}
        syncResult={popupSyncResult}
        errorMessage={popupErrorMsg}
        onCancel={() => setIsSavePopupOpen(false)}
        onConfirmSend={handleConfirmPopupSend}
        onSaveLocalOnly={handleSaveLocalOnly}
        onResetAndNewGardu={handleResetForm}
        onNavigateToQueue={() => {
          setIsSavePopupOpen(false);
          handleResetForm();
          if (onNavigateToQueue) onNavigateToQueue();
        }}
      />

      {/* Barcode Scanner Modal */}
      <BarcodeScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onDetected={handleBarcodeDetected}
        quickSampleCodes={substations.map((g) => ({ id: g.id, nama: g.nama }))}
      />

      {/* Sheet MASTER_GARDU & Per-ULP Measurement Sheets Modal */}
      <MasterGarduModal
        isOpen={isMasterModalOpen}
        onClose={() => setIsMasterModalOpen(false)}
        user={user}
        substations={substations}
        initialTab={masterModalTab}
        onSubstationsUpdated={(updated) => {
          if (onSubstationsUpdated) {
            onSubstationsUpdated(updated);
          }
        }}
      />

      {/* Image Preview Modal */}
      {previewPhotoModal && (
        <div
          onClick={() => setPreviewPhotoModal(null)}
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4 cursor-pointer"
        >
          <div className="max-w-2xl max-h-[90vh] overflow-hidden rounded-2xl relative">
            <img
              src={previewPhotoModal}
              alt="Preview Watermark"
              className="w-full h-full object-contain"
            />
            <div className="absolute top-2 right-2 bg-black/70 text-white text-xs px-2.5 py-1 rounded-full">
              Klik di mana saja untuk tutup
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
