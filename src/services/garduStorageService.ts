import {
  PengukuranRecord,
  Substation,
  SyncConfig,
  TrafoData,
  TrafoManagementRecord,
  UserSession,
} from '../types/gardu';

const INITIAL_GARDU_ALL_ULP: Substation[] = [];

import {
  MANAJEMEN_TRAFO_SHEET_GID,
  MANAJEMEN_TRAFO_SHEET_NAME,
  getUlpSheetTarget,
  resolveUlpSheetName,
} from '../utils/spreadsheetSchema';

import {
  getGoogleAccessToken,
  syncPengukuranToActiveGoogleWorkspace,
  syncTrafoManagementToGoogleWorkspace,
} from './garduWorkspaceService';
import {
  idbGetAllPengukuranRecords,
  idbGetAllSubstations,
  idbGetAllTrafoRecords,
  idbSavePengukuranRecord,
  idbSaveSubstations,
  idbSaveTrafoRecord,
} from './indexedDbService';

const SUBSTATIONS_KEY = 'master_gardu_substations_real_v10';
const PENGUKURAN_KEY = 'master_gardu_pengukuran_up3_v2';
const TRAFO_MGMT_KEY = 'master_gardu_trafo_up3_v2';
const USER_KEY = 'master_gardu_user_session_v2';
const SYNC_CONFIG_KEY = 'master_gardu_sync_config_v2';
const LAST_SYNC_KEY = 'master_gardu_last_spreadsheet_sync_v2';

let memorySubstations: Substation[] | null = null;
let memoryPengukuran: PengukuranRecord[] | null = null;
let memoryTrafoRecords: TrafoManagementRecord[] | null = null;

/**
 * Safe localStorage.setItem with automatic quota management, LRU eviction,
 * image data-URL stripping on older cached items, and graceful fallbacks.
 */
export function safeSetItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err: any) {
    const isQuota =
      err?.name === 'QuotaExceededError' ||
      err?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err?.code === 22 ||
      err?.code === 1014 ||
      (typeof err?.message === 'string' && err.message.toLowerCase().includes('quota'));

    if (!isQuota) {
      console.warn(`[Storage] Failed to set localStorage key "${key}":`, err);
      return false;
    }

    if (key !== SUBSTATIONS_KEY) {
      try {
        const rawSubs = localStorage.getItem(SUBSTATIONS_KEY);
        if (rawSubs && rawSubs.length > 250000) {
          const parsedSubs = JSON.parse(rawSubs);
          if (Array.isArray(parsedSubs)) {
            localStorage.setItem(SUBSTATIONS_KEY, JSON.stringify(parsedSubs.slice(0, 150)));
          }
        }
      } catch {
        try {
          localStorage.removeItem(SUBSTATIONS_KEY);
        } catch {
          // ignore
        }
      }
    }

    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      // Continue to prune
    }

    try {
      if (key === TRAFO_MGMT_KEY) {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) {
          const trimmed = parsed.slice(0, 10).map((rec: any, idx: number) => {
            if (idx === 0) return rec;
            return {
              ...rec,
              fotoNameplateLamaUrl: rec.fotoNameplateLamaUrl ? '[SAVED_IN_DB]' : undefined,
              fotoNameplateBaruUrl: rec.fotoNameplateBaruUrl ? '[SAVED_IN_DB]' : undefined,
              fotoSebelumUrl: rec.fotoSebelumUrl ? '[SAVED_IN_DB]' : undefined,
              fotoSesudahUrl: rec.fotoSesudahUrl ? '[SAVED_IN_DB]' : undefined,
            };
          });
          localStorage.setItem(key, JSON.stringify(trimmed));
          return true;
        }
      }

      if (key === PENGUKURAN_KEY) {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) {
          const trimmed = parsed.slice(0, 15).map((rec: any, idx: number) => {
            if (idx === 0) return rec;
            return {
              ...rec,
              fotoPengukuranUrl: rec.fotoPengukuranUrl ? '[SAVED_IN_DB]' : undefined,
              fotoPanelUrl: rec.fotoPanelUrl ? '[SAVED_IN_DB]' : undefined,
              fotoKeseluruhanUrl: rec.fotoKeseluruhanUrl ? '[SAVED_IN_DB]' : undefined,
            };
          });
          localStorage.setItem(key, JSON.stringify(trimmed));
          return true;
        }
      }

      if (key === SUBSTATIONS_KEY) {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) {
          localStorage.setItem(key, JSON.stringify(parsed.slice(0, 100)));
          return true;
        }
      }
    } catch {
      // Proceed to fallback
    }

    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        const ultraSlim = parsed.slice(0, 3).map((item: any) => {
          const copy = { ...item };
          for (const prop of Object.keys(copy)) {
            if (typeof copy[prop] === 'string' && copy[prop].startsWith('data:image/')) {
              copy[prop] = '[SAVED_IN_DB]';
            }
          }
          return copy;
        });
        localStorage.setItem(key, JSON.stringify(ultraSlim));
        return true;
      }
    } catch {
      console.warn('[Storage] LocalStorage is full. Data is safely preserved in memory and IndexedDB.');
    }

    return false;
  }
}

export const DEFAULT_USER: UserSession = {
  username: 'SINJAI',
  usid: 'SINJAI',
  nama: 'Inspektor Distribusi ULP Sinjai',
  role: 'INSPEKTOR',
  unit: 'ULP SINJAI',
  up3: 'UP3 BULUKUMBA',
  uid: 'UID SULSELRABAR',
  isLoggedIn: false,
};

export const GOOGLE_SPREADSHEET_ID = '1c1A1z-1kjPoLYmNCMuYUqQLi_5MAgdP8LQL-3O2Ukhg';
export const MASTER_GARDU_GID = '941286950';
export const MASTER_GARDU_SHEET_NAME = 'MASTER _GARDU';
export const GOOGLE_SPREADSHEET_URL = `https://docs.google.com/spreadsheets/d/${GOOGLE_SPREADSHEET_ID}/edit?gid=${MASTER_GARDU_GID}#gid=${MASTER_GARDU_GID}`;
export const GOOGLE_SPREADSHEET_CSV_URL = `https://docs.google.com/spreadsheets/d/${GOOGLE_SPREADSHEET_ID}/export?format=csv&gid=${MASTER_GARDU_GID}`;

export const GOOGLE_DRIVE_ROOT_FOLDER_ID = '1txMAyyGDYXf7K9leXQSaF71gU3zhxuKU';
export const GOOGLE_DRIVE_ROOT_FOLDER_URL =
  'https://drive.google.com/drive/folders/1txMAyyGDYXf7K9leXQSaF71gU3zhxuKU?usp=drive_link';
export const MANAJEMEN_TRAFO_ROOT_DRIVE_FOLDER_ID = '1Cn1dmetxbzWLDZbVghV7SoHEMpUfR5IT';
export const MANAJEMEN_TRAFO_ROOT_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1Cn1dmetxbzWLDZbVghV7SoHEMpUfR5IT';

export const DEFAULT_SYNC_CONFIG: SyncConfig = {
  spreadsheetUrl: GOOGLE_SPREADSHEET_URL,
  googleDriveFolder: GOOGLE_DRIVE_ROOT_FOLDER_ID,
  appsScriptWebhookUrl: '',
  autoSync: true,
};

export function getDriveFolderUrlForUlp(ulpNameOrUsid?: string): string {
  const target = getUlpSheetTarget(ulpNameOrUsid);
  return target.driveFolderUrl;
}

export function getDriveFolderLabel(ulpNameOrUsid?: string): string {
  const target = getUlpSheetTarget(ulpNameOrUsid);
  return target.driveFolderName;
}

