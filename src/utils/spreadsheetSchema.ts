import * as XLSX from 'xlsx';
import { PengukuranRecord, TrafoManagementRecord } from '../types/gardu';

export const ACTIVE_GOOGLE_SPREADSHEET_ID = '1c1A1z-1kjPoLYmNCMuYUqQLi_5MAgdP8LQL-3O2Ukhg';
export const MASTER_GARDU_SHEET_GID = '941286950';

export const ACTIVE_GOOGLE_DRIVE_FOLDER_ID = '1txMAyyGDYXf7K9leXQSaF71gU3zhxuKU';
export const ACTIVE_GOOGLE_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1txMAyyGDYXf7K9leXQSaF71gU3zhxuKU?usp=drive_link';

export const PERUBAHAN_DATA_SHEET_GID = '142543718';
export const PERUBAHAN_DATA_SHEET_NAME = 'PERUBAHAN DATA';
export const PERUBAHAN_DATA_EDIT_URL = `https://docs.google.com/spreadsheets/d/${ACTIVE_GOOGLE_SPREADSHEET_ID}/edit?gid=${PERUBAHAN_DATA_SHEET_GID}#gid=${PERUBAHAN_DATA_SHEET_GID}`;

export const MANAJEMEN_TRAFO_SHEET_GID = '2045619555';
export const MANAJEMEN_TRAFO_SHEET_NAME = 'MANAJEMEN TRAFO';
export const MANAJEMEN_TRAFO_EDIT_URL = `https://docs.google.com/spreadsheets/d/${ACTIVE_GOOGLE_SPREADSHEET_ID}/edit?gid=${MANAJEMEN_TRAFO_SHEET_GID}#gid=${MANAJEMEN_TRAFO_SHEET_GID}`;
export const MANAJEMEN_TRAFO_DRIVE_FOLDER_NAME = 'MANAJEMEN TRAFO';
export const MANAJEMEN_TRAFO_ROOT_DRIVE_FOLDER_ID = '1Cn1dmetxbzWLDZbVghV7SoHEMpUfR5IT';
export const MANAJEMEN_TRAFO_ROOT_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1Cn1dmetxbzWLDZbVghV7SoHEMpUfR5IT';

export const SISIP_TRAFO_SHEET_GID = '1390013841';
export const SISIP_TRAFO_SHEET_NAME = 'SISIP TRAFO';
export const SISIP_TRAFO_EDIT_URL = `https://docs.google.com/spreadsheets/d/${ACTIVE_GOOGLE_SPREADSHEET_ID}/edit?gid=${SISIP_TRAFO_SHEET_GID}#gid=${SISIP_TRAFO_SHEET_GID}`;
export const SISIP_TRAFO_DRIVE_FOLDER_NAME = 'SISIP TRAFO';
export const SISIP_TRAFO_ROOT_DRIVE_FOLDER_ID = '174kZ3v5-J_Lrtp4W_vXqcAlPs9U629XD';
export const SISIP_TRAFO_ROOT_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/174kZ3v5-J_Lrtp4W_vXqcAlPs9U629XD';

export interface UploadedPhotoLinks {
  ulpFolderUrl?: string;
  ulpFolderName?: string;
  fotoPengukuranLink?: string;
  fotoPanelLink?: string;
  fotoKeseluruhanLink?: string;
}

export interface UploadedTrafoAssetLinks {
  driveFolderUrl?: string;
  fotoNametagLamaLink?: string;
  fotoNametagBaruLink?: string;
  fotoSebelumLink?: string;
  fotoSesudahLink?: string;
  pdfDriveLink?: string;
}

export interface UlpSheetDefinition {
  sheetName: string;
  gid: string;
  label: string;
  usids: string[];
  driveFolderName: string;
  driveFolderId: string;
  driveFolderUrl: string;
  spreadsheetEditUrl: string;
}

