export type MaterialStatus = 'STOK SIAP' | 'TERPAKAI';

export interface MaterialRow {
  rowNumber: number; // 1-based spreadsheet row number (header is row 1, data starts at row 2)
  tanggalHistory: string; // Col A
  snMaterial: string; // Col B
  noMaterial: string; // Col C
  spesifikasi: string; // Col D
  statusTransaksi: string; // Col E
  kategori: string; // Col F
  noBatch: string; // Col G
  valuationType: string; // Col H
  plant: string; // Col I
  storLoc: string; // Col J
  companyCode: string; // Col K
  unitInduk: string; // Col L
  unit: string; // Col M
  storLocName: string; // Col N
  status: MaterialStatus; // Col O ("STOK SIAP" | "TERPAKAI")
  lastScannedAt?: string;
  lastScanType?: 'MASUK' | 'KELUAR' | 'INITIAL';
  petugas?: string;
  noDokumen?: string;
}

export interface EksekusiMimsRow {
  mimsRowNumber: number; // 1-based spreadsheet row number in Sheet "MATERIAL_KELUAR" gid=164626621 (starts at 2)
  timestampEksekusi: string; // Col A: TIMESTAMP EKSEKUSI (YYYY-MM-DD HH:mm:ss)
  snMaterial: string; // Col B: SN MATERIAL
  noMaterial: string; // Col C: NO MATERIAL
  spesifikasi: string; // Col D: SPESIFIKASI
  statusTransaksi: string; // Col E: STATUS TRANSAKSI ("GI KELUAR STOK ULP")
  kategori: string; // Col F: KATERGORI
  noBatch: string; // Col G: NO BATCH
  valuationType: string; // Col H: VALUATION TYPE
  plant: string; // Col I: PLANT
  storLoc: string; // Col J: STOR LOC
  companyCode: string; // Col K: COMPANY CODE
  unitInduk: string; // Col L: UNIT INDUK
  unit: string; // Col M: UNIT
  storLocName: string; // Col N: STOR LOC NAME
  status: MaterialStatus; // Col O: STATUS ("TERPAKAI")
  noDokumen: string; // Col P: NO DOKUMEN / BON
  petugas: string; // Col Q: PETUGAS EKSEKUSI
  sourceMaterialRowNumber: number; // Col R: REF BARIS SHEET MATERIAL_MASUK
}

export interface MaterialCatalogItem {
  noMaterial: string;
  spesifikasi: string;
  kategori: string;
  defaultBatch: string;
  valuationType: string;
  plant: string;
  storLoc: string;
  companyCode: string;
  unitInduk: string;
  unit: string;
  storLocName: string;
}

export interface ScanLogEntry {
  id: string;
  timestamp: string;
  type: 'MASUK' | 'KELUAR' | 'ERROR_DUPLIKAT' | 'ERROR_JUMLAH' | 'ERROR_TIDAK_DITEMUKAN';
  snMaterial: string;
  noMaterial?: string;
  spesifikasi?: string;
  statusColO?: string;
  message: string;
  petugas: string;
  noDokumen?: string;
  rowNumber?: number;
  mimsRowNumber?: number;
}

export interface WarehouseStats {
  totalRows: number;
  siapPakaiCount: number;
  stokTerpakaiCount: number;
  inboundAddedCount: number;
  outboundUsedCount: number;
  eksekusiMimsCount: number;
  duplicateAlertCount: number;
  mismatchAlertCount: number;
  byMaterialNo: {
    noMaterial: string;
    spesifikasi: string;
    kategori: string;
    total: number;
    siapPakai: number;
    stokTerpakai: number;
  }[];
}

export const YANTEK_PELAKSANA_UNITS = [
  'UNIT 21 SINJAI',
  'UNIT 22 SINJAI',
  'UNIT 23 BIKERU',
  'UNIT 24 SAMAENRE',
  'UNIT 25 TASILILU',
  'UNIT KP PASIR PUTIH',
] as const;

export type YantekPelaksanaUnit = (typeof YANTEK_PELAKSANA_UNITS)[number];

export interface YantekDatabaseSegment {
  rowNumber: number; // Row in DATA_BASE gid=0 (starts at 2)
  penyulang: string; // Col A: PENYULANG
  keypoint: string; // Col B: KEYPOINT
  segment: string; // Col C: SEGMENT
  panjangKms: string; // Col D: PANJANG KMS
}

export interface YantekWorkItemInput {
  id: string;
  detailPekerjaan: string; // Col E: DETAIL PEKERJAAN (Row E2 - E64)
  volume: number; // Volume Pekerjaan (angka)
}

export type SegmentCompletionStatus = 'SEGMENT BELUM SELESAI' | 'SEGMENT SELESAI';

export interface YantekRealisasiReport {
  id: string;
  reportRowNumber: number;
  timestampLaporan: string;
  tanggalLaporan: string;
  unitPelaksana: string;
  penyulang: string;
  keypoint: string;
  segment: string;
  panjangKms: string;
  pekerjaanList: YantekWorkItemInput[];
  koordinatAwal: string;
  koordinatAkhir: string;
  realisasiWo: number;
  realisasiP0: number;
  temuanButuhPadam?: number;
  realisasiPemeliharaanKms?: number;
  panjangRealisasiRuteKms?: number;
  statusSegment?: SegmentCompletionStatus;
  petugasPelapor?: string;
}