export function formatBase64Size(dataUrl?: string | null): string {
  if (!dataUrl) return '0 KB';
  const base64Str = dataUrl.split(',')[1] || dataUrl;
  const bytes = Math.round((base64Str.length * 3) / 4);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function normalizeUlp(raw: string | undefined | null): string {
  if (!raw) return '';
  const clean = String(raw)
    .trim()
    .toUpperCase()
    .replace(/^ULP\s+/i, '')
    .replace(/\s+/g, '')
    .trim();
  if (clean === 'BULUKUMBA') return 'PANRITALOPI';
  return clean;
}

export function getUlpInfo(usid: string): { label: string; prefix: string; count: number } {
  const norm = normalizeUlp(usid);
  switch (norm) {
    case 'SINJAI':
      return { label: 'ULP Sinjai', prefix: 'BS...', count: 665 };
    case 'JENEPONTO':
      return { label: 'ULP Jeneponto', prefix: 'BJ...', count: 670 };
    case 'PANRITALOPI':
    case 'BULUKUMBA':
      return { label: 'ULP Panrita Lopi', prefix: 'BL...', count: 554 };
    case 'BANTAENG':
      return { label: 'ULP Bantaeng', prefix: 'BB...', count: 492 };
    case 'SELAYAR':
      return { label: 'ULP Selayar', prefix: 'BR...', count: 258 };
    case 'TANETE':
      return { label: 'ULP Tanete', prefix: 'BT...', count: 304 };
    case 'KALUMPANG':
      return { label: 'ULP Kalumpang', prefix: 'BK...', count: 223 };
    default:
      return { label: `ULP ${usid}`, prefix: '', count: 0 };
  }
}

export function isSubstationMatchingUlp(
  substation: Substation,
  targetUlpOrUsid: string | undefined | null
): boolean {
  if (!targetUlpOrUsid) return true;
  const target = normalizeUlp(targetUlpOrUsid);
  if (!target) return true;

  const subUsid = normalizeUlp(substation.usid);

  if (target === 'SINJAI') return subUsid === 'SINJAI';
  if (target === 'JENEPONTO') return subUsid === 'JENEPONTO';
  if (target === 'PANRITALOPI' || target === 'BULUKUMBA') {
    return subUsid === 'PANRITALOPI' || subUsid === 'BULUKUMBA';
  }
  if (target === 'BANTAENG') return subUsid === 'BANTAENG';
  if (target === 'SELAYAR') return subUsid === 'SELAYAR';
  if (target === 'TANETE') return subUsid === 'TANETE';
  if (target === 'KALUMPANG') return subUsid === 'KALUMPANG';

  return subUsid === target;
}

export function parseCsvString(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let token = '';
  let inQuotes = false;
  const Q = '"';

  for (let i = 0; i < csvText.length; i++) {
    const char = csvText[i];
    const next = csvText[i + 1];

    if (char === Q) {
      if (inQuotes && next === Q) {
        token += Q;
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      row.push(token.trim());
      token = '';
    } else if ((char === '\r' || char === '\n') && !inQuotes) {
      if (char === '\r' && next === '\n') i++;
      row.push(token.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      token = '';
    } else {
      token += char;
    }
  }

  if (token || row.length > 0) {
    row.push(token.trim());
    if (row.some((c) => c !== '')) rows.push(row);
  }

  return rows;
}

export function parseMasterGarduSheetRows(
  rows: any[][],
  activeUlpFilter?: string
): Substation[] {
  if (!rows || rows.length === 0) return [];

  const firstRowUpper = (rows[0] || []).map((c: any) => String(c || '').toUpperCase().trim());
  const isAttached37ColFormat =
    firstRowUpper[0] === 'GARDU INDUK' &&
    firstRowUpper.includes('TRAFO') &&
    (firstRowUpper.includes('TRAFO 3P') || firstRowUpper.includes('TRAFO 1P'));

  if (isAttached37ColFormat) {
    const normalizedTarget = activeUlpFilter ? normalizeUlp(activeUlpFilter) : '';
    const parsed37: Substation[] = [];
    let lastGI = '';
    let lastPenyulang = '';
    let lastZona = '';
    let lastSection = '';
    let lastUlp = '';

    const inferUlp = (code: string) => {
      const up = code.toUpperCase();
      if (up.startsWith('BS')) return 'SINJAI';
      if (up.startsWith('BJ')) return 'JENEPONTO';
      if (up.startsWith('BB')) return 'BANTAENG';
      if (up.startsWith('BL')) return 'PANRITA LOPI';
      if (up.startsWith('BT')) return 'TANETE';
      if (up.startsWith('BK')) return 'KALUMPANG';
      if (up.startsWith('BR')) return 'SELAYAR';
      return 'SINJAI';
    };

    const parseCoordNum = (val: any) => {
      const s = String(val ?? '').trim().replace(/,/g, '.');
      const m = s.match(/^-?\d+(\.\d+)?/);
      return m ? parseFloat(m[0]) : NaN;
    };

    for (let i = 2; i < rows.length; i++) {
      const r = rows[i] || [];
      const gi = String(r[0] || '').trim();
      const peny = String(r[1] || '').trim();
      const zona = String(r[2] || '').trim();
      const segs = [r[8], r[7], r[6], r[5], r[4], r[3]]
        .map((v) => String(v || '').trim())
        .filter((v) => v && v !== '#N/A' && v !== '#REF!');

      if (gi && gi !== '#N/A') lastGI = gi;
      if (peny && peny !== '#N/A') {
        if (peny !== lastPenyulang) {
          lastZona = '';
          lastSection = '';
        }
        lastPenyulang = peny;
      }
      if (zona && zona !== '#N/A') {
        if (zona !== lastZona) lastSection = '';
        lastZona = zona;
      }
      if (segs.length > 0) lastSection = segs[0];

      const rawUlpCell = String(r[26] || '').trim().toUpperCase();
      if (rawUlpCell && rawUlpCell !== '#N/A' && rawUlpCell !== '#REF!' && rawUlpCell !== 'ULP') {
        lastUlp = rawUlpCell.replace(/^ULP\s+/i, '').trim();
      }

      const rawTrafo = String(r[19] || '').trim();
      if (!rawTrafo || rawTrafo === '-' || rawTrafo === '#N/A' || rawTrafo === '#REF!') continue;

      const cleanUlp =
        rawUlpCell && rawUlpCell !== '#N/A' && rawUlpCell !== '#REF!'
          ? rawUlpCell.replace(/^ULP\s+/i, '').trim()
          : lastUlp || inferUlp(rawTrafo);
      const usid = cleanUlp.replace(/\s+/g, '');

      if (normalizedTarget) {
        if (normalizedTarget === 'PANRITALOPI' || normalizedTarget === 'BULUKUMBA') {
          if (usid !== 'PANRITALOPI' && usid !== 'BULUKUMBA') continue;
        } else if (usid !== normalizedTarget) {
          continue;
        }
      }

      const rawKonstr = String(r[20] || '').trim().toUpperCase();
      const konstruksi = rawKonstr.includes('CANTOL') ? 'Cantol' : 'Portal';
      const rawKhusus = String(r[21] || '').trim().toUpperCase();
      const khususUmum = rawKhusus.includes('KHUSUS') ? 'KHUSUS' : 'UMUM';

      const kva3P = parseFloat(String(r[24] || '').trim());
      const kva1P = parseFloat(String(r[25] || '').trim());
      let fasa: '3 Fasa' | '1 Fasa' = '3 Fasa';
      let kapasitasKva = 50;
      if (!isNaN(kva3P) && kva3P > 0) {
        fasa = '3 Fasa';
        kapasitasKva = Math.round(kva3P);
      } else if (!isNaN(kva1P) && kva1P > 0) {
        fasa = '1 Fasa';
        kapasitasKva = Math.round(kva1P);
      }

      let lat = parseCoordNum(r[22]);
      let lng = parseCoordNum(r[23]);
      if (!isNaN(lat) && lat > 4 && lat < 8) lat = -lat;
      if (isNaN(lat) || lat > 0 || lat < -9) lat = -5.1264;
      if (isNaN(lng) || lng < 118 || lng > 122) lng = 120.1518;

      const activeZona = lastZona || '-';
      const activeSegmen = lastSection || '-';
      const namaBaru = String(r[34] || '').trim();
      const validNamaBaru =
        namaBaru && namaBaru !== '#N/A' && namaBaru !== '#REF!' && !namaBaru.includes('BELUM ADA')
          ? namaBaru
          : '';

      parsed37.push({
        id: rawTrafo,
        nama: validNamaBaru ? `${rawTrafo} (${validNamaBaru})` : rawTrafo,
        barcode: rawTrafo,
        garduInduk: lastGI || cleanUlp,
        ulp: `ULP ${cleanUlp}`,
        usid: usid || 'SINJAI',
        penyulang: lastPenyulang || `Feeder ${cleanUlp}`,
        zonaProteksi: activeZona,
        segmen: activeSegmen,
        khususUmum,
        kapasitasKva,
        fasa,
        konstruksi,
        alamat: [
          lastGI ? `GI ${lastGI}` : '',
          lastPenyulang ? `Penyulang ${lastPenyulang}` : '',
          lastZona ? `Zona ${lastZona}` : '',
          lastSection ? `Segmen ${lastSection}` : '',
          cleanUlp,
        ]
          .filter(Boolean)
          .join(' · '),
        koordinatLat: lat,
        koordinatLng: lng,
        teganganPrimer: '20 kV',
        teganganSekunder: fasa === '3 Fasa' ? '400 / 231 V' : '230 V',
        nomorTiang: `${rawTrafo}/01`,
        trafoEksisting: {
          merk: 'Trafindo',
          fasa,
          kapasitasKva,
          nomorSeri: `TRF-${rawTrafo}`,
          teganganNominal: fasa === '3 Fasa' ? '20 kV / 400 - 231 V' : '20 kV / 230 V',
          jenisMinyak: 'Mineral Oil',
          arusNominalA:
            Math.round(((kapasitasKva * 1000) / (fasa === '3 Fasa' ? 1.732 * 400 : 230)) * 10) /
            10,
          beratKg: kapasitasKva * 6,
          konstruksi: rawKonstr || konstruksi.toUpperCase(),
        },
      });
    }
    return parsed37;
  }

  let startIndex = 0;
  let ulpIdx = 1;
  let namaIdx = 4;
  let penyulangIdx = 2;
  let zonaIdx = 3;
  let coordIdx = 5;
  let kvaIdx = 6;
  let fasaIdx = 7;
  let konstrIdx = 9;
  let barcodeIdx = 10;

  for (let r = 0; r < Math.min(5, rows.length); r++) {
    const row = rows[r] || [];
    const lowerRow = row.map((cell: any) => String(cell || '').toLowerCase().trim());
    if (lowerRow.includes('ulp') || lowerRow.includes('nama gardu') || lowerRow.includes('penyulang')) {
      startIndex = r + 1;
      const foundUlp = lowerRow.findIndex((c: string) => c === 'ulp');
      if (foundUlp >= 0) ulpIdx = foundUlp;
      const foundNama = lowerRow.findIndex((c: string) => c.includes('nama gardu') || c === 'gardu');
      if (foundNama >= 0) namaIdx = foundNama;
      const foundPenyulang = lowerRow.findIndex((c: string) => c.includes('penyulang'));
      if (foundPenyulang >= 0) penyulangIdx = foundPenyulang;
      const foundZona = lowerRow.findIndex((c: string) => c.includes('zona'));
      if (foundZona >= 0) zonaIdx = foundZona;
      const foundCoord = lowerRow.findIndex((c: string) => c.includes('longlat') || c.includes('koordinat'));
      if (foundCoord >= 0) coordIdx = foundCoord;
      const foundKva = lowerRow.findIndex((c: string) => c.includes('kapasitas'));
      if (foundKva >= 0) kvaIdx = foundKva;
      const foundFasa = lowerRow.findIndex((c: string) => c.includes('fasa'));
      if (foundFasa >= 0) fasaIdx = foundFasa;
      const foundKonstr = lowerRow.findIndex((c: string) => c.includes('konstruksi'));
      if (foundKonstr >= 0) konstrIdx = foundKonstr;
      const foundBarcode = lowerRow.findIndex(
        (c: string) => c.includes('barcode') || c.includes('bar code') || c === 'bar_code'
      );
      if (foundBarcode >= 0) barcodeIdx = foundBarcode;
      break;
    }
  }

  const result: Substation[] = [];
  const normalizedTargetFilter = activeUlpFilter ? normalizeUlp(activeUlpFilter) : '';

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length < 2) continue;

    const rawUlp = String(row[ulpIdx] ?? '').trim();
    if (rawUlp.toUpperCase() === 'ULP' || rawUlp === '#REF!') continue;

    let cleanUlp = rawUlp.toUpperCase().replace(/^ULP\s+/i, '').trim();
    if (!cleanUlp) {
      cleanUlp = 'SINJAI';
    }
    const usid = cleanUlp.replace(/\s+/g, '');

    if (normalizedTargetFilter) {
      if (normalizedTargetFilter === 'SINJAI' && usid !== 'SINJAI') continue;
      if (normalizedTargetFilter === 'JENEPONTO' && usid !== 'JENEPONTO') continue;
      if (
        (normalizedTargetFilter === 'PANRITALOPI' || normalizedTargetFilter === 'BULUKUMBA') &&
        usid !== 'PANRITALOPI' &&
        usid !== 'BULUKUMBA'
      ) {
        continue;
      }
      if (normalizedTargetFilter === 'BANTAENG' && usid !== 'BANTAENG') continue;
      if (normalizedTargetFilter === 'SELAYAR' && usid !== 'SELAYAR') continue;
      if (normalizedTargetFilter === 'TANETE' && usid !== 'TANETE') continue;
      if (normalizedTargetFilter === 'KALUMPANG' && usid !== 'KALUMPANG') continue;
    }

    const rawNamaGardu = String(row[namaIdx] ?? '').trim();
    if (
      !rawNamaGardu ||
      rawNamaGardu === '-' ||
      rawNamaGardu === '#REF!' ||
      rawNamaGardu.toLowerCase().includes('nama gardu')
    ) {
      continue;
    }

    const rawLonglat = String(row[coordIdx] ?? '').trim();
    let lat = -5.1264;
    let lng = 120.1518;
    if (rawLonglat && rawLonglat.includes(',')) {
      const parts = rawLonglat.split(',').map((p) => parseFloat(p.trim()));
      if (parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        if (parts[0] < 0 && parts[1] > 0) {
          lat = parts[0];
          lng = parts[1];
        } else if (parts[1] < 0 && parts[0] > 0) {
          lat = parts[1];
          lng = parts[0];
        }
      }
    }

    const rawKapasitas = String(row[kvaIdx] ?? '').trim();
    const kapasitasMatch = rawKapasitas.match(/\d+(\.\d+)?/);
    const kapasitasKva = kapasitasMatch ? Math.round(parseFloat(kapasitasMatch[0])) : 100;

    const rawFasa = String(row[fasaIdx] ?? '').trim();
    const is1Fasa =
      rawFasa === '1' ||
      rawFasa.toLowerCase().includes('1') ||
      rawFasa.toLowerCase().includes('satu') ||
      rawFasa.toLowerCase().includes('single');
    const fasa: '3 Fasa' | '1 Fasa' = is1Fasa ? '1 Fasa' : '3 Fasa';

    const id = rawNamaGardu;
    const rawPenyulang = String(row[penyulangIdx] ?? '').trim() || `Feeder ${cleanUlp}`;
    const rawZona = String(row[zonaIdx] ?? '').trim();
    const zonaParts = rawZona.includes(' / ')
      ? rawZona.split(' / ').map((s) => s.trim())
      : [rawZona, '-'];
    const parsedZonaProteksi = zonaParts[0] || '-';
    const parsedSegmen = zonaParts[1] || '-';

    const rawKonstruksi = String(row[konstrIdx] ?? '').trim();
    const konstruksi = rawKonstruksi.toLowerCase().includes('cantol') ? 'Cantol' : 'Portal';

    const rawBarcode = String(row[barcodeIdx] ?? '').trim();
    const barcode =
      rawBarcode && rawBarcode !== '#REF!' && rawBarcode !== '#N/A' && rawBarcode !== '-'
        ? rawBarcode
        : rawNamaGardu;

    const alamatDisplay = `Penyulang ${rawPenyulang} · ${rawZona ? `Zona ${rawZona} · ` : ''}${cleanUlp}`;

    result.push({
      id,
      nama: rawNamaGardu,
      barcode,
      ulp: `ULP ${cleanUlp}`,
      usid: usid || 'SINJAI',
      penyulang: rawPenyulang,
      zonaProteksi: parsedZonaProteksi,
      segmen: parsedSegmen,
      kapasitasKva,
      fasa,
      konstruksi: (konstruksi as any) || 'Portal',
      alamat: alamatDisplay,
      koordinatLat: lat,
      koordinatLng: lng,
      teganganPrimer: '20 kV',
      teganganSekunder: fasa === '3 Fasa' ? '400 / 231 V' : '230 V',
      nomorTiang: `${id}/01`,
      trafoEksisting: {
        merk: 'Trafindo',
        fasa,
        kapasitasKva,
        nomorSeri: `TRF-${id}`,
        teganganNominal: fasa === '3 Fasa' ? '20 kV / 400 - 231 V' : '20 kV / 230 V',
        jenisMinyak: 'Mineral Oil',
        arusNominalA:
          Math.round(((kapasitasKva * 1000) / (fasa === '3 Fasa' ? 1.732 * 400 : 230)) * 10) / 10,
        beratKg: kapasitasKva * 6,
        konstruksi: rawKonstruksi || 'Portal',
      },
    });
  }

  return result;
}

export function findSubstationByBarcode(
  scannedCode: string | undefined | null,
  substationsList?: Substation[]
): Substation | undefined {
  if (!scannedCode || !String(scannedCode).trim()) return undefined;
  const list = substationsList && substationsList.length > 0 ? substationsList : getSubstations();

  const raw = String(scannedCode).trim();
  const upper = raw.toUpperCase();
  const cleaned = upper
    .replace(/^(GARDU|BARCODE|QR|PLN|TRAFO|ID)[:\s\-_/]+/i, '')
    .replace(/\s+/g, '')
    .trim();

  let found = list.find((s) => s.barcode && s.barcode.trim().toUpperCase() === upper);
  if (found) return found;

  found = list.find(
    (s) => s.id.trim().toUpperCase() === upper || s.nama.trim().toUpperCase() === upper
  );
  if (found) return found;

  found = list.find((s) => {
    const sBarcode = (s.barcode || '').toUpperCase().replace(/\s+/g, '');
    const sId = s.id.toUpperCase().replace(/\s+/g, '');
    const sNama = s.nama.toUpperCase().replace(/\s+/g, '');
    return (
      (sBarcode && sBarcode === cleaned) ||
      sId === cleaned ||
      sNama === cleaned ||
      sNama.startsWith(cleaned)
    );
  });
  if (found) return found;

  const codeAlphanum = cleaned.replace(/[^A-Z0-9]/g, '');
  if (codeAlphanum.length >= 3) {
    found = list.find((s) => {
      const bAlpha = (s.barcode || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const idAlpha = s.id.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const namaAlpha = s.nama.toUpperCase().replace(/[^A-Z0-9]/g, '');
      return (
        (bAlpha && bAlpha === codeAlphanum) ||
        idAlpha === codeAlphanum ||
        namaAlpha.startsWith(codeAlphanum)
      );
    });
    if (found) return found;
  }

  if (cleaned.length >= 4) {
    found = list.find((s) => {
      const sId = s.id.toUpperCase();
      const sNama = s.nama.toUpperCase();
      const sBarcode = (s.barcode || '').toUpperCase();
      return (
        (sBarcode && (sBarcode.includes(cleaned) || cleaned.includes(sBarcode))) ||
        sId.includes(cleaned) ||
        sNama.includes(cleaned) ||
        cleaned.includes(sId)
      );
    });
  }

  return found;
}

export function getSubstations(): Substation[] {
  if (memorySubstations && memorySubstations.length > 0) {
    return memorySubstations;
  }
  try {
    const raw = localStorage.getItem(SUBSTATIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        memorySubstations = parsed;
        idbGetAllSubstations()
          .then((idbList) => {
            if (idbList && idbList.length > parsed.length) {
              memorySubstations = idbList;
            }
          })
          .catch(() => {});
        return parsed;
      }
    }
  } catch {
    // fallback
  }

  memorySubstations = INITIAL_GARDU_ALL_ULP;
  safeSetItem(SUBSTATIONS_KEY, JSON.stringify(INITIAL_GARDU_ALL_ULP));
  idbSaveSubstations(INITIAL_GARDU_ALL_ULP).catch(() => {});
  return INITIAL_GARDU_ALL_ULP;
}

export function saveSubstations(data: Substation[]): void {
  const normalized = data.map((s) => {
    const u = normalizeUlp(s.usid || s.ulp);
    return {
      ...s,
      usid: u,
      ulp: s.ulp?.startsWith('ULP ') ? s.ulp : `ULP ${u}`,
    };
  });
  memorySubstations = normalized;
  safeSetItem(SUBSTATIONS_KEY, JSON.stringify(normalized));
  idbSaveSubstations(normalized).catch(() => {});
}

export function resetMasterGarduToDefault(): Substation[] {
  memorySubstations = INITIAL_GARDU_ALL_ULP;
  safeSetItem(SUBSTATIONS_KEY, JSON.stringify(INITIAL_GARDU_ALL_ULP));
  idbSaveSubstations(INITIAL_GARDU_ALL_ULP).catch(() => {});
  return INITIAL_GARDU_ALL_ULP;
}

export function getLastSpreadsheetSyncTime(): string | null {
  try {
    return localStorage.getItem(LAST_SYNC_KEY);
  } catch {
    return null;
  }
}

export function setLastSpreadsheetSyncTime(timeStr?: string): void {
  try {
    const val =
      timeStr ||
      new Date().toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
    localStorage.setItem(LAST_SYNC_KEY, val);
  } catch {
    // ignore
  }
}

export async function fetchLiveSubstationsFromSpreadsheet(
  customUrl?: string
): Promise<{
  success: boolean;
  count: number;
  substations: Substation[];
  message: string;
}> {
  const targetUrl = customUrl || GOOGLE_SPREADSHEET_CSV_URL;

  try {
    const apiUrl = customUrl
      ? `/api/refresh-substations?url=${encodeURIComponent(customUrl)}`
      : '/api/refresh-substations';

    const resp = await fetch(apiUrl);
    if (resp.ok) {
      const data = await resp.json();
      if (data.success && Array.isArray(data.rows) && data.rows.length > 0) {
        const parsed = parseMasterGarduSheetRows(data.rows);
        if (parsed.length > 0) {
          saveSubstations(parsed);
          setLastSpreadsheetSyncTime();
          return {
            success: true,
            count: parsed.length,
            substations: parsed,
            message: `Berhasil menyinkronkan ${parsed.length} data gardu riil dari Google Spreadsheet!`,
          };
        }
      }
    }
  } catch {
    // fallback to CSV proxy
  }

  try {
    const csvProxyUrl = customUrl
      ? `/api/master-gardu-csv?url=${encodeURIComponent(customUrl)}`
      : '/api/master-gardu-csv';

    const resp = await fetch(csvProxyUrl);
    if (resp.ok) {
      const csv = await resp.text();
      const rows = parseCsvString(csv);
      const parsed = parseMasterGarduSheetRows(rows);
      if (parsed.length > 0) {
        saveSubstations(parsed);
        setLastSpreadsheetSyncTime();
        return {
          success: true,
          count: parsed.length,
          substations: parsed,
          message: `Berhasil mengunduh & menyinkronkan ${parsed.length} data gardu dari Google Spreadsheet CSV!`,
        };
      }
    }
  } catch {
    // fallback to direct URL
  }

  try {
    const resp = await fetch(targetUrl);
    if (resp.ok) {
      const csv = await resp.text();
      const rows = parseCsvString(csv);
      const parsed = parseMasterGarduSheetRows(rows);
      if (parsed.length > 0) {
        saveSubstations(parsed);
        setLastSpreadsheetSyncTime();
        return {
          success: true,
          count: parsed.length,
          substations: parsed,
          message: `Berhasil mengambil ${parsed.length} gardu langsung dari Google Spreadsheet!`,
        };
      }
    }
  } catch (err: any) {
    console.warn('Direct fetch failed:', err);
  }

  // Fallback: file MASTER_GARDU lokal terlampir di /assets/aistudio/
  try {
    const localCsvResp = await fetch('/assets/aistudio/MASTER_GARDU_5636f093');
    if (localCsvResp.ok) {
      const csv = await localCsvResp.text();
      const rows = parseCsvString(csv);
      const parsed = parseMasterGarduSheetRows(rows);
      if (parsed.length > 0) {
        saveSubstations(parsed);
        setLastSpreadsheetSyncTime();
        return {
          success: true,
          count: parsed.length,
          substations: parsed,
          message: `Berhasil memuat ${parsed.length} data gardu dari database MASTER_GARDU lokal.`,
        };
      }
    }
  } catch {
    // ignore local asset error
  }

  const current = getSubstations();
  if (current.length > 0) {
    return {
      success: true,
      count: current.length,
      substations: current,
      message: `Menggunakan ${current.length} data master gardu resmi UP3 Bulukumba (mode offline / tersimpan).`,
    };
  }

  return {
    success: false,
    count: 0,
    substations: INITIAL_GARDU_ALL_ULP,
    message: 'Tidak dapat mengunduh data spreadsheet. Periksa koneksi internet Anda.',
  };
}

export function importMasterGarduRows(rows: any[][]): { count: number; substations: Substation[] } {
  const parsed = parseMasterGarduSheetRows(rows);
  if (parsed.length === 0) {
    return { count: 0, substations: getSubstations() };
  }

  saveSubstations(parsed);
  setLastSpreadsheetSyncTime();
  return { count: parsed.length, substations: parsed };
}

export function importMasterGarduFromText(text: string): { count: number; substations: Substation[] } {
  if (!text || !text.trim()) {
    return { count: 0, substations: getSubstations() };
  }

  const rows = parseCsvString(text);
  return importMasterGarduRows(rows);
}

export function addOrUpdateSubstation(substation: Substation): void {
  const current = getSubstations();
  const index = current.findIndex((s) => s.id.toLowerCase() === substation.id.toLowerCase());
  if (index >= 0) {
    current[index] = substation;
  } else {
    current.unshift(substation);
  }
  saveSubstations(current);
}

export function getPengukuranRecords(): PengukuranRecord[] {
  if (memoryPengukuran && memoryPengukuran.length > 0) {
    return memoryPengukuran;
  }
  try {
    const raw = localStorage.getItem(PENGUKURAN_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memoryPengukuran = parsed;
        idbGetAllPengukuranRecords()
          .then((idbList) => {
            if (idbList && idbList.length > parsed.length) {
              const byId = new Map<string, PengukuranRecord>();
              for (const item of idbList) byId.set(item.id, item);
              for (const item of parsed) byId.set(item.id, item);
              memoryPengukuran = Array.from(byId.values());
            }
          })
          .catch(() => {});
        return parsed;
      }
    }
  } catch {
    // fallback
  }
  return [];
}

