export interface TrafoData {
  merk: string;
  daya?: number;
  kapasitasKva: number;
  type?: string;
  tipe?: string;
  jenisMinyak: string;
  nomorSeri: string;
  tahunBuat?: string;
  tahunPembuatan?: string;
  impedansi?: string;
  teganganPrimer?: string;
  teganganSekunder?: string;
  arusPrimer?: number;
  arusSekunder?: number;
  volumeMinyak?: string | number;
  beratTotal?: number;
  fasa?: string;
  konstruksi?: string;
  teganganNominal?: string;
  arusNominalA?: number;
  beratKg?: number;
}

export interface Substation {
  id: string;
  nama: string;
  barcode?: string;
  garduInduk?: string;
  ulp: string;
  usid: string;
  penyulang: string;
  zonaProteksi?: string;
  segmen?: string;
  khususUmum?: string;
  kapasitasKva: number;
  fasa: '1 Fasa' | '3 Fasa' | string;
  konstruksi: 'Portal' | 'Cantol' | 'Beton' | 'Kios' | string;
  alamat: string;
  koordinatLat: number;
  koordinatLng: number;
  teganganPrimer?: string;
  teganganSekunder?: string;
  nomorTiang?: string;
  trafoEksisting?: TrafoData;
}

export interface PengukuranRecord {
  id: string;
  tanggalWaktu: string;
  garduInduk?: string;
  penyulang: string;
  zonaProteksi?: string;
  segmen?: string;
  garduId: string;
  namaGardu: string;
  kapasitasKva: number;
  kapasitasKvaLama?: number;
  kapasitasKvaBaru?: number;
  isKvaModified?: boolean;
  fasa: string;
  fasaLama?: string;
  fasaBaru?: string;
  isFasaModified?: boolean;
  konstruksi: string;
  khususUmum?: string;
  koordinat: {
    lat: number;
    lng: number;
    accuracy?: number;
    alamatDisplay?: string;
  };
  arusR: number;
  arusS: number;
  arusT: number;
  arusN: number;
  teganganLN?: number;
  teganganFF?: number;
  teganganRN: number;
  teganganSN: number;
  teganganTN: number;
  teganganRS: number;
  teganganST: number;
  teganganTR: number;
  arusR_J1?: number;
  arusS_J1?: number;
  arusT_J1?: number;
  arusN_J1?: number;
  teganganLN_J1?: number;
  teganganRN_J1?: number;
  teganganSN_J1?: number;
  teganganTN_J1?: number;
  totalBebanKva_J1?: number;
  arusR_J2?: number;
  arusS_J2?: number;
  arusT_J2?: number;
  arusN_J2?: number;
  teganganLN_J2?: number;
  teganganRN_J2?: number;
  teganganSN_J2?: number;
  teganganTN_J2?: number;
  totalBebanKva_J2?: number;
  totalBebanKva: number;
  persenBeban: number;
  persenUnbalance: number;
  statusBeban: 'Underload' | 'Normal' | 'Overload';
  fotoPengukuranUrl?: string;
  fotoPanelUrl?: string;
  fotoKeseluruhanUrl?: string;
  fotoPengukuranDriveUrl?: string;
  fotoPanelDriveUrl?: string;
  fotoKeseluruhanDriveUrl?: string;
  catatan?: string;
  ulp: string;
  usid: string;
  petugas: string;
  driveFolderId?: string;
  syncedToSpreadsheet?: boolean;
  syncedToDrive?: boolean;
  syncPending?: boolean;
  isOfflineRecord?: boolean;
}

export interface TrafoManagementRecord {
  id: string;
  createdAt: string;
  approvedAt?: string;
  nomorLaporan: string;
  tanggal: string;
  ulp: string;
  usid: string;
  jenisPekerjaan?: 'MUTASI' | 'SISIP';
  garduId: string;
  namaGardu: string;
  penyulang: string;
  lokasi: string;
  koordinat: {
    lat: number;
    lng: number;
  };
  alasanPenggantian: string;
  trafoLama: TrafoData;
  trafoBaru: TrafoData;
  fotoNameplateLamaUrl?: string;
  fotoNameplateBaruUrl?: string;
  fotoSebelumUrl?: string;
  fotoSesudahUrl?: string;
  fotoNameplateLamaDriveUrl?: string;
  fotoNameplateBaruDriveUrl?: string;
  fotoSebelumDriveUrl?: string;
  fotoSesudahDriveUrl?: string;
  tandaTanganPengawasUrl?: string;
  tandaTanganTlTeknikUrl?: string;
  namaPengawas: string;
  nipPengawas: string;
  namaTlTeknik?: string;
  nipTlTeknik?: string;
  namaManagerUlp?: string;
  nipManagerUlp?: string;
  statusApproval: 'PENDING' | 'DISETUJUI' | 'DITOLAK';
  approvalNotes?: string;
  driveFolderUrl?: string;
  pdfDriveUrl?: string;
  pdfDriveFileId?: string;
  syncedToSpreadsheet?: boolean;
  syncedToDrive?: boolean;
  syncPending?: boolean;
}

export interface UserSession {
  username: string;
  usid: string;
  nama: string;
  role: 'INSPEKTOR' | 'SUPERVISOR' | 'ADMIN' | string;
  unit: string;
  up3: string;
  uid: string;
  isLoggedIn: boolean;
}

export interface SyncConfig {
  spreadsheetUrl: string;
  googleDriveFolder: string;
  appsScriptWebhookUrl: string;
  autoSync: boolean;
}

export interface PendingKvaApproval {
  id: string;
  usid: string;
  ulp: string;
  garduId: string;
  namaGardu: string;
  originalKva: number;
  proposedKva: number;
  originalFasa?: string;
  proposedFasa?: string;
  petugas: string;
  alasan?: string;
  syncedToPerubahanData?: boolean;
  perubahanDataRowNumber?: number;
  unitSheetRowNumber?: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  submittedAt: string;
  reviewedAt?: string;
  approvedAt?: string;
  approvedBy?: string;
  rejectedAt?: string;
  rejectedBy?: string;
  rejectionReason?: string;
  record: PengukuranRecord;
}