export const HVB_PELAKSANA_UNITS = [
  'HVB 1',
  'HVB 2',
  'HVB 1 & 2',
] as const;

export type HvbPelaksanaUnit = (typeof HVB_PELAKSANA_UNITS)[number];

export interface HvbRealisasiReport {
  id: string;
  reportRowNumber: number;
  timestampLaporan: string;
  tanggalLaporan: string;
  unitPelaksana: string;
  penyulang: string;
  keypoint: string;
  segment: string;
  panjangKms: string;
  pekerjaanList: YantekWorkItemInput[];
  koordinatAwal: string;
  koordinatAkhir: string;
  realisasiPemeliharaanKms?: number;
  panjangRealisasiRuteKms?: number;
  statusSegment?: SegmentCompletionStatus;
  petugasPelapor?: string;
}

export interface HvbEvidenUploadedFile {
  fileId: string;
  fileName: string;
  webViewLink: string;
}

export interface HvbEvidenRecord {
  id: string;
  tanggalRealisasi: string; // YYYY-MM-DD
  detailPekerjaan: string;
  keterangan?: string;
  driveFolderId: string;
  driveFolderUrl: string;
  files: HvbEvidenUploadedFile[];
  uploadedAt: string; // YYYY-MM-DD HH:mm:ss
}

export interface TrafoData {
  merk: string;
  daya: number;
  kapasitasKva?: number;
  type: string;
  jenisMinyak: string;
  nomorSeri: string;
  tahunBuat: string;
  impedansi: string;
  teganganPrimer: string;
  teganganSekunder: string;
  arusPrimer: number;
  arusSekunder: number;
  volumeMinyak: string | number;
  beratTotal: number;
  fasa?: string;
  konstruksi?: string;
  teganganNominal?: string;
  arusNominalA?: number;
  beratKg?: number;
}

export type TrafoRecordType = 'MUTASI' | 'SISIP';

export interface TrafoManagementRecord {
  id: string;
  nomorLaporan: string;
  tanggal: string;
  timestampLaporan: string;
  jenisPekerjaan: TrafoRecordType;
  sumberMenu: 'YANTEK' | 'HVB' | 'MASTER GARDU';
  unitPelaksana: string;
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
  namaPengawas: string;
  nipPengawas: string;
  namaTeamLeaderTeknik?: string;
  nipTeamLeaderTeknik?: string;
  namaManajerUlp?: string;
  nipManajerUlp?: string;
  tandaTanganPengawasUrl?: string;
  fotoNameplateLamaUrl?: string;
  fotoNameplateBaruUrl?: string;
  fotoSebelumUrl?: string;
  fotoSesudahUrl?: string;
  statusApproval: 'PENDING' | 'SELESAI';
  createdAt: string;
}

export type UsulanUlpKategori =
  | 'USULAN PERLUASAN'
  | 'USULAN PERBAIKAN'
  | 'PANGKAS/TEBANG BUTUH PADAM';

export const USULAN_ULP_KATEGORI_OPTIONS: UsulanUlpKategori[] = [
  'USULAN PERLUASAN',
  'USULAN PERBAIKAN',
  'PANGKAS/TEBANG BUTUH PADAM',
];

export interface UsulanUlpUploadedFile {
  fileId: string;
  fileName: string;
  webViewLink: string;
}

export interface UsulanUlpReport {
  id: string;
  timestampInput: string; // YYYY-MM-DD HH:mm:ss
  tanggalUsulan: string; // YYYY-MM-DD
  kategoriUsulan: UsulanUlpKategori;
  judulUsulan: string;
  penyulang?: string;
  keypoint?: string;
  segment?: string;
  koordinatUsulan: string;
  namaPenginput: string;
  driveFolderId?: string;
  driveFolderUrl?: string;
  fotoLinks: UsulanUlpUploadedFile[];
  statusUsulan?: string;
}

export interface DataGarduSheetHeaders {
  teganganW: string;
  teganganX: string;
  bebanAA: string;
  bebanAB: string;
  bebanAC: string;
}

export interface DataGarduSheetRow {
  rowNumber: number;
  kodeGardu?: string;
  namaGardu?: string;
  konstruksi: string; // Col F
  penyulang: string; // Col K
  keypoint: string; // Col L
  segment: string; // Col M
  kvaTrafo: string; // Col O
  fasaTrafo: string; // Col P
  tanggalPengukuranTerakhir: string; // Col R
  arusR: string; // Col S
  arusS: string; // Col T
  arusT: string; // Col U
  arusN: string; // Col V
  teganganW: string; // Col W
  teganganX: string; // Col X
  bebanAA: string; // Col AA
  bebanAB: string; // Col AB
  bebanAC: string; // Col AC
  petugasPenginput: string; // Col AD
}

export interface DataGarduSheetSnapshot {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  sheetTitle: string;
  sheetGid: number;
  lastSyncedAt: string;
  headers: DataGarduSheetHeaders;
  rows: DataGarduSheetRow[];
}