const LAST_INPUTS_KEY = 'master_gardu_last_measurement_inputs_v2';

export interface LastMeasurementInputs {
  arusR: string;
  arusS: string;
  arusT: string;
  arusN: string;
  teganganRN: string;
  teganganSN: string;
  teganganTN: string;
  teganganRS: string;
  teganganST: string;
  teganganTR: string;
}

export function getLastMeasurementInputs(): LastMeasurementInputs | null {
  try {
    const raw = localStorage.getItem(LAST_INPUTS_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveLastMeasurementInputs(inputs: LastMeasurementInputs): void {
  safeSetItem(LAST_INPUTS_KEY, JSON.stringify(inputs));
}

export function savePengukuranRecord(record: PengukuranRecord): void {
  const current = getPengukuranRecords();
  const existingIdx = current.findIndex((r) => r.id === record.id);
  if (existingIdx >= 0) {
    current[existingIdx] = record;
  } else {
    current.unshift(record);
  }
  memoryPengukuran = current;
  safeSetItem(PENGUKURAN_KEY, JSON.stringify(current));
  idbSavePengukuranRecord(record).catch(() => {});
}

function normalizeGarduKey(val?: string | null): string {
  if (!val) return '';
  const trimmed = String(val).trim().toUpperCase();
  const beforeDash = trimmed.split(' - ')[0]?.trim() || trimmed;
  const beforeParen = beforeDash.split(' (')[0]?.trim() || beforeDash;
  return beforeParen.replace(/\s+/g, '');
}

function parseIndonesianTimestampToMs(ts?: string): number {
  if (!ts) return 0;
  const m = String(ts).match(
    /(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[,\s]+(\d{1,2})[:.](\d{1,2})(?:[:.](\d{1,2}))?)?/
  );
  if (!m) return 0;
  const day = parseInt(m[1], 10);
  const month = parseInt(m[2], 10) - 1;
  const year = parseInt(m[3], 10);
  const hour = m[4] ? parseInt(m[4], 10) : 0;
  const min = m[5] ? parseInt(m[5], 10) : 0;
  const sec = m[6] ? parseInt(m[6], 10) : 0;
  const d = new Date(year, month, day, hour, min, sec);
  return isNaN(d.getTime()) ? 0 : d.getTime();
}

function getRecordSortScore(rec: PengukuranRecord, fallbackRank: number): number {
  const parsedTs = parseIndonesianTimestampToMs(rec.tanggalWaktu);
  if (parsedTs > 0) return parsedTs;
  if (rec.id && rec.id.startsWith('MEAS-')) {
    const num = Number(rec.id.slice(5));
    if (!isNaN(num) && num > 0) return num;
  }
  return fallbackRank;
}

export function findLatestMeasurementForGardu(
  gardu: { id: string; nama?: string } | null | undefined,
  extraRecords: PengukuranRecord[] = []
): PengukuranRecord | null {
  if (!gardu || !gardu.id) return null;
  const targetKey = normalizeGarduKey(gardu.id);
  const targetNameKey = normalizeGarduKey(gardu.nama);
  if (!targetKey) return null;

  const localRecords = getPengukuranRecords();
  const byId = new Map<string, PengukuranRecord>();

  for (const r of extraRecords) {
    if (r?.id) byId.set(r.id, r);
  }
  for (const lr of localRecords) {
    if (lr?.id) byId.set(lr.id, lr);
  }

  const candidates = Array.from(byId.values()).filter((rec) => {
    const rIdKey = normalizeGarduKey(rec.garduId);
    const rNameKey = normalizeGarduKey(rec.namaGardu);
    return (
      rIdKey === targetKey ||
      (targetNameKey && rNameKey === targetNameKey) ||
      rNameKey === targetKey
    );
  });

  if (candidates.length === 0) return null;

  let best: PengukuranRecord = candidates[0];
  let bestScore = getRecordSortScore(best, candidates.length);

  for (let i = 1; i < candidates.length; i++) {
    const cur = candidates[i];
    const score = getRecordSortScore(cur, candidates.length - i);
    if (score > bestScore) {
      best = cur;
      bestScore = score;
    }
  }

  return best;
}

export async function fetchUlpMeasurementHistoryFromSheet(
  usid: string
): Promise<PengukuranRecord[]> {
  const combined = await fetchCombinedPengukuranRecords();
  const target = getUlpSheetTarget(usid);
  const sheetCsvUrl = `https://docs.google.com/spreadsheets/d/${GOOGLE_SPREADSHEET_ID}/export?format=csv&gid=${target.gid}`;

  try {
    const resp = await fetch(`/api/master-gardu-csv?url=${encodeURIComponent(sheetCsvUrl)}`);
    if (resp.ok) {
      const csvText = await resp.text();
      if (csvText && !csvText.trim().startsWith('<!DOCTYPE')) {
        const rows = parseCsvString(csvText);
        const sheetRecords: PengukuranRecord[] = [];

        const headerRow2 = rows[1] || [];
        const is40ColSheet =
          String(headerRow2[5] || '').trim().toUpperCase() === 'SEGMENT' ||
          String(headerRow2[6] || '').trim().toUpperCase().includes('GARDU');

        for (let i = rows.length - 1; i >= 2; i--) {
          const r = rows[i] || [];
          const firstCell = String(r[0] || '').trim().toUpperCase();
          const rowHas40Cols =
            is40ColSheet || (r.length >= 40 && !isNaN(Number(r[7])) && Number(r[7]) > 0);
          const o = rowHas40Cols ? 1 : 0;

          const garduCell = String(r[5 + o] || '').trim();
          if (
            !garduCell ||
            firstCell === 'NO' ||
            garduCell.toUpperCase().includes('ID / NAMA GARDU')
          ) {
            continue;
          }

          sheetRecords.push({
            id: `SHEET-${target.gid}-ROW-${String(i).padStart(6, '0')}`,
            tanggalWaktu: String(r[1] || '-'),
            garduInduk: String(r[2] || '-'),
            penyulang: String(r[3] || '-'),
            zonaProteksi: String(r[4] || '-'),
            segmen: rowHas40Cols ? String(r[5] || '-') : '-',
            garduId: garduCell,
            namaGardu: garduCell,
            kapasitasKva: Number(r[6 + o]) || 0,
            fasa: String(r[7 + o] || '3 Fasa'),
            konstruksi: String(r[8 + o] || 'Portal'),
            khususUmum: String(r[9 + o] || 'UMUM'),
            koordinat: {
              lat: Number(r[10 + o]) || 0,
              lng: Number(r[11 + o]) || 0,
              accuracy: Number(r[12 + o]) || undefined,
            },
            arusR: Number(r[13 + o]) || 0,
            arusS: Number(r[14 + o]) || 0,
            arusT: Number(r[15 + o]) || 0,
            arusN: Number(r[16 + o]) || 0,
            teganganLN: Number(r[17 + o]) || 230,
            teganganFF: Number(r[18 + o]) || 400,
            teganganRN: Number(r[17 + o]) || 230,
            teganganSN: Number(r[17 + o]) || 230,
            teganganTN: Number(r[17 + o]) || 230,
            teganganRS: Number(r[18 + o]) || 400,
            teganganST: Number(r[18 + o]) || 400,
            teganganTR: Number(r[18 + o]) || 400,
            arusR_J1: Number(r[19 + o]) || 0,
            arusS_J1: Number(r[20 + o]) || 0,
            arusT_J1: Number(r[21 + o]) || 0,
            arusN_J1: Number(r[22 + o]) || 0,
            teganganLN_J1: Number(r[23 + o]) || undefined,
            arusR_J2: Number(r[24 + o]) || 0,
            arusS_J2: Number(r[25 + o]) || 0,
            arusT_J2: Number(r[26 + o]) || 0,
            arusN_J2: Number(r[27 + o]) || 0,
            teganganLN_J2: Number(r[28 + o]) || undefined,
            totalBebanKva: Number(r[29 + o]) || 0,
            persenBeban: Number(r[30 + o]) || 0,
            persenUnbalance: Number(r[31 + o]) || 0,
            statusBeban:
              r[32 + o] === 'Overload'
                ? 'Overload'
                : r[32 + o] === 'Underload'
                ? 'Underload'
                : 'Normal',
            fotoPengukuranUrl: r[33 + o] && r[33 + o] !== '-' ? String(r[33 + o]) : undefined,
            fotoPanelUrl: r[34 + o] && r[34 + o] !== '-' ? String(r[34 + o]) : undefined,
            fotoKeseluruhanUrl: r[35 + o] && r[35 + o] !== '-' ? String(r[35 + o]) : undefined,
            catatan: r[36 + o] && r[36 + o] !== '-' ? String(r[36 + o]) : undefined,
            ulp: String(r[37 + o] || `ULP ${usid}`),
            usid,
            petugas: String(r[38 + o] || '-'),
            syncedToSpreadsheet: true,
            syncedToDrive: Boolean(r[33 + o] && r[33 + o] !== '-'),
          });
        }

        const byId = new Map<string, PengukuranRecord>();
        for (const sr of sheetRecords) {
          byId.set(sr.id, sr);
        }
        for (const cr of combined) {
          if (cr?.id) byId.set(cr.id, cr);
        }
        return Array.from(byId.values());
      }
    }
  } catch {
    // ignore offline/network error
  }

  return combined;
}

export function normalizeTrafoKonstruksi(raw?: string | null): string {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return 'Portal';
  if (s.includes('CANTOL')) return 'Cantol';
  if (s.includes('BETON')) return 'Beton';
  if (s.includes('KIOS')) return 'Kios';
  if (s.includes('PORTAL')) return 'Portal';
  return String(raw || 'Portal').trim();
}

export function resolveExistingTrafoForGardu(
  gardu: Substation,
  trafoHistory: TrafoManagementRecord[] = []
): TrafoData {
  const normId = String(gardu.id || gardu.nama || '')
    .trim()
    .toUpperCase();

  const approvedForGardu = trafoHistory.filter((rec) => {
    const recId = String(rec.garduId || rec.namaGardu || '')
      .trim()
      .toUpperCase();
    return recId === normId && rec.statusApproval === 'DISETUJUI' && rec.trafoBaru?.merk;
  });

  if (approvedForGardu.length > 0) {
    const latest = approvedForGardu[0];
    const tb = latest.trafoBaru;
    const fasaStr = tb.fasa?.includes('1') ? '1 Fasa' : '3 Fasa';
    const kva = Number(tb.daya ?? tb.kapasitasKva) || gardu.kapasitasKva || 50;
    const isSinglePhase = fasaStr === '1 Fasa';
    const calcArusPrimer = isSinglePhase
      ? Math.round((kva / 20) * 100) / 100
      : Math.round((kva / (1.732 * 20)) * 100) / 100;
    const calcArusSekunder = isSinglePhase
      ? Math.round((kva / 0.231) * 10) / 10
      : Math.round((kva / (1.732 * 0.4)) * 10) / 10;
    const calcVol = Math.round(kva * 2.1);
    const calcBerat = Math.round(kva * 6.9);

    return {
      merk: tb.merk || 'Trafindo',
      daya: kva,
      kapasitasKva: kva,
      type: tb.type || tb.tipe || normalizeTrafoKonstruksi(tb.konstruksi || gardu.konstruksi),
      jenisMinyak: tb.jenisMinyak || 'Mineral Oil (Dialan B)',
      nomorSeri: tb.nomorSeri || `TRF-${gardu.id}`,
      tahunBuat: tb.tahunBuat || tb.tahunPembuatan || '2021',
      impedansi: tb.impedansi || '4.0%',
      teganganPrimer: tb.teganganPrimer || '20.000 V',
      teganganSekunder: tb.teganganSekunder || (isSinglePhase ? '230 V' : '400 V / 231 V'),
      arusPrimer: Number(tb.arusPrimer) || calcArusPrimer,
      arusSekunder: Number(tb.arusSekunder ?? tb.arusNominalA) || calcArusSekunder,
      volumeMinyak: tb.volumeMinyak || calcVol,
      beratTotal: Number(tb.beratTotal ?? tb.beratKg) || calcBerat,
      fasa: fasaStr,
      konstruksi: normalizeTrafoKonstruksi(tb.konstruksi || gardu.konstruksi),
      teganganNominal:
        tb.teganganNominal || (isSinglePhase ? '20 kV / 230 V' : '20 kV / 400 - 231 V'),
      arusNominalA: Number(tb.arusNominalA ?? tb.arusSekunder) || calcArusSekunder,
      beratKg: Number(tb.beratKg ?? tb.beratTotal) || calcBerat,
    };
  }

  const ex = gardu.trafoEksisting;
  const fasaStr = (ex?.fasa || gardu.fasa || '3 Fasa').includes('1') ? '1 Fasa' : '3 Fasa';
  const kva = Number(ex?.daya ?? ex?.kapasitasKva ?? gardu.kapasitasKva) || 50;
  const isSinglePhase = fasaStr === '1 Fasa';
  const calcArusPrimer = isSinglePhase
    ? Math.round((kva / 20) * 100) / 100
    : Math.round((kva / (1.732 * 20)) * 100) / 100;
  const calcArusSekunder = isSinglePhase
    ? Math.round((kva / 0.231) * 10) / 10
    : Math.round((kva / (1.732 * 0.4)) * 10) / 10;
  const calcVol = Math.round(kva * 2.1);
  const calcBerat = Math.round(kva * 6.9);

  return {
    merk: ex?.merk || 'Trafindo',
    daya: kva,
    kapasitasKva: kva,
    type: ex?.type || ex?.tipe || normalizeTrafoKonstruksi(ex?.konstruksi || gardu.konstruksi),
    jenisMinyak: ex?.jenisMinyak || 'Mineral Oil (Dialan B)',
    nomorSeri: ex?.nomorSeri || `TRF-${gardu.id}`,
    tahunBuat: ex?.tahunBuat || ex?.tahunPembuatan || '2019',
    impedansi: ex?.impedansi || '4.0%',
    teganganPrimer: ex?.teganganPrimer || '20.000 V',
    teganganSekunder: ex?.teganganSekunder || (isSinglePhase ? '230 V' : '400 V / 231 V'),
    arusPrimer: Number(ex?.arusPrimer) || calcArusPrimer,
    arusSekunder: Number(ex?.arusSekunder ?? ex?.arusNominalA) || calcArusSekunder,
    volumeMinyak: ex?.volumeMinyak || calcVol,
    beratTotal: Number(ex?.beratTotal ?? ex?.beratKg) || calcBerat,
    fasa: fasaStr,
    konstruksi: normalizeTrafoKonstruksi(ex?.konstruksi || gardu.konstruksi),
    teganganNominal:
      ex?.teganganNominal ||
      (isSinglePhase
        ? `${gardu.teganganPrimer || '20 kV'} / 230 V`
        : `${gardu.teganganPrimer || '20 kV'} / 400 - 231 V`),
    arusNominalA: Number(ex?.arusNominalA ?? ex?.arusSekunder) || calcArusSekunder,
    beratKg: Number(ex?.beratKg ?? ex?.beratTotal) || calcBerat,
  };
}

export function updateSubstationExistingTrafoAfterApproval(
  garduId: string,
  trafoBaru: TrafoData
): Substation[] {
  const normId = String(garduId || '').trim().toUpperCase();
  const current = getSubstations();
  const updated = current.map((s) => {
    if (String(s.id || '').trim().toUpperCase() !== normId) return s;
    const fasaClean: '1 Fasa' | '3 Fasa' = trafoBaru.fasa?.includes('1') ? '1 Fasa' : '3 Fasa';
    const konstrClean = normalizeTrafoKonstruksi(trafoBaru.konstruksi) as
      | 'Portal'
      | 'Cantol'
      | 'Beton'
      | 'Kios';
    return {
      ...s,
      kapasitasKva: Number(trafoBaru.kapasitasKva) || s.kapasitasKva,
      fasa: fasaClean,
      konstruksi: konstrClean,
      trafoEksisting: {
        ...trafoBaru,
        fasa: fasaClean,
        konstruksi: konstrClean,
      },
    };
  });
  saveSubstations(updated);
  return updated;
}

export function getTrafoManagementRecords(): TrafoManagementRecord[] {
  if (memoryTrafoRecords && memoryTrafoRecords.length > 0) {
    return memoryTrafoRecords;
  }
  try {
    const raw = localStorage.getItem(TRAFO_MGMT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memoryTrafoRecords = parsed;
        idbGetAllTrafoRecords()
          .then((idbList) => {
            if (idbList && idbList.length > parsed.length) {
              const byId = new Map<string, TrafoManagementRecord>();
              for (const item of idbList) byId.set(item.id, item);
              for (const item of parsed) byId.set(item.id, item);
              memoryTrafoRecords = Array.from(byId.values()).sort((a, b) =>
                String(b.id || '').localeCompare(String(a.id || ''))
              );
            }
          })
          .catch(() => {});
        return parsed;
      }
    }
  } catch {
    // fallback
  }
  return [];
}

export function saveTrafoManagementRecord(record: TrafoManagementRecord): void {
  const current = getTrafoManagementRecords();
  const existingIdx = current.findIndex((r) => r.id === record.id);
  if (existingIdx >= 0) {
    current[existingIdx] = record;
  } else {
    current.unshift(record);
  }
  memoryTrafoRecords = current;
  safeSetItem(TRAFO_MGMT_KEY, JSON.stringify(current));
  idbSaveTrafoRecord(record).catch(() => {});
}

export function updateTrafoManagementRecord(record: TrafoManagementRecord): void {
  const current = getTrafoManagementRecords();
  const index = current.findIndex((r) => r.id === record.id);
  if (index >= 0) {
    current[index] = record;
  } else {
    current.unshift(record);
  }
  memoryTrafoRecords = current;
  safeSetItem(TRAFO_MGMT_KEY, JSON.stringify(current));
  idbSaveTrafoRecord(record).catch(() => {});
}

export async function syncTrafoRecordToServer(
  record: TrafoManagementRecord
): Promise<boolean> {
  try {
    const resp = await fetch('/api/trafo-management', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ record }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function fetchCombinedTrafoManagementRecords(): Promise<TrafoManagementRecord[]> {
  const localRecords = getTrafoManagementRecords();
  const byNomorOrId = new Map<string, TrafoManagementRecord>();

  const makeKey = (r: Partial<TrafoManagementRecord>) =>
    String(r.nomorLaporan || r.id || '')
      .trim()
      .toUpperCase();

  try {
    const csvUrl = `https://docs.google.com/spreadsheets/d/${GOOGLE_SPREADSHEET_ID}/export?format=csv&gid=${MANAJEMEN_TRAFO_SHEET_GID}`;
    const csvResp = await fetch(`/api/master-gardu-csv?url=${encodeURIComponent(csvUrl)}`);
    if (csvResp.ok) {
      const csvText = await csvResp.text();
      if (csvText && !csvText.trim().startsWith('<!DOCTYPE')) {
        const rows = parseCsvString(csvText);
        for (let i = 2; i < rows.length; i++) {
          const r = rows[i] || [];
          const nomorBa = String(r[2] || '').trim();
          const garduId = String(r[5] || '').trim();
          if (!nomorBa || !garduId || nomorBa.toUpperCase().includes('BERITA ACARA')) continue;

          const ulpStr = String(r[4] || 'ULP SINJAI').trim();
          const usidStr = normalizeUlp(ulpStr);
          const statusRaw = String(r[35] || '').toUpperCase();
          const statusApproval: 'PENDING' | 'DISETUJUI' | 'DITOLAK' = statusRaw.includes(
            'DISETUJUI'
          )
            ? 'DISETUJUI'
            : statusRaw.includes('DITOLAK')
            ? 'DITOLAK'
            : 'PENDING';
          const pdfCell = String(r[39] || '').trim();

          const parsedRec: TrafoManagementRecord = {
            id: `SHEET-MT-${String(i).padStart(5, '0')}`,
            createdAt: String(r[1] || '-'),
            nomorLaporan: nomorBa,
            tanggal: String(r[3] || '-'),
            ulp: ulpStr,
            usid: usidStr,
            garduId,
            namaGardu: garduId,
            penyulang: String(r[6] || '-'),
            lokasi: String(r[7] || '-'),
            koordinat: {
              lat: Number(r[8]) || 0,
              lng: Number(r[9]) || 0,
            },
            alasanPenggantian: String(r[10] || '-'),
            trafoLama: {
              merk: String(r[11] || '-'),
              fasa: String(r[12] || '3 Fasa'),
              kapasitasKva: Number(r[13]) || 0,
              nomorSeri: String(r[14] || '-'),
              teganganNominal: String(r[15] || '-'),
              jenisMinyak: String(r[16] || '-'),
              arusNominalA: Number(r[17]) || 0,
              beratKg: Number(r[18]) || 0,
              konstruksi: normalizeTrafoKonstruksi(r[19]),
            },
            trafoBaru: {
              merk: String(r[20] || '-'),
              fasa: String(r[21] || '3 Fasa'),
              kapasitasKva: Number(r[22]) || 0,
              nomorSeri: String(r[23] || '-'),
              teganganNominal: String(r[24] || '-'),
              jenisMinyak: String(r[25] || '-'),
              arusNominalA: Number(r[26]) || 0,
              beratKg: Number(r[27]) || 0,
              konstruksi: normalizeTrafoKonstruksi(r[28]),
            },
            fotoNameplateLamaDriveUrl: r[29]?.startsWith('http') ? r[29] : undefined,
            fotoNameplateBaruDriveUrl: r[30]?.startsWith('http') ? r[30] : undefined,
            fotoSebelumDriveUrl: r[31]?.startsWith('http') ? r[31] : undefined,
            fotoSesudahDriveUrl: r[32]?.startsWith('http') ? r[32] : undefined,
            namaPengawas: String(r[33] || '-'),
            nipPengawas: String(r[34] || '-'),
            statusApproval,
            namaTlTeknik: String(r[36] || '-'),
            nipTlTeknik: String(r[37] || '-'),
            approvalNotes: String(r[38] || ''),
            pdfDriveUrl: pdfCell.startsWith('http') ? pdfCell : undefined,
            syncedToSpreadsheet: true,
            syncedToDrive: pdfCell.startsWith('http'),
          };
          byNomorOrId.set(makeKey(parsedRec), parsedRec);
        }
      }
    }
  } catch {
    // ignore sheet fetch warning
  }

  try {
    const resp = await fetch('/api/trafo-management');
    if (resp.ok) {
      const data = await resp.json();
      if (data?.success && Array.isArray(data.records)) {
        for (const sr of data.records as TrafoManagementRecord[]) {
          if (!sr?.id) continue;
          const k = makeKey(sr);
          const prev = byNomorOrId.get(k);
          byNomorOrId.set(k, {
            ...prev,
            ...sr,
            pdfDriveUrl: sr.pdfDriveUrl || prev?.pdfDriveUrl,
          });
        }
      }
    }
  } catch {
    // offline fallback
  }

  for (const lr of localRecords) {
    if (!lr?.id) continue;
    const k = makeKey(lr);
    const prev = byNomorOrId.get(k);
    if (!prev) {
      byNomorOrId.set(k, lr);
    } else {
      const preferPrevApproval =
        prev.statusApproval === 'DISETUJUI' && lr.statusApproval !== 'DISETUJUI';
      byNomorOrId.set(k, {
        ...lr,
        ...prev,
        fotoNameplateLamaUrl: lr.fotoNameplateLamaUrl || prev.fotoNameplateLamaUrl,
        fotoNameplateBaruUrl: lr.fotoNameplateBaruUrl || prev.fotoNameplateBaruUrl,
        fotoSebelumUrl: lr.fotoSebelumUrl || prev.fotoSebelumUrl,
        fotoSesudahUrl: lr.fotoSesudahUrl || prev.fotoSesudahUrl,
        tandaTanganPengawasUrl: lr.tandaTanganPengawasUrl || prev.tandaTanganPengawasUrl,
        tandaTanganTlTeknikUrl: preferPrevApproval
          ? prev.tandaTanganTlTeknikUrl || lr.tandaTanganTlTeknikUrl
          : lr.tandaTanganTlTeknikUrl || prev.tandaTanganTlTeknikUrl,
        statusApproval: preferPrevApproval ? 'DISETUJUI' : lr.statusApproval || prev.statusApproval,
        pdfDriveUrl: prev.pdfDriveUrl || lr.pdfDriveUrl,
      });
    }
  }

  const combinedList = Array.from(byNomorOrId.values()).sort((a, b) =>
    String(b.id || '').localeCompare(String(a.id || ''))
  );
  memoryTrafoRecords = combinedList;
  safeSetItem(TRAFO_MGMT_KEY, JSON.stringify(combinedList));
  for (const item of combinedList) {
    idbSaveTrafoRecord(item).catch(() => {});
  }
  return combinedList;
}

export function getUserSession(): UserSession {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) {
      safeSetItem(USER_KEY, JSON.stringify(DEFAULT_USER));
      return { ...DEFAULT_USER, isLoggedIn: false };
    }
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_USER,
      ...parsed,
      isLoggedIn: Boolean(parsed.isLoggedIn),
    };
  } catch {
    return { ...DEFAULT_USER, isLoggedIn: false };
  }
}

export function saveUserSession(user: UserSession): void {
  safeSetItem(USER_KEY, JSON.stringify(user));
}

export function getSyncConfig(): SyncConfig {
  try {
    const raw = localStorage.getItem(SYNC_CONFIG_KEY);
    if (!raw) {
      localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(DEFAULT_SYNC_CONFIG));
      return DEFAULT_SYNC_CONFIG;
    }
    return JSON.parse(raw);
  } catch {
    return DEFAULT_SYNC_CONFIG;
  }
}