const makeUlpDef = (
  sheetName: string,
  gid: string,
  label: string,
  usids: string[],
  driveFolderName: string
): UlpSheetDefinition => ({
  sheetName,
  gid,
  label,
  usids,
  driveFolderName,
  driveFolderId: ACTIVE_GOOGLE_DRIVE_FOLDER_ID,
  driveFolderUrl: ACTIVE_GOOGLE_DRIVE_FOLDER_URL,
  spreadsheetEditUrl: `https://docs.google.com/spreadsheets/d/${ACTIVE_GOOGLE_SPREADSHEET_ID}/edit?gid=${gid}#gid=${gid}`,
});

export const ULP_SHEET_DEFINITIONS: UlpSheetDefinition[] = [
  makeUlpDef('SINJAI', '1993748021', 'ULP Sinjai (BS...)', ['SINJAI'], 'SINJAI'),
  makeUlpDef(
    'PANRITA LOPI',
    '1993748022',
    'ULP Panrita Lopi / Bulukumba (BL...)',
    ['PANRITALOPI', 'BULUKUMBA'],
    'PANRITA LOPI'
  ),
  makeUlpDef('TANETE', '1993748023', 'ULP Tanete (BT...)', ['TANETE'], 'TANETE'),
  makeUlpDef('KALUMPANG', '1993748024', 'ULP Kalumpang (BK...)', ['KALUMPANG'], 'KALUMPANG'),
  makeUlpDef('BANTAENG', '1993748025', 'ULP Bantaeng (BB...)', ['BANTAENG'], 'BANTAENG'),
  makeUlpDef('JENEPONTO', '1993748026', 'ULP Jeneponto (BJ...)', ['JENEPONTO'], 'JENEPONTO'),
  makeUlpDef('SELAYAR', '1993748027', 'ULP Selayar (BR...)', ['SELAYAR'], 'SELAYAR'),
];

export function normalizeUlpKey(raw?: string | null): string {
  if (!raw) return '';
  const cleaned = String(raw)
    .trim()
    .toUpperCase()
    .replace(/^ULP\s+/i, '')
    .replace(/[^A-Z0-9]/g, '');
  if (cleaned === 'BULUKUMBA') return 'PANRITALOPI';
  return cleaned;
}

export function getUlpSheetTarget(usidOrUlp?: string | null): UlpSheetDefinition {
  const norm = normalizeUlpKey(usidOrUlp);
  const found = ULP_SHEET_DEFINITIONS.find(
    (def) =>
      def.usids.some((u) => normalizeUlpKey(u) === norm) ||
      normalizeUlpKey(def.sheetName) === norm
  );
  return found || ULP_SHEET_DEFINITIONS[0];
}

export function resolveUlpSheetName(usidOrUlp?: string | null): string {
  return getUlpSheetTarget(usidOrUlp).sheetName;
}

// ============================================================================
// 40-COLUMN PENGUKURAN SHEET SCHEMA (A..AN)
// ============================================================================
export const PENGUKURAN_HEADER_ROW_1: string[] = [
  'NO',
  'TANGGAL & WAKTU',
  'IDENTITAS GARDU DISTRIBUSI',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  'KOORDINAT LOKASI (GPS)',
  '',
  '',
  'BEBAN INDUK',
  '',
  '',
  '',
  '',
  '',
  'BEBAN JURUSAN 1',
  '',
  '',
  '',
  '',
  'BEBAN JURUSAN 2',
  '',
  '',
  '',
  '',
  'ANALISIS PEMBEBANAN',
  '',
  '',
  '',
  'BUKTI FOTO & CATATAN',
  '',
  '',
  '',
  'PELAKSANA',
  '',
];