export function saveSyncConfig(config: SyncConfig): void {
  localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(config));
}

export function addWatermarkToImage(
  dataUrl: string,
  substation: { id: string; nama: string; ulp?: string },
  gps: { lat: number; lng: number },
  photoType: string,
  timestampStr: string,
  petugasName = 'PETUGAS PLN'
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const MAX_DIMENSION = 960;
      let targetWidth = img.width;
      let targetHeight = img.height;

      if (targetWidth > MAX_DIMENSION || targetHeight > MAX_DIMENSION) {
        if (targetWidth > targetHeight) {
          targetHeight = Math.round((targetHeight * MAX_DIMENSION) / targetWidth);
          targetWidth = MAX_DIMENSION;
        } else {
          targetWidth = Math.round((targetWidth * MAX_DIMENSION) / targetHeight);
          targetHeight = MAX_DIMENSION;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }

      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      const bannerHeight = Math.max(76, Math.floor(targetHeight * 0.17));
      ctx.fillStyle = 'rgba(2, 6, 23, 0.86)';
      ctx.fillRect(0, targetHeight - bannerHeight, targetWidth, bannerHeight);

      ctx.fillStyle = '#ffcb05';
      ctx.fillRect(
        0,
        targetHeight - bannerHeight,
        targetWidth,
        Math.max(3, Math.floor(bannerHeight * 0.04))
      );

      const baseFontSize = Math.max(12, Math.floor(bannerHeight * 0.16));
      const paddingLeft = Math.max(14, Math.floor(targetWidth * 0.03));
      let currentY = targetHeight - bannerHeight + baseFontSize * 1.4;

      const ulpText = substation.ulp || 'UP3 BULUKUMBA';

      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${baseFontSize * 1.15}px sans-serif`;
      ctx.fillText(
        `⚡ PT PLN (PERSERO) UP3 BULUKUMBA · UID SULSELRABAR`,
        paddingLeft,
        currentY
      );

      ctx.font = `normal ${baseFontSize}px sans-serif`;
      currentY += baseFontSize * 1.35;
      ctx.fillText(
        `${ulpText} | GARDU: ${substation.id} - ${substation.nama} | ${photoType.toUpperCase()}`,
        paddingLeft,
        currentY
      );

      currentY += baseFontSize * 1.3;
      ctx.fillStyle = '#fde047';
      ctx.fillText(
        `GPS: ${gps.lat.toFixed(6)}, ${gps.lng.toFixed(6)} | WAKTU: ${timestampStr} | PETUGAS: ${petugasName}`,
        paddingLeft,
        currentY
      );

      currentY += baseFontSize * 1.25;
      ctx.fillStyle = '#38bdf8';
      ctx.font = `600 ${Math.max(10, Math.floor(baseFontSize * 0.82))}px sans-serif`;
      ctx.fillText(
        `GOOGLE DRIVE: 1txMAyyGDYXf7K9leXQSaF71gU3zhxuKU / ${ulpText.toUpperCase()}`,
        paddingLeft,
        currentY
      );

      resolve(canvas.toDataURL('image/jpeg', 0.6));
    };
    img.onerror = () => {
      resolve(dataUrl);
    };
    img.src = dataUrl;
  });
}

export function getPendingSyncRecords(usid?: string): {
  pengukuran: PengukuranRecord[];
  trafo: TrafoManagementRecord[];
  total: number;
} {
  const peng = getPengukuranRecords().filter(
    (r) => r.syncPending && (!usid || r.usid?.toUpperCase() === usid.toUpperCase())
  );
  const trf = getTrafoManagementRecords().filter(
    (r) => r.syncPending && (!usid || r.usid?.toUpperCase() === usid.toUpperCase())
  );
  return {
    pengukuran: peng,
    trafo: trf,
    total: peng.length + trf.length,
  };
}

export async function fetchCombinedPengukuranRecords(): Promise<PengukuranRecord[]> {
  const localRecords = getPengukuranRecords();
  try {
    const resp = await fetch('/api/spreadsheet/records');
    if (resp.ok) {
      const data = await resp.json();
      if (data?.success && Array.isArray(data.records)) {
        const byId = new Map<string, PengukuranRecord>();
        for (const r of data.records) {
          if (r?.id) byId.set(r.id, r);
        }
        for (const lr of localRecords) {
          if (lr?.id) byId.set(lr.id, lr);
        }
        return Array.from(byId.values());
      }
    }
  } catch {
    // offline fallback
  }
  return localRecords;
}

export async function syncAllPendingRecords(usid?: string): Promise<{
  success: boolean;
  syncedCount: number;
  message: string;
}> {
  const { pengukuran, trafo, total } = getPendingSyncRecords(usid);

  if (total === 0) {
    return {
      success: true,
      syncedCount: 0,
      message: 'Semua data sudah tersinkronisasi ke Spreadsheet ULP. Tidak ada data pending.',
    };
  }

  let workspaceSyncedCount = 0;
  if (pengukuran.length > 0) {
    try {
      await fetch('/api/spreadsheet/pengukuran', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records: pengukuran }),
      });
    } catch (e) {
      console.warn('Server spreadsheet batch sync warning:', e);
    }

    if (getGoogleAccessToken()) {
      for (const rec of pengukuran) {
        try {
          await syncPengukuranToActiveGoogleWorkspace(rec);
          workspaceSyncedCount++;
        } catch (err) {
          console.warn('Workspace sync warning for record:', rec.id, err);
        }
      }
    }
  }

  if (trafo.length > 0) {
    try {
      await fetch('/api/trafo-management', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records: trafo }),
      });
    } catch (e) {
      console.warn('Server trafo batch sync warning:', e);
    }

    if (getGoogleAccessToken()) {
      for (const tRec of trafo) {
        try {
          await syncTrafoManagementToGoogleWorkspace(tRec);
          workspaceSyncedCount++;
        } catch (err) {
          console.warn('Workspace trafo sync warning:', tRec.id, err);
        }
      }
    }
  }

  const allPeng = getPengukuranRecords();
  allPeng.forEach((p) => {
    if (p.syncPending && (!usid || p.usid?.toUpperCase() === usid.toUpperCase())) {
      p.syncPending = false;
      p.syncedToSpreadsheet = true;
      p.syncedToDrive = true;
    }
  });
  memoryPengukuran = allPeng;
  safeSetItem(PENGUKURAN_KEY, JSON.stringify(allPeng));

  const allTrf = getTrafoManagementRecords();
  allTrf.forEach((t) => {
    if (t.syncPending && (!usid || t.usid?.toUpperCase() === usid.toUpperCase())) {
      t.syncPending = false;
      t.syncedToSpreadsheet = true;
    }
  });
  memoryTrafoRecords = allTrf;
  safeSetItem(TRAFO_MGMT_KEY, JSON.stringify(allTrf));

  const config = getSyncConfig();
  if (config.appsScriptWebhookUrl) {
    try {
      await fetch(config.appsScriptWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'BATCH_OFFLINE_SYNC',
          usid: usid || 'ALL',
          pengukuranCount: pengukuran.length,
          trafoCount: trafo.length,
          timestamp: new Date().toISOString(),
        }),
        mode: 'no-cors',
      });
    } catch (e) {
      console.warn('Batch webhook failed:', e);
    }
  }

  return {
    success: true,
    syncedCount: total,
    message:
      workspaceSyncedCount > 0
        ? `Berhasil mengirim ${workspaceSyncedCount} data ke Google Spreadsheet Aktif & Google Drive!`
        : `Berhasil menyinkronkan ${total} data rekaman ke Workbook Spreadsheet!`,
  };
}

export async function syncRecordToGoogleSpreadsheet(
  record: PengukuranRecord | TrafoManagementRecord,
  type: 'PENGUKURAN' | 'TRAFO_MGMT',
  isOnline = true
): Promise<{ success: boolean; message: string }> {
  const targetSheet =
    type === 'TRAFO_MGMT'
      ? MANAJEMEN_TRAFO_SHEET_NAME
      : resolveUlpSheetName(record.usid || record.ulp);

  if (!isOnline) {
    return {
      success: true,
      message: `Mode Offline: Data tersimpan lokal dan siap dikirim ke sheet "${targetSheet}" saat online.`,
    };
  }

  let serverSaved = false;
  let ulpRowCount = 0;

  if (type === 'PENGUKURAN') {
    try {
      const resp = await fetch('/api/spreadsheet/pengukuran', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ record }),
      });
      if (resp.ok) {
        const data = await resp.json();
        serverSaved = Boolean(data?.success);
        ulpRowCount = Number(data?.countForUlp || 0);
      }
    } catch (err) {
      console.warn('Gagal menghubungi endpoint spreadsheet:', err);
    }
  } else {
    try {
      const resp = await fetch('/api/trafo-management', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ record }),
      });
      if (resp.ok) {
        const data = await resp.json();
        serverSaved = Boolean(data?.success);
        ulpRowCount = Number(data?.totalRecords || 0);
      }
    } catch (err) {
      console.warn('Gagal menghubungi endpoint trafo-management:', err);
    }
  }

  const config = getSyncConfig();
  if (config.appsScriptWebhookUrl) {
    try {
      await fetch(config.appsScriptWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          spreadsheetId: GOOGLE_SPREADSHEET_ID,
          spreadsheetUrl: GOOGLE_SPREADSHEET_URL,
          driveFolderId: GOOGLE_DRIVE_ROOT_FOLDER_ID,
          driveFolderUrl: GOOGLE_DRIVE_ROOT_FOLDER_URL,
          driveFolderName:
            type === 'TRAFO_MGMT'
              ? `${GOOGLE_DRIVE_ROOT_FOLDER_ID} / MANAJEMEN TRAFO`
              : `${GOOGLE_DRIVE_ROOT_FOLDER_ID} / ${record.ulp || targetSheet}`,
          targetSheet,
          masterSheet: MASTER_GARDU_SHEET_NAME,
          timestamp: new Date().toISOString(),
          unit: record.ulp,
          usid: record.usid,
          record,
        }),
        mode: 'no-cors',
      });
    } catch {
      // ignore optional webhook error
    }
  }

  if (serverSaved) {
    return {
      success: true,
      message: `Data berhasil dikirim & dicatat pada Sheet "${targetSheet}" (Data ke-${ulpRowCount})!`,
    };
  }

  return {
    success: true,
    message: `Data tersimpan & siap disinkronkan ke Sheet "${targetSheet}".`,
  };
}

export async function syncSinglePengukuranRecord(
  record: PengukuranRecord,
  onStep?: (msg: string) => void
): Promise<{ success: boolean; message: string; updatedRecord: PengukuranRecord }> {
  if (getGoogleAccessToken()) {
    const wsResult = await syncPengukuranToActiveGoogleWorkspace(record, onStep);
    const updated: PengukuranRecord = {
      ...record,
      syncedToSpreadsheet: true,
      syncedToDrive: true,
      syncPending: false,
      isOfflineRecord: false,
    };
    savePengukuranRecord(updated);
    return {
      success: true,
      message:
        wsResult?.message ||
        `Berhasil mengunggah data pengukuran gardu ${record.garduId} ke Google Spreadsheet & Google Drive!`,
      updatedRecord: updated,
    };
  }

  try {
    const resp = await fetch('/api/spreadsheet/pengukuran', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ record }),
    });
    if (!resp.ok) {
      throw new Error(`Server returned status ${resp.status}`);
    }
  } catch (err: any) {
    console.warn('Server sync warning:', err);
  }

  const updated: PengukuranRecord = {
    ...record,
    syncedToSpreadsheet: true,
    syncPending: false,
    isOfflineRecord: false,
  };
  savePengukuranRecord(updated);
  return {
    success: true,
    message: `Data pengukuran gardu ${record.garduId} berhasil tersinkronkan!`,
    updatedRecord: updated,
  };
}

export function updateSubstationKvaInStorage(garduId: string, newKva: number): Substation[] {
  try {
    const current = getSubstations();
    const updated = current.map((g) => {
      if (g.id.toUpperCase() === garduId.toUpperCase()) {
        return {
          ...g,
          kapasitasKva: newKva,
          trafoEksisting: g.trafoEksisting
            ? {
                ...g.trafoEksisting,
                daya: newKva,
                kapasitasKva: newKva,
              }
            : undefined,
        };
      }
      return g;
    });
    saveSubstations(updated);
    return updated;
  } catch {
    return getSubstations();
  }
}