export const PENGUKURAN_HEADER_ROW_2: string[] = [
  'NO',
  'TANGGAL & WAKTU',
  'GARDU INDUK',
  'PENYULANG',
  'ZONA PROTEKSI',
  'SEGMENT',
  'ID / NAMA GARDU',
  'DAYA (kVA)',
  'FASA',
  'KONSTRUKSI',
  'KHUSUS / UMUM',
  'LATITUDE (X)',
  'LONGITUDE (Y)',
  'AKURASI GPS (m)',
  'ARUS R (A)',
  'ARUS S (A)',
  'ARUS T (A)',
  'ARUS N (A)',
  'V_LN (V)',
  'V_FF (V)',
  'J1 - R (A)',
  'J1 - S (A)',
  'J1 - T (A)',
  'J1 - N (A)',
  'J1 - V_LN (V)',
  'J2 - R (A)',
  'J2 - S (A)',
  'J2 - T (A)',
  'J2 - N (A)',
  'J2 - V_LN (V)',
  'TOTAL BEBAN (kVA)',
  'PERSEN BEBAN (%)',
  'UNBALANCE (%)',
  'STATUS BEBAN',
  'FOTO PENGUKURAN (DRIVE)',
  'FOTO PANEL PHB-TR (DRIVE)',
  'FOTO KESELURUHAN GARDU (DRIVE)',
  'CATATAN LAPANGAN',
  'UNIT LAYANAN (ULP)',
  'PETUGAS PENGUKURAN',
];

export const PENGUKURAN_HEADER_MERGES: XLSX.Range[] = [
  { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
  { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
  { s: { r: 0, c: 2 }, e: { r: 0, c: 10 } },
  { s: { r: 0, c: 11 }, e: { r: 0, c: 13 } },
  { s: { r: 0, c: 14 }, e: { r: 0, c: 19 } },
  { s: { r: 0, c: 20 }, e: { r: 0, c: 24 } },
  { s: { r: 0, c: 25 }, e: { r: 0, c: 29 } },
  { s: { r: 0, c: 30 }, e: { r: 0, c: 33 } },
  { s: { r: 0, c: 34 }, e: { r: 0, c: 37 } },
  { s: { r: 0, c: 38 }, e: { r: 0, c: 39 } },
];

export function pengukuranRecordToSheetRow(
  record: PengukuranRecord,
  no: number,
  photoLinks?: UploadedPhotoLinks
): (string | number)[] {
  const safePhoto = (driveUrl?: string, rawUrl?: string) => {
    if (driveUrl && driveUrl.startsWith('http')) return driveUrl;
    if (rawUrl && rawUrl.startsWith('http')) return rawUrl;
    if (photoLinks?.ulpFolderUrl) return photoLinks.ulpFolderUrl;
    return rawUrl ? 'Tersimpan di Aplikasi' : '-';
  };

  return [
    no,
    record.tanggalWaktu || '-',
    record.garduInduk || '-',
    record.penyulang || '-',
    record.zonaProteksi || '-',
    record.segmen || '-',
    record.namaGardu || record.garduId || '-',
    Number(record.kapasitasKva) || 0,
    record.fasa || '3 Fasa',
    record.konstruksi || 'Portal',
    record.khususUmum || 'UMUM',
    Number(record.koordinat?.lat ?? 0),
    Number(record.koordinat?.lng ?? 0),
    record.koordinat?.accuracy != null ? Math.round(record.koordinat.accuracy) : '-',
    Number(record.arusR) || 0,
    Number(record.arusS) || 0,
    Number(record.arusT) || 0,
    Number(record.arusN) || 0,
    Number(record.teganganLN ?? record.teganganRN) || 230,
    Number(record.teganganFF ?? record.teganganRS) || 400,
    Number(record.arusR_J1) || 0,
    Number(record.arusS_J1) || 0,
    Number(record.arusT_J1) || 0,
    Number(record.arusN_J1) || 0,
    Number(record.teganganLN_J1) || 0,
    Number(record.arusR_J2) || 0,
    Number(record.arusS_J2) || 0,
    Number(record.arusT_J2) || 0,
    Number(record.arusN_J2) || 0,
    Number(record.teganganLN_J2) || 0,
    Number(record.totalBebanKva) || 0,
    Number(record.persenBeban) || 0,
    Number(record.persenUnbalance) || 0,
    record.statusBeban || 'Normal',
    safePhoto(photoLinks?.fotoPengukuranLink || record.fotoPengukuranDriveUrl, record.fotoPengukuranUrl),
    safePhoto(photoLinks?.fotoPanelLink || record.fotoPanelDriveUrl, record.fotoPanelUrl),
    safePhoto(
      photoLinks?.fotoKeseluruhanLink || record.fotoKeseluruhanDriveUrl,
      record.fotoKeseluruhanUrl
    ),
    record.catatan || '-',
    record.ulp || `ULP ${record.usid || 'SINJAI'}`,
    record.petugas || '-',
  ];
}

// ============================================================================
// 16-COLUMN PERUBAHAN DATA SCHEMA (A..P)
// ============================================================================
export const PERUBAHAN_DATA_HEADER_ROW_1: string[] = [
  'NO',
  'TANGGAL & WAKTU',
  'IDENTITAS GARDU DISTRIBUSI (PERUBAHAN TRAFO)',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  'KOORDINAT LOKASI GPS',
  '',
  '',
];

export const PERUBAHAN_DATA_HEADER_ROW_2: string[] = [
  'NO',
  'TANGGAL & WAKTU',
  'GARDU INDUK',
  'PENYULANG',
  'ZONA PROTEKSI',
  'SEGMENT',
  'ID / NAMA GARDU',
  'KAPASITAS TRAFO LAMA (kVA)',
  'KAPASITAS TRAFO BARU (kVA)',
  'FASA TRAFO LAMA',
  'FASA TRAFO BARU',
  'KONSTRUKSI',
  'KHUSUS / UMUM',
  'X (LATITUDE)',
  'Y (LONGITUDE)',
  'AKURASI GPS (m)',
];

export const PERUBAHAN_DATA_HEADER_MERGES: XLSX.Range[] = [
  { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
  { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
  { s: { r: 0, c: 2 }, e: { r: 0, c: 12 } },
  { s: { r: 0, c: 13 }, e: { r: 0, c: 15 } },
];

export function perubahanDataRecordToSheetRow(
  record: PengukuranRecord,
  no: number
): (string | number)[] {
  return [
    no,
    record.tanggalWaktu || '-',
    record.garduInduk || '-',
    record.penyulang || '-',
    record.zonaProteksi || '-',
    record.segmen || '-',
    record.namaGardu || record.garduId || '-',
    Number(record.kapasitasKvaLama ?? record.kapasitasKva) || 0,
    Number(record.kapasitasKvaBaru ?? record.kapasitasKva) || 0,
    record.fasaLama || record.fasa || '3 Fasa',
    record.fasaBaru || record.fasa || '3 Fasa',
    record.konstruksi || 'Portal',
    record.khususUmum || 'UMUM',
    Number(record.koordinat?.lat ?? 0),
    Number(record.koordinat?.lng ?? 0),
    record.koordinat?.accuracy != null ? Math.round(record.koordinat.accuracy) : '-',
  ];
}

// ============================================================================
// 50-COLUMN MANAJEMEN / SISIP TRAFO SCHEMA (A..AX)
// ============================================================================
export const MANAJEMEN_TRAFO_HEADER_ROW_1: string[] = [
  'NO',
  'TANGGAL INPUT',
  'NO. BERITA ACARA',
  'TANGGAL',
  'ULP',
  'ID GARDU',
  'PENYULANG',
  'LOKASI',
  'LATITUDE',
  'LONGITUDE',
  'ALASAN MUTASI / SISIP',
  'SPESIFIKASI TRAFO LAMA (EKSISTING)',
  ...new Array(12).fill(''),
  'SPESIFIKASI TRAFO BARU (PENGGANTI / SISIP)',
  ...new Array(12).fill(''),
  'DOKUMENTASI FOTO (GOOGLE DRIVE)',
  '',
  '',
  '',
  'PENGAWAS & STATUS APPROVAL',
  ...new Array(7).fill(''),
  'LINK FILE PDF (GOOGLE DRIVE)',
];

export const MANAJEMEN_TRAFO_HEADER_ROW_2: string[] = [
  'NO',
  'TANGGAL INPUT',
  'NO. BERITA ACARA',
  'TANGGAL',
  'ULP',
  'ID GARDU',
  'PENYULANG',
  'LOKASI',
  'LATITUDE',
  'LONGITUDE',
  'ALASAN',
  'MERK (LAMA)',
  'FASA (LAMA)',
  'DAYA kVA (LAMA)',
  'NO SERI (LAMA)',
  'TEG. NOMINAL (LAMA)',
  'MINYAK (LAMA)',
  'ARUS NOMINAL A (LAMA)',
  'BERAT kg (LAMA)',
  'KONSTRUKSI (LAMA)',
  'TAHUN (LAMA)',
  'IMPEDANSI (LAMA)',
  'VOL. MINYAK (LAMA)',
  'TIPE (LAMA)',
  'MERK (BARU)',
  'FASA (BARU)',
  'DAYA kVA (BARU)',
  'NO SERI (BARU)',
  'TEG. NOMINAL (BARU)',
  'MINYAK (BARU)',
  'ARUS NOMINAL A (BARU)',
  'BERAT kg (BARU)',
  'KONSTRUKSI (BARU)',
  'TAHUN (BARU)',
  'IMPEDANSI (BARU)',
  'VOL. MINYAK (BARU)',
  'TIPE (BARU)',
  'FOTO NAMETAG LAMA',
  'FOTO NAMETAG BARU',
  'FOTO SEBELUM',
  'FOTO SESUDAH',
  'NAMA PENGAWAS',
  'NIP PENGAWAS',
  'STATUS APPROVAL',
  'NAMA TL TEKNIK',
  'NIP TL TEKNIK',
  'CATATAN APPROVAL',
  'MANAGER ULP',
  'NIP MANAGER ULP',
  'LINK FILE PDF (GOOGLE DRIVE)',
];

export const MANAJEMEN_TRAFO_HEADER_MERGES: XLSX.Range[] = [
  ...Array.from({ length: 11 }, (_, idx) => ({ s: { r: 0, c: idx }, e: { r: 1, c: idx } })),
  { s: { r: 0, c: 11 }, e: { r: 0, c: 23 } },
  { s: { r: 0, c: 24 }, e: { r: 0, c: 36 } },
  { s: { r: 0, c: 37 }, e: { r: 0, c: 40 } },
  { s: { r: 0, c: 41 }, e: { r: 0, c: 48 } },
  { s: { r: 0, c: 49 }, e: { r: 1, c: 49 } },
];

export function trafoRecordToSheetRow(
  record: TrafoManagementRecord,
  no: number,
  links?: UploadedTrafoAssetLinks
): (string | number)[] {
  const tl = record.trafoLama || ({} as any);
  const tb = record.trafoBaru || ({} as any);
  return [
    no,
    record.createdAt || '-',
    record.nomorLaporan || '-',
    record.tanggal || '-',
    record.ulp || `ULP ${record.usid || 'SINJAI'}`,
    record.garduId || record.namaGardu || '-',
    record.penyulang || '-',
    record.lokasi || '-',
    Number(record.koordinat?.lat ?? 0),
    Number(record.koordinat?.lng ?? 0),
    record.alasanPenggantian || '-',
    tl.merk || '-',
    tl.fasa || '3 Fasa',
    Number(tl.kapasitasKva ?? tl.daya) || 0,
    tl.nomorSeri || '-',
    tl.teganganNominal || '-',
    tl.jenisMinyak || '-',
    Number(tl.arusNominalA ?? tl.arusSekunder) || 0,
    Number(tl.beratKg ?? tl.beratTotal) || 0,
    tl.konstruksi || '-',
    tl.tahunBuat || tl.tahunPembuatan || '-',
    tl.impedansi || '-',
    tl.volumeMinyak || '-',
    tl.type || tl.tipe || '-',
    tb.merk || '-',
    tb.fasa || '3 Fasa',
    Number(tb.kapasitasKva ?? tb.daya) || 0,
    tb.nomorSeri || '-',
    tb.teganganNominal || '-',
    tb.jenisMinyak || '-',
    Number(tb.arusNominalA ?? tb.arusSekunder) || 0,
    Number(tb.beratKg ?? tb.beratTotal) || 0,
    tb.konstruksi || '-',
    tb.tahunBuat || tb.tahunPembuatan || '-',
    tb.impedansi || '-',
    tb.volumeMinyak || '-',
    tb.type || tb.tipe || '-',
    links?.fotoNametagLamaLink || record.fotoNameplateLamaDriveUrl || '-',
    links?.fotoNametagBaruLink || record.fotoNameplateBaruDriveUrl || '-',
    links?.fotoSebelumLink || record.fotoSebelumDriveUrl || '-',
    links?.fotoSesudahLink || record.fotoSesudahDriveUrl || '-',
    record.namaPengawas || '-',
    record.nipPengawas || '-',
    record.statusApproval || 'PENDING',
    record.namaTlTeknik || '-',
    record.nipTlTeknik || '-',
    record.approvalNotes || '-',
    record.namaManagerUlp || '-',
    record.nipManagerUlp || '-',
    links?.pdfDriveLink || record.pdfDriveUrl || links?.driveFolderUrl || '-',
  ];
}

export function createUlpPengukuranWorksheet(records: PengukuranRecord[]): XLSX.WorkSheet {
  const rows: (string | number)[][] = [
    PENGUKURAN_HEADER_ROW_1,
    PENGUKURAN_HEADER_ROW_2,
    ...records.map((rec, idx) => pengukuranRecordToSheetRow(rec, idx + 1)),
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!merges'] = PENGUKURAN_HEADER_MERGES;
  return ws;
}

export function createManajemenTrafoWorksheet(records: TrafoManagementRecord[]): XLSX.WorkSheet {
  const rows: (string | number)[][] = [
    MANAJEMEN_TRAFO_HEADER_ROW_1,
    MANAJEMEN_TRAFO_HEADER_ROW_2,
    ...records.map((rec, idx) => trafoRecordToSheetRow(rec, idx + 1)),
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!merges'] = MANAJEMEN_TRAFO_HEADER_MERGES;
  return ws;
}

export function buildMasterGarduWorkbookWithUlpSheets(
  masterRows: any[][],
  allRecords: PengukuranRecord[],
  trafoRecords: TrafoManagementRecord[] = []
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  if (Array.isArray(masterRows) && masterRows.length > 0) {
    const masterWs = XLSX.utils.aoa_to_sheet(masterRows);
    XLSX.utils.book_append_sheet(wb, masterWs, 'MASTER_GARDU');
  }

  for (const def of ULP_SHEET_DEFINITIONS) {
    const ulpRecords = allRecords.filter((r) => {
      const u = normalizeUlpKey(r.usid || r.ulp);
      return def.usids.some((k) => normalizeUlpKey(k) === u);
    });
    const ws = createUlpPengukuranWorksheet(ulpRecords);
    XLSX.utils.book_append_sheet(wb, ws, def.sheetName.slice(0, 31));
  }

  const trafoWs = createManajemenTrafoWorksheet(trafoRecords);
  XLSX.utils.book_append_sheet(wb, trafoWs, MANAJEMEN_TRAFO_SHEET_NAME.slice(0, 31));
  return wb;
}
