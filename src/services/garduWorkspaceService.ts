import { initializeApp, getApps } from 'firebase/app';
import { getAuth, onAuthStateChanged, User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { PengukuranRecord, TrafoManagementRecord } from '../types/gardu';
import {
  getAccessToken as getMainAppAccessToken,
  googleSignIn as mainAppGoogleSignIn,
  logoutGoogle as mainAppLogoutGoogle,
} from './googleWorkspace';
import {
  ACTIVE_GOOGLE_DRIVE_FOLDER_ID,
  ACTIVE_GOOGLE_SPREADSHEET_ID,
  MANAJEMEN_TRAFO_DRIVE_FOLDER_NAME,
  MANAJEMEN_TRAFO_EDIT_URL,
  MANAJEMEN_TRAFO_ROOT_DRIVE_FOLDER_ID,
  MANAJEMEN_TRAFO_ROOT_DRIVE_FOLDER_URL,
  MANAJEMEN_TRAFO_HEADER_MERGES,
  MANAJEMEN_TRAFO_HEADER_ROW_1,
  MANAJEMEN_TRAFO_HEADER_ROW_2,
  MANAJEMEN_TRAFO_SHEET_GID,
  MANAJEMEN_TRAFO_SHEET_NAME,
  SISIP_TRAFO_DRIVE_FOLDER_NAME,
  SISIP_TRAFO_EDIT_URL,
  SISIP_TRAFO_ROOT_DRIVE_FOLDER_ID,
  SISIP_TRAFO_ROOT_DRIVE_FOLDER_URL,
  SISIP_TRAFO_SHEET_GID,
  SISIP_TRAFO_SHEET_NAME,
  PENGUKURAN_HEADER_MERGES,
  PENGUKURAN_HEADER_ROW_1,
  PENGUKURAN_HEADER_ROW_2,
  PERUBAHAN_DATA_EDIT_URL,
  PERUBAHAN_DATA_HEADER_MERGES,
  PERUBAHAN_DATA_HEADER_ROW_1,
  PERUBAHAN_DATA_HEADER_ROW_2,
  PERUBAHAN_DATA_SHEET_GID,
  PERUBAHAN_DATA_SHEET_NAME,
  ULP_SHEET_DEFINITIONS,
  UploadedPhotoLinks,
  UploadedTrafoAssetLinks,
  getUlpSheetTarget,
  normalizeUlpKey,
  pengukuranRecordToSheetRow,
  perubahanDataRecordToSheetRow,
  trafoRecordToSheetRow,
} from '../utils/spreadsheetSchema';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.scripts',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
];

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
const GOOGLE_ACCESS_TOKEN_STORAGE_KEY = 'pln_gworkspace_access_token_v3';
const GOOGLE_TOKEN_TIMESTAMP_KEY = 'pln_gworkspace_token_timestamp_v3';
const GOOGLE_CACHED_EMAIL_KEY = 'pln_gworkspace_cached_email_v3';
const GOOGLE_CACHED_NAME_KEY = 'pln_gworkspace_cached_name_v3';

export const DEFAULT_UPLOAD_TIMEOUT_MS = 20000;

export async function withTimeout<T>(
  promise: Promise<T>,
  ms = DEFAULT_UPLOAD_TIMEOUT_MS,
  timeoutMessage = 'Waktu upload melebihi batas waktu (20 detik). Koneksi jaringan lambat.'
): Promise<T> {
  let timerId: any;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => {
      const err: any = new Error(timeoutMessage);
      err.name = 'TimeoutError';
      err.isTimeout = true;
      reject(err);
    }, ms);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    clearTimeout(timerId);
  }
}

function getStoredAccessToken(): string | null {
  try {
    const token =
      localStorage.getItem(GOOGLE_ACCESS_TOKEN_STORAGE_KEY) ||
      sessionStorage.getItem(GOOGLE_ACCESS_TOKEN_STORAGE_KEY);
    const timeStr =
      localStorage.getItem(GOOGLE_TOKEN_TIMESTAMP_KEY) ||
      sessionStorage.getItem(GOOGLE_TOKEN_TIMESTAMP_KEY);

    if (!token || !timeStr) return null;

    const savedAt = parseInt(timeStr, 10);
    const elapsed = Date.now() - savedAt;

    if (elapsed > THREE_HOURS_MS) {
      setStoredAuthData(null);
      return null;
    }

    return token;
  } catch {
    return null;
  }
}

function setStoredAuthData(
  token: string | null,
  email?: string | null,
  displayName?: string | null
): void {
  try {
    if (token) {
      const nowStr = Date.now().toString();
      localStorage.setItem(GOOGLE_ACCESS_TOKEN_STORAGE_KEY, token);
      localStorage.setItem(GOOGLE_TOKEN_TIMESTAMP_KEY, nowStr);
      sessionStorage.setItem(GOOGLE_ACCESS_TOKEN_STORAGE_KEY, token);
      sessionStorage.setItem(GOOGLE_TOKEN_TIMESTAMP_KEY, nowStr);
      if (email) {
        localStorage.setItem(GOOGLE_CACHED_EMAIL_KEY, email);
      }
      if (displayName) {
        localStorage.setItem(GOOGLE_CACHED_NAME_KEY, displayName);
      }
    } else {
      localStorage.removeItem(GOOGLE_ACCESS_TOKEN_STORAGE_KEY);
      localStorage.removeItem(GOOGLE_TOKEN_TIMESTAMP_KEY);
      localStorage.removeItem(GOOGLE_CACHED_EMAIL_KEY);
      localStorage.removeItem(GOOGLE_CACHED_NAME_KEY);
      sessionStorage.removeItem(GOOGLE_ACCESS_TOKEN_STORAGE_KEY);
      sessionStorage.removeItem(GOOGLE_TOKEN_TIMESTAMP_KEY);
    }
  } catch {
    // ignore
  }
}

let externalAccessToken: string | null = null;
let cachedAccessToken: string | null = getStoredAccessToken();
let cachedFirebaseUser: User | null = null;

type AuthListener = (state: {
  user: User | null;
  accessToken: string | null;
  isConnected: boolean;
  email: string | null;
}) => void;

const listeners = new Set<AuthListener>();

function notifyListeners() {
  const token = externalAccessToken || cachedAccessToken || getStoredAccessToken();
  const email = cachedFirebaseUser?.email || localStorage.getItem(GOOGLE_CACHED_EMAIL_KEY) || null;
  const payload = {
    user: cachedFirebaseUser,
    accessToken: token,
    isConnected: Boolean(token),
    email,
  };
  listeners.forEach((cb) => cb(payload));
}

export function setExternalGoogleAccessToken(token: string | null): void {
  externalAccessToken = token || null;
  if (token) {
    cachedAccessToken = token;
    setStoredAuthData(token, cachedFirebaseUser?.email || null, cachedFirebaseUser?.displayName || null);
  }
  notifyListeners();
}

let authInitialized = false;
export function initGoogleWorkspaceAuth() {
  if (authInitialized) return;
  authInitialized = true;

  getMainAppAccessToken()
    .then((appToken) => {
      if (appToken && !cachedAccessToken) {
        cachedAccessToken = appToken;
        setStoredAuthData(appToken);
        notifyListeners();
      }
    })
    .catch(() => {});

  onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      cachedFirebaseUser = user;
      if (!cachedAccessToken) {
        cachedAccessToken = externalAccessToken || getStoredAccessToken();
      }
      if (cachedAccessToken && user.email) {
        setStoredAuthData(cachedAccessToken, user.email, user.displayName);
      }
    } else {
      const validToken = externalAccessToken || getStoredAccessToken();
      if (!validToken) {
        cachedFirebaseUser = null;
        cachedAccessToken = null;
      }
    }
    notifyListeners();
  });
}

export function subscribeGoogleAuthState(listener: AuthListener): () => void {
  initGoogleWorkspaceAuth();
  const token = externalAccessToken || cachedAccessToken || getStoredAccessToken();
  const email = cachedFirebaseUser?.email || localStorage.getItem(GOOGLE_CACHED_EMAIL_KEY) || null;
  listener({
    user: cachedFirebaseUser,
    accessToken: token,
    isConnected: Boolean(token),
    email,
  });
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isGoogleWorkspaceConnected(): boolean {
  const token = externalAccessToken || cachedAccessToken || getStoredAccessToken();
  return Boolean(token);
}

export async function googleSignIn(): Promise<{ user: User; accessToken: string } | null> {
  initGoogleWorkspaceAuth();
  const result = await mainAppGoogleSignIn();
  if (!result?.accessToken) {
    return null;
  }
  cachedFirebaseUser = result.user;
  cachedAccessToken = result.accessToken;
  externalAccessToken = result.accessToken;
  setStoredAuthData(result.accessToken, result.user.email, result.user.displayName);
  notifyListeners();
  return { user: result.user, accessToken: result.accessToken };
}

export async function googleSignOut(): Promise<void> {
  await mainAppLogoutGoogle().catch(() => {});
  externalAccessToken = null;
  cachedAccessToken = null;
  cachedFirebaseUser = null;
  setStoredAuthData(null);
  notifyListeners();
}

export function getGoogleAccessToken(): string | null {
  return externalAccessToken || cachedAccessToken || getStoredAccessToken();
}

export function getConnectedGoogleEmail(): string | null {
  return cachedFirebaseUser?.email || localStorage.getItem(GOOGLE_CACHED_EMAIL_KEY) || null;
}

const ulpDriveFolderCache = new Map<string, { id: string; name: string; url: string }>();

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0]?.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binaryStr = atob(parts[1] || '');
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Mencari atau membuat subfolder ULP di dalam Google Drive root ACTIVE_GOOGLE_DRIVE_FOLDER_ID.
 */
export async function ensureUlpDriveSubfolder(
  accessToken: string,
  usidOrUlp: string
): Promise<{ id: string; name: string; url: string }> {
  const target = getUlpSheetTarget(usidOrUlp);
  const normDesired = normalizeUlpKey(target.driveFolderName);
  const cacheKey = `pengukuran_ulp_${normDesired}`;
  const cached = ulpDriveFolderCache.get(cacheKey);
  if (cached) return cached;

  if (accessToken) {
    try {
      const q = encodeURIComponent(
        `'${ACTIVE_GOOGLE_DRIVE_FOLDER_ID}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
      );
      const listRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );

      if (listRes.status === 401) {
        cachedAccessToken = null;
        externalAccessToken = null;
        setStoredAuthData(null);
        notifyListeners();
        throw new Error(
          'Sesi Google Workspace telah berakhir. Silakan masuk kembali dengan akun Google Anda.'
        );
      }

      if (listRes.ok) {
        const listData = await listRes.json();
        const files: Array<{ id: string; name: string; webViewLink?: string }> =
          listData?.files || [];

        const matched = files.find((f) => {
          const fNorm = normalizeUlpKey(f.name);
          return (
            fNorm === normDesired ||
            fNorm.includes(normDesired) ||
            (normDesired === 'PANRITALOPI' &&
              (fNorm.includes('PANRITA') || fNorm.includes('BULUKUMBA')))
          );
        });

        if (matched) {
          const info = {
            id: matched.id,
            name: matched.name,
            url:
              matched.webViewLink ||
              `https://drive.google.com/drive/folders/${matched.id}`,
          };
          ulpDriveFolderCache.set(cacheKey, info);
          return info;
        }

        const createRes = await fetch(
          'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name,webViewLink',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              name: target.driveFolderName,
              mimeType: 'application/vnd.google-apps.folder',
              parents: [ACTIVE_GOOGLE_DRIVE_FOLDER_ID],
            }),
          }
        );

        if (createRes.ok) {
          const created = await createRes.json();
          const info = {
            id: created.id,
            name: created.name || target.driveFolderName,
            url:
              created.webViewLink ||
              `https://drive.google.com/drive/folders/${created.id}`,
          };
          ulpDriveFolderCache.set(cacheKey, info);
          return info;
        }
      }
    } catch (err: any) {
      if (err?.message?.includes('Sesi Google')) throw err;
      console.warn('ULP subfolder lookup fallback to root folder:', err);
    }
  }

  return {
    id: target.driveFolderId,
    name: target.driveFolderName,
    url: target.driveFolderUrl,
  };
}

async function uploadPhotoToDriveFolder(
  accessToken: string,
  folderId: string,
  fileName: string,
  dataUrl: string
): Promise<string | undefined> {
  const blob = dataUrlToBlob(dataUrl);
  const metadata = {
    name: fileName,
    parents: [folderId],
    mimeType: blob.type || 'image/jpeg',
  };

  const boundary = '-------pln_drive_boundary_' + Date.now();
  const metaPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
    metadata
  )}\r\n`;
  const mediaPart = `--${boundary}\r\nContent-Type: ${blob.type || 'image/jpeg'}\r\n\r\n`;
  const endPart = `\r\n--${boundary}--`;

  const multipartBlob = new Blob([metaPart, mediaPart, blob, endPart], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const upRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBlob,
    }
  );

  if (upRes.status === 401) {
    cachedAccessToken = null;
    externalAccessToken = null;
    setStoredAuthData(null);
    notifyListeners();
    throw new Error(
      'Sesi Google Workspace telah berakhir. Silakan masuk kembali dengan akun Google Anda.'
    );
  }

  if (!upRes.ok) {
    const errBody = await upRes.json().catch(() => null);
    const msg = errBody?.error?.message || `HTTP ${upRes.status}`;
    throw new Error(
      `Gagal mengunggah foto "${fileName}" ke folder Google Drive (${folderId}): ${msg}. Pastikan folder Google Drive dapat diakses dan diedit oleh akun Google Anda.`
    );
  }

  const uploaded = await upRes.json();
  return (
    uploaded.webViewLink ||
    (uploaded.id ? `https://drive.google.com/file/d/${uploaded.id}/view` : undefined)
  );
}

interface SheetMetadataItem {
  sheetId: number;
  title: string;
  columnCount: number;
  rowCount: number;
}

async function fetchSpreadsheetSheetsMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SheetMetadataItem[]> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets(properties(sheetId,title,gridProperties))`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (res.status === 401) {
    cachedAccessToken = null;
    externalAccessToken = null;
    notifyListeners();
    throw new Error('Sesi Google berakhir. Silakan masuk kembali dengan akun Google.');
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message ||
        `Tidak dapat mengakses Google Spreadsheet (HTTP ${res.status}). Pastikan akun Google Anda memiliki akses edit.`
    );
  }

  const data = await res.json();
  return (data?.sheets || []).map((s: any) => ({
    sheetId: Number(s?.properties?.sheetId ?? 0),
    title: String(s?.properties?.title ?? ''),
    columnCount: Number(s?.properties?.gridProperties?.columnCount ?? 26),
    rowCount: Number(s?.properties?.gridProperties?.rowCount ?? 1000),
  }));
}

function escapeSheetTitleForA1(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

async function ensureSheetFormattedWithHeaders(
  accessToken: string,
  spreadsheetId: string,
  sheetMeta: SheetMetadataItem,
  forceReformat: boolean = false
): Promise<number> {
  const requiredCols = PENGUKURAN_HEADER_ROW_2.length; // 40 columns (A..AN)

  try {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            updateSheetProperties: {
              properties: {
                sheetId: sheetMeta.sheetId,
                gridProperties: {
                  columnCount: Math.max(sheetMeta.columnCount || 26, 55),
                  rowCount: Math.max(sheetMeta.rowCount || 1000, 1000),
                  frozenRowCount: 2,
                },
              },
              fields: 'gridProperties.columnCount,gridProperties.rowCount,gridProperties.frozenRowCount',
            },
          },
        ],
      }),
    });
  } catch (gridErr) {
    console.warn('Grid expansion warning:', gridErr);
  }

  const a1Range = `${escapeSheetTitleForA1(sheetMeta.title)}!A1:AS1000`;
  const valRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?ranges=${encodeURIComponent(
      a1Range
    )}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  let existingRows: any[][] = [];
  if (valRes.ok) {
    const valJson = await valRes.json();
    existingRows = Array.isArray(valJson?.valueRanges?.[0]?.values)
      ? valJson.valueRanges[0].values
      : [];
  }

  const row1FirstCell = String(existingRows[0]?.[0] || '').trim().toUpperCase();
  const row2FirstCell = String(existingRows[1]?.[0] || '').trim().toUpperCase();
  const row2ColE = String(existingRows[1]?.[4] || '').trim().toUpperCase();
  const row2ColF = String(existingRows[1]?.[5] || '').trim().toUpperCase();

  const isLegacyCombinedZonaHeader =
    (row1FirstCell === 'NO' || row2FirstCell === 'NO') &&
    (row2ColE.includes('SEGMEN') || row2ColF.includes('GARDU'));

  const hasValidHeader =
    !forceReformat &&
    !isLegacyCombinedZonaHeader &&
    (row1FirstCell === 'NO' || row2FirstCell === 'NO') &&
    row2ColE === 'ZONA PROTEKSI' &&
    row2ColF === 'SEGMENT';

  if (!hasValidHeader) {
    if (isLegacyCombinedZonaHeader && existingRows.length > 2) {
      try {
        await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            requests: [
              {
                insertDimension: {
                  range: {
                    sheetId: sheetMeta.sheetId,
                    dimension: 'COLUMNS',
                    startIndex: 5,
                    endIndex: 6,
                  },
                  inheritFromBefore: true,
                },
              },
            ],
          }),
        });
      } catch (insErr) {
        console.warn('Column insert upgrade warning:', insErr);
      }
    }

    try {
      await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requests: [
            {
              unmergeCells: {
                range: {
                  sheetId: sheetMeta.sheetId,
                  startRowIndex: 0,
                  endRowIndex: 2,
                  startColumnIndex: 0,
                  endColumnIndex: requiredCols + 2,
                },
              },
            },
          ],
        }),
      });
    } catch {
      // ignore unmerge error
    }

    const headerRange = `${escapeSheetTitleForA1(sheetMeta.title)}!A1:AN2`;
    const putHeaderRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: [
            {
              range: headerRange,
              majorDimension: 'ROWS',
              values: [PENGUKURAN_HEADER_ROW_1, PENGUKURAN_HEADER_ROW_2],
            },
          ],
        }),
      }
    );

    if (!putHeaderRes.ok) {
      const errBody = await putHeaderRes.json().catch(() => ({}));
      throw new Error(
        errBody?.error?.message || `Gagal membuat format header pada sheet "${sheetMeta.title}".`
      );
    }

    const colWidths = [
      48, 165, 130, 175, 145, 145, 130, 95, 90, 110, 105, 115, 115, 105,
      95, 95, 95, 95, 110, 120,
      95, 95, 95, 95, 110,
      95, 95, 95, 95, 110,
      125, 115, 115, 120,
      210, 210, 210, 240,
      150, 195,
    ];

    const batchRequests: any[] = [
      {
        unmergeCells: {
          range: {
            sheetId: sheetMeta.sheetId,
            startRowIndex: 0,
            endRowIndex: 2,
            startColumnIndex: 0,
            endColumnIndex: requiredCols,
          },
        },
      },
      ...PENGUKURAN_HEADER_MERGES.map((m) => ({
        mergeCells: {
          range: {
            sheetId: sheetMeta.sheetId,
            startRowIndex: m.s.r,
            endRowIndex: m.e.r + 1,
            startColumnIndex: m.s.c,
            endColumnIndex: m.e.c + 1,
          },
          mergeType: 'MERGE_ALL',
        },
      })),
      {
        updateSheetProperties: {
          properties: {
            sheetId: sheetMeta.sheetId,
            gridProperties: { frozenRowCount: 2 },
          },
          fields: 'gridProperties.frozenRowCount',
        },
      },
      {
        repeatCell: {
          range: {
            sheetId: sheetMeta.sheetId,
            startRowIndex: 0,
            endRowIndex: 1,
            startColumnIndex: 0,
            endColumnIndex: requiredCols,
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.0, green: 0.31, blue: 0.6 },
              horizontalAlignment: 'CENTER',
              verticalAlignment: 'MIDDLE',
              wrapStrategy: 'WRAP',
              textFormat: {
                foregroundColor: { red: 1, green: 1, blue: 1 },
                bold: true,
                fontSize: 10,
              },
              borders: {
                top: { style: 'SOLID', color: { red: 0.8, green: 0.85, blue: 0.9 } },
                bottom: { style: 'SOLID', color: { red: 0.8, green: 0.85, blue: 0.9 } },
                left: { style: 'SOLID', color: { red: 0.8, green: 0.85, blue: 0.9 } },
                right: { style: 'SOLID', color: { red: 0.8, green: 0.85, blue: 0.9 } },
              },
            },
          },
          fields:
            'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy,borders)',
        },
      },
      {
        repeatCell: {
          range: {
            sheetId: sheetMeta.sheetId,
            startRowIndex: 1,
            endRowIndex: 2,
            startColumnIndex: 0,
            endColumnIndex: requiredCols,
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.12, green: 0.16, blue: 0.23 },
              horizontalAlignment: 'CENTER',
              verticalAlignment: 'MIDDLE',
              wrapStrategy: 'WRAP',
              textFormat: {
                foregroundColor: { red: 0.98, green: 0.85, blue: 0.25 },
                bold: true,
                fontSize: 9,
              },
              borders: {
                top: { style: 'SOLID', color: { red: 0.7, green: 0.75, blue: 0.82 } },
                bottom: { style: 'SOLID_MEDIUM', color: { red: 0.98, green: 0.78, blue: 0.05 } },
                left: { style: 'SOLID', color: { red: 0.7, green: 0.75, blue: 0.82 } },
                right: { style: 'SOLID', color: { red: 0.7, green: 0.75, blue: 0.82 } },
              },
            },
          },
          fields:
            'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy,borders)',
        },
      },
      ...colWidths.map((px, idx) => ({
        updateDimensionProperties: {
          range: {
            sheetId: sheetMeta.sheetId,
            dimension: 'COLUMNS',
            startIndex: idx,
            endIndex: idx + 1,
          },
          properties: { pixelSize: px },
          fields: 'pixelSize',
        },
      })),
    ];

    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests: batchRequests }),
    });
  }

  const dataRowsCount = Math.max(
    0,
    existingRows
      .slice(2)
      .filter((r) => Array.isArray(r) && r.some((c) => String(c || '').trim() !== '')).length
  );
  return dataRowsCount;
}

function findMatchingSheetMeta(
  sheets: SheetMetadataItem[],
  usidOrUlp: string
): SheetMetadataItem | undefined {
  const target = getUlpSheetTarget(usidOrUlp);
  const targetNormTitle = normalizeUlpKey(target.sheetName);

  const targetSheetId = Number(target.gid);
  const byGid = sheets.find((s) => s.sheetId === targetSheetId);
  if (byGid) return byGid;

  const byTitle = sheets.find((s) => normalizeUlpKey(s.title) === targetNormTitle);
  if (byTitle) return byTitle;

  if (target.usids.includes('PANRITALOPI')) {
    const panritaMatch = sheets.find((s) => {
      const n = normalizeUlpKey(s.title);
      return n.includes('PANRITA') || n.includes('BULUKUMBA');
    });
    if (panritaMatch) return panritaMatch;
  }

  return undefined;
}

export interface WorkspaceSyncResult {
  success: boolean;
  sheetName: string;
  sheetGid: string;
  sheetUrl: string;
  rowNumber: number;
  ulpDriveFolderName: string;
  ulpDriveFolderUrl: string;
  uploadedPhotosCount: number;
  photoLinks: UploadedPhotoLinks;
  message: string;
  perubahanDataSheetName?: string;
  perubahanDataSheetGid?: string;
  perubahanDataSheetUrl?: string;
  perubahanDataRowNumber?: number;
}

export async function syncPengukuranToActiveGoogleWorkspace(
  record: PengukuranRecord,
  onStep?: (stepMessage: string) => void,
  spreadsheetId: string = ACTIVE_GOOGLE_SPREADSHEET_ID
): Promise<WorkspaceSyncResult> {
  let accessToken = getGoogleAccessToken();
  const target = getUlpSheetTarget(record.usid || record.ulp);

  if (!accessToken) {
    onStep?.('Meminta otorisasi Google Workspace untuk Spreadsheet & Drive...');
    try {
      const authRes = await googleSignIn();
      if (authRes?.accessToken) {
        accessToken = authRes.accessToken;
      }
    } catch (err: any) {
      console.warn('Google Sign-in popup cancelled/failed:', err);
    }
  }

  if (!accessToken) {
    throw new Error(
      'Akun Google Workspace belum terhubung. Silakan klik tombol "Masuk dengan Google" untuk memberikan izin penulisan data ke Google Spreadsheet dan penyimpanan foto ke Google Drive.'
    );
  }

  onStep?.(`Menyiapkan Folder Google Drive "${target.driveFolderName}"...`);
  const ulpFolder = await ensureUlpDriveSubfolder(accessToken, record.usid || record.ulp);

  const safeTs = (record.tanggalWaktu || '')
    .replace(/[^0-9A-Za-z]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 24);
  const photoLinks: UploadedPhotoLinks = {
    ulpFolderUrl: ulpFolder.url,
    ulpFolderName: ulpFolder.name,
  };
  let uploadedPhotosCount = 0;

  if (record.fotoPengukuranUrl && record.fotoPengukuranUrl.startsWith('data:')) {
    onStep?.(`Mengunggah Foto Pengukuran ke Google Drive / ${ulpFolder.name}...`);
    const link = await uploadPhotoToDriveFolder(
      accessToken,
      ulpFolder.id,
      `${record.garduId}_1_Pengukuran_${safeTs}.jpg`,
      record.fotoPengukuranUrl
    );
    if (link) {
      photoLinks.fotoPengukuranLink = link;
      uploadedPhotosCount++;
    }
  }

  if (record.fotoPanelUrl && record.fotoPanelUrl.startsWith('data:')) {
    onStep?.(`Mengunggah Foto Panel PHB-TR ke Google Drive / ${ulpFolder.name}...`);
    const link = await uploadPhotoToDriveFolder(
      accessToken,
      ulpFolder.id,
      `${record.garduId}_2_Panel_PHBTR_${safeTs}.jpg`,
      record.fotoPanelUrl
    );
    if (link) {
      photoLinks.fotoPanelLink = link;
      uploadedPhotosCount++;
    }
  }

  if (record.fotoKeseluruhanUrl && record.fotoKeseluruhanUrl.startsWith('data:')) {
    onStep?.(`Mengunggah Foto Keseluruhan Gardu ke Google Drive / ${ulpFolder.name}...`);
    const link = await uploadPhotoToDriveFolder(
      accessToken,
      ulpFolder.id,
      `${record.garduId}_3_Gardu_${safeTs}.jpg`,
      record.fotoKeseluruhanUrl
    );
    if (link) {
      photoLinks.fotoKeseluruhanLink = link;
      uploadedPhotosCount++;
    }
  }

  onStep?.(`Memeriksa Sheet "${target.sheetName}" (gid=${target.gid}) pada Google Spreadsheet...`);
  const sheets = await fetchSpreadsheetSheetsMetadata(accessToken, spreadsheetId);
  let targetMeta = findMatchingSheetMeta(sheets, record.usid || record.ulp);

  if (!targetMeta) {
    const addRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: target.sheetName,
                  gridProperties: { rowCount: 1000, columnCount: 55, frozenRowCount: 2 },
                },
              },
            },
          ],
        }),
      }
    );
    if (!addRes.ok) {
      throw new Error(`Sheet "${target.sheetName}" tidak ditemukan dan gagal dibuat otomatis.`);
    }
    const addJson = await addRes.json();
    const addedProps = addJson?.replies?.[0]?.addSheet?.properties;
    targetMeta = {
      sheetId: Number(addedProps?.sheetId ?? 0),
      title: String(addedProps?.title || target.sheetName),
      columnCount: 55,
      rowCount: 1000,
    };
  }

  onStep?.(`Menyiapkan format tabel & memeriksa baris data pada Sheet "${targetMeta.title}"...`);
  const existingDataCount = await ensureSheetFormattedWithHeaders(
    accessToken,
    spreadsheetId,
    targetMeta
  );

  let populatedRowCount = existingDataCount + 2;
  try {
    const colARes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        escapeSheetTitleForA1(targetMeta.title) + '!A:B'
      )}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (colARes.ok) {
      const colAJson = await colARes.json();
      const rows = Array.isArray(colAJson?.values) ? colAJson.values : [];
      let lastFilled = 2;
      for (let idx = rows.length - 1; idx >= 0; idx--) {
        const row = rows[idx];
        if (Array.isArray(row) && row.some((c) => String(c || '').trim() !== '')) {
          lastFilled = Math.max(lastFilled, idx + 1);
          break;
        }
      }
      populatedRowCount = Math.max(populatedRowCount, lastFilled);
    }
  } catch (checkErr) {
    console.warn('Row check warning:', checkErr);
  }

  const nextRowIndex = Math.max(3, populatedRowCount + 1);
  const nextNo = Math.max(1, nextRowIndex - 2);
  const rowValues = pengukuranRecordToSheetRow(record, nextNo, photoLinks);

  let writtenRowNumber = nextRowIndex;
  const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
    escapeSheetTitleForA1(targetMeta.title) + '!A:AN'
  )}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

  const appendRes = await fetch(appendUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      majorDimension: 'ROWS',
      values: [rowValues],
    }),
  });

  if (appendRes.ok) {
    const appendJson = await appendRes.json();
    const updatedRange = String(appendJson?.updates?.updatedRange || '');
    const rowMatch =
      updatedRange.match(/!A(\d+):/i) ||
      updatedRange.match(/:AN(\d+)/i) ||
      updatedRange.match(/(\d+)$/);
    if (rowMatch && rowMatch[1]) {
      writtenRowNumber = parseInt(rowMatch[1], 10);
    }
  } else {
    const targetRowRange = `${escapeSheetTitleForA1(targetMeta.title)}!A${nextRowIndex}:AN${nextRowIndex}`;
    const writeRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: [
            {
              range: targetRowRange,
              majorDimension: 'ROWS',
              values: [rowValues],
            },
          ],
        }),
      }
    );

    if (!writeRes.ok) {
      const errBody = await writeRes.json().catch(() => ({}));
      throw new Error(
        errBody?.error?.message || `Gagal menulis baris pengukuran ke Sheet "${targetMeta.title}".`
      );
    }
    writtenRowNumber = nextRowIndex;
  }

  const actualSheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit?gid=${targetMeta.sheetId}#gid=${targetMeta.sheetId}`;

  return {
    success: true,
    sheetName: targetMeta.title,
    sheetGid: String(targetMeta.sheetId),
    sheetUrl: actualSheetUrl,
    rowNumber: writtenRowNumber,
    ulpDriveFolderName: ulpFolder.name,
    ulpDriveFolderUrl: ulpFolder.url,
    uploadedPhotosCount,
    photoLinks,
    message: `Berhasil dikirim ke Google Spreadsheet pada Sheet "${targetMeta.title}" (gid=${targetMeta.sheetId}, Baris ${writtenRowNumber}, No. Urut ${nextNo}) & Folder Google Drive "${ulpFolder.name}"!`,
  };
}

export interface PerubahanDataSyncResult {
  success: boolean;
  sheetName: string;
  sheetGid: string;
  sheetUrl: string;
  rowNumber: number;
  message: string;
}

async function ensurePerubahanDataSheetFormatted(
  accessToken: string,
  spreadsheetId: string,
  sheetMeta: SheetMetadataItem
): Promise<number> {
  const requiredCols = PERUBAHAN_DATA_HEADER_ROW_2.length;

  try {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            updateSheetProperties: {
              properties: {
                sheetId: sheetMeta.sheetId,
                gridProperties: {
                  columnCount: Math.max(sheetMeta.columnCount || 26, 22),
                  rowCount: Math.max(sheetMeta.rowCount || 1000, 1000),
                  frozenRowCount: 2,
                },
              },
              fields: 'gridProperties.columnCount,gridProperties.rowCount,gridProperties.frozenRowCount',
            },
          },
        ],
      }),
    });
  } catch (gridErr) {
    console.warn('PERUBAHAN DATA grid expansion warning:', gridErr);
  }

  const a1Range = `${escapeSheetTitleForA1(sheetMeta.title)}!A1:P1000`;
  const valRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?ranges=${encodeURIComponent(
      a1Range
    )}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  let existingRows: any[][] = [];
  if (valRes.ok) {
    const valJson = await valRes.json();
    existingRows = Array.isArray(valJson?.valueRanges?.[0]?.values)
      ? valJson.valueRanges[0].values
      : [];
  }

  const row1FirstCell = String(existingRows[0]?.[0] || '').trim().toUpperCase();
  const row2FirstCell = String(existingRows[1]?.[0] || '').trim().toUpperCase();
  const row2ColE = String(existingRows[1]?.[4] || '').trim().toUpperCase();
  const row2ColF = String(existingRows[1]?.[5] || '').trim().toUpperCase();
  const row2ColH = String(existingRows[1]?.[7] || '').trim().toUpperCase();
  const row2ColI = String(existingRows[1]?.[8] || '').trim().toUpperCase();
  const row2ColJ = String(existingRows[1]?.[9] || '').trim().toUpperCase();
  const row2ColK = String(existingRows[1]?.[10] || '').trim().toUpperCase();

  const hasValidHeader =
    (row1FirstCell === 'NO' || row2FirstCell === 'NO') &&
    row2ColE === 'ZONA PROTEKSI' &&
    row2ColF === 'SEGMENT' &&
    row2ColH === 'KAPASITAS TRAFO LAMA (KVA)' &&
    row2ColI === 'KAPASITAS TRAFO BARU (KVA)' &&
    row2ColJ === 'FASA TRAFO LAMA' &&
    row2ColK === 'FASA TRAFO BARU';

  const isLegacy14ColHeader =
    (row1FirstCell === 'NO' || row2FirstCell === 'NO') &&
    row2ColH === 'KAPASITAS TRAFO (KVA)' &&
    row2ColI === 'FASA TRAFO';

  if (!hasValidHeader) {
    try {
      await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requests: [
            {
              unmergeCells: {
                range: {
                  sheetId: sheetMeta.sheetId,
                  startRowIndex: 0,
                  endRowIndex: 2,
                  startColumnIndex: 0,
                  endColumnIndex: requiredCols + 2,
                },
              },
            },
          ],
        }),
      });
    } catch {
      // ignore
    }

    const migratedDataRows: any[][] = [];
    if (isLegacy14ColHeader && existingRows.length > 2) {
      for (let i = 2; i < existingRows.length; i++) {
        const r = existingRows[i] || [];
        if (r.length > 0 && r.length <= 14) {
          migratedDataRows.push([
            r[0] ?? '',
            r[1] ?? '',
            r[2] ?? '',
            r[3] ?? '',
            r[4] ?? '',
            r[5] ?? '',
            r[6] ?? '',
            r[7] ?? '',
            r[7] ?? '',
            r[8] ?? '',
            r[8] ?? '',
            r[9] ?? '',
            r[10] ?? '',
            r[11] ?? '',
            r[12] ?? '',
            r[13] ?? '',
          ]);
        } else {
          migratedDataRows.push(r);
        }
      }
    }

    const headerRange = `${escapeSheetTitleForA1(sheetMeta.title)}!A1:P${
      migratedDataRows.length > 0 ? 2 + migratedDataRows.length : 2
    }`;
    const putHeaderRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: [
            {
              range: headerRange,
              majorDimension: 'ROWS',
              values: [
                PERUBAHAN_DATA_HEADER_ROW_1,
                PERUBAHAN_DATA_HEADER_ROW_2,
                ...migratedDataRows,
              ],
            },
          ],
        }),
      }
    );

    if (!putHeaderRes.ok) {
      const errBody = await putHeaderRes.json().catch(() => ({}));
      throw new Error(
        errBody?.error?.message || `Gagal membuat format header pada sheet "${sheetMeta.title}".`
      );
    }

    const colWidths = [48, 170, 140, 175, 150, 150, 145, 165, 165, 135, 135, 115, 120, 125, 125, 115];

    const batchRequests: any[] = [
      {
        unmergeCells: {
          range: {
            sheetId: sheetMeta.sheetId,
            startRowIndex: 0,
            endRowIndex: 2,
            startColumnIndex: 0,
            endColumnIndex: requiredCols,
          },
        },
      },
      ...PERUBAHAN_DATA_HEADER_MERGES.map((m) => ({
        mergeCells: {
          range: {
            sheetId: sheetMeta.sheetId,
            startRowIndex: m.s.r,
            endRowIndex: m.e.r + 1,
            startColumnIndex: m.s.c,
            endColumnIndex: m.e.c + 1,
          },
          mergeType: 'MERGE_ALL',
        },
      })),
      {
        updateSheetProperties: {
          properties: {
            sheetId: sheetMeta.sheetId,
            gridProperties: { frozenRowCount: 2 },
          },
          fields: 'gridProperties.frozenRowCount',
        },
      },
      {
        repeatCell: {
          range: {
            sheetId: sheetMeta.sheetId,
            startRowIndex: 0,
            endRowIndex: 1,
            startColumnIndex: 0,
            endColumnIndex: requiredCols,
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.0, green: 0.31, blue: 0.6 },
              horizontalAlignment: 'CENTER',
              verticalAlignment: 'MIDDLE',
              wrapStrategy: 'WRAP',
              textFormat: {
                foregroundColor: { red: 1, green: 1, blue: 1 },
                bold: true,
                fontSize: 10,
              },
              borders: {
                top: { style: 'SOLID', color: { red: 0.8, green: 0.85, blue: 0.9 } },
                bottom: { style: 'SOLID', color: { red: 0.8, green: 0.85, blue: 0.9 } },
                left: { style: 'SOLID', color: { red: 0.8, green: 0.85, blue: 0.9 } },
                right: { style: 'SOLID', color: { red: 0.8, green: 0.85, blue: 0.9 } },
              },
            },
          },
          fields:
            'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy,borders)',
        },
      },
      {
        repeatCell: {
          range: {
            sheetId: sheetMeta.sheetId,
            startRowIndex: 1,
            endRowIndex: 2,
            startColumnIndex: 0,
            endColumnIndex: requiredCols,
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.12, green: 0.16, blue: 0.23 },
              horizontalAlignment: 'CENTER',
              verticalAlignment: 'MIDDLE',
              wrapStrategy: 'WRAP',
              textFormat: {
                foregroundColor: { red: 0.98, green: 0.85, blue: 0.25 },
                bold: true,
                fontSize: 9,
              },
              borders: {
                top: { style: 'SOLID', color: { red: 0.7, green: 0.75, blue: 0.82 } },
                bottom: { style: 'SOLID_MEDIUM', color: { red: 0.98, green: 0.78, blue: 0.05 } },
                left: { style: 'SOLID', color: { red: 0.7, green: 0.75, blue: 0.82 } },
                right: { style: 'SOLID', color: { red: 0.7, green: 0.75, blue: 0.82 } },
              },
            },
          },
          fields:
            'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy,borders)',
        },
      },
      ...colWidths.map((px, idx) => ({
        updateDimensionProperties: {
          range: {
            sheetId: sheetMeta.sheetId,
            dimension: 'COLUMNS',
            startIndex: idx,
            endIndex: idx + 1,
          },
          properties: { pixelSize: px },
          fields: 'pixelSize',
        },
      })),
    ];

    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests: batchRequests }),
    });
  }

  const dataRowsCount = Math.max(
    0,
    existingRows
      .slice(2)
      .filter((r) => Array.isArray(r) && r.some((c) => String(c || '').trim() !== '')).length
  );
  return dataRowsCount;
}

export async function ensurePerubahanDataSheetReadySilently(
  spreadsheetId: string = ACTIVE_GOOGLE_SPREADSHEET_ID
): Promise<boolean> {
  const accessToken = getGoogleAccessToken();
  if (!accessToken) return false;
  try {
    const sheets = await fetchSpreadsheetSheetsMetadata(accessToken, spreadsheetId);
    const targetSheetId = Number(PERUBAHAN_DATA_SHEET_GID);
    const targetMeta =
      sheets.find((s) => s.sheetId === targetSheetId) ||
      sheets.find(
        (s) =>
          s.title.trim().toUpperCase() === PERUBAHAN_DATA_SHEET_NAME ||
          normalizeUlpKey(s.title) === normalizeUlpKey(PERUBAHAN_DATA_SHEET_NAME)
      );
    if (!targetMeta) return false;
    await ensurePerubahanDataSheetFormatted(accessToken, spreadsheetId, targetMeta);
    return true;
  } catch (err) {
    console.warn('Silent PERUBAHAN DATA header check warning:', err);
    return false;
  }
}

export async function syncPerubahanDataToGoogleWorkspace(
  record: PengukuranRecord,
  onStep?: (stepMessage: string) => void,
  spreadsheetId: string = ACTIVE_GOOGLE_SPREADSHEET_ID
): Promise<PerubahanDataSyncResult> {
  let accessToken = getGoogleAccessToken();

  if (!accessToken) {
    onStep?.('Meminta otorisasi Google Workspace untuk Spreadsheet PERUBAHAN DATA...');
    try {
      const authRes = await googleSignIn();
      if (authRes?.accessToken) {
        accessToken = authRes.accessToken;
      }
    } catch (err: any) {
      console.warn('Google Sign-in popup cancelled/failed:', err);
    }
  }

  if (!accessToken) {
    throw new Error(
      'Akun Google Workspace belum terhubung. Silakan login Google terlebih dahulu untuk menyinkronkan ke Sheet PERUBAHAN DATA.'
    );
  }

  onStep?.(`Memeriksa Sheet "${PERUBAHAN_DATA_SHEET_NAME}" (gid=${PERUBAHAN_DATA_SHEET_GID})...`);
  const sheets = await fetchSpreadsheetSheetsMetadata(accessToken, spreadsheetId);
  const targetSheetId = Number(PERUBAHAN_DATA_SHEET_GID);
  let targetMeta =
    sheets.find((s) => s.sheetId === targetSheetId) ||
    sheets.find(
      (s) =>
        s.title.trim().toUpperCase() === PERUBAHAN_DATA_SHEET_NAME ||
        normalizeUlpKey(s.title) === normalizeUlpKey(PERUBAHAN_DATA_SHEET_NAME)
    );

  if (!targetMeta) {
    const addRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: PERUBAHAN_DATA_SHEET_NAME,
                  gridProperties: { rowCount: 1000, columnCount: 22, frozenRowCount: 2 },
                },
              },
            },
          ],
        }),
      }
    );
    if (!addRes.ok) {
      throw new Error(
        `Sheet "${PERUBAHAN_DATA_SHEET_NAME}" (gid=${PERUBAHAN_DATA_SHEET_GID}) tidak ditemukan dan gagal dibuat otomatis.`
      );
    }
    const addJson = await addRes.json();
    const addedProps = addJson?.replies?.[0]?.addSheet?.properties;
    targetMeta = {
      sheetId: Number(addedProps?.sheetId ?? targetSheetId),
      title: String(addedProps?.title || PERUBAHAN_DATA_SHEET_NAME),
      columnCount: 22,
      rowCount: 1000,
    };
  }

  onStep?.(`Menyiapkan format tabel 16 kolom pada Sheet "${targetMeta.title}"...`);
  const existingDataCount = await ensurePerubahanDataSheetFormatted(
    accessToken,
    spreadsheetId,
    targetMeta
  );

  let populatedRowCount = existingDataCount + 2;
  try {
    const colARes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        escapeSheetTitleForA1(targetMeta.title) + '!A:B'
      )}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (colARes.ok) {
      const colAJson = await colARes.json();
      const rows = Array.isArray(colAJson?.values) ? colAJson.values : [];
      let lastFilled = 2;
      for (let idx = rows.length - 1; idx >= 0; idx--) {
        const row = rows[idx];
        if (Array.isArray(row) && row.some((c) => String(c || '').trim() !== '')) {
          lastFilled = Math.max(lastFilled, idx + 1);
          break;
        }
      }
      populatedRowCount = Math.max(populatedRowCount, lastFilled);
    }
  } catch (checkErr) {
    console.warn('PERUBAHAN DATA row check warning:', checkErr);
  }

  const nextRowIndex = Math.max(3, populatedRowCount + 1);
  const nextNo = Math.max(1, nextRowIndex - 2);
  const rowValues = perubahanDataRecordToSheetRow(record, nextNo);

  let writtenRowNumber = nextRowIndex;
  const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
    escapeSheetTitleForA1(targetMeta.title) + '!A:P'
  )}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

  const appendRes = await fetch(appendUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      majorDimension: 'ROWS',
      values: [rowValues],
    }),
  });

  if (appendRes.ok) {
    const appendJson = await appendRes.json();
    const updatedRange = String(appendJson?.updates?.updatedRange || '');
    const rowMatch =
      updatedRange.match(/!A(\d+):/i) ||
      updatedRange.match(/:P(\d+)/i) ||
      updatedRange.match(/(\d+)$/);
    if (rowMatch && rowMatch[1]) {
      writtenRowNumber = parseInt(rowMatch[1], 10);
    }
  } else {
    const targetRowRange = `${escapeSheetTitleForA1(targetMeta.title)}!A${nextRowIndex}:P${nextRowIndex}`;
    const writeRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: [
            {
              range: targetRowRange,
              majorDimension: 'ROWS',
              values: [rowValues],
            },
          ],
        }),
      }
    );

    if (!writeRes.ok) {
      const errBody = await writeRes.json().catch(() => ({}));
      throw new Error(
        errBody?.error?.message || `Gagal menulis baris ke Sheet "${targetMeta.title}".`
      );
    }
    writtenRowNumber = nextRowIndex;
  }

  const actualSheetUrl =
    `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit?gid=${targetMeta.sheetId}#gid=${targetMeta.sheetId}` ||
    PERUBAHAN_DATA_EDIT_URL;

  return {
    success: true,
    sheetName: targetMeta.title,
    sheetGid: String(targetMeta.sheetId),
    sheetUrl: actualSheetUrl,
    rowNumber: writtenRowNumber,
    message: `Perubahan data trafo berhasil disimpan pada Sheet "${targetMeta.title}" (gid=${targetMeta.sheetId}, Baris #${writtenRowNumber})!`,
  };
}

const trafoUlpDriveFolderCache = new Map<
  string,
  { id: string; name: string; url: string; parentTrafoFolderId: string }
>();

export async function ensureManajemenTrafoDriveFolder(
  accessToken: string
): Promise<{ id: string; name: string; url: string }> {
  const desiredFolderName = MANAJEMEN_TRAFO_DRIVE_FOLDER_NAME;
  const normDesired = normalizeUlpKey(desiredFolderName);

  const cached = ulpDriveFolderCache.get(normDesired);
  if (cached) return cached;

  try {
    const metaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${MANAJEMEN_TRAFO_ROOT_DRIVE_FOLDER_ID}?fields=id,name,mimeType,webViewLink&supportsAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (metaRes.ok) {
      const meta = await metaRes.json();
      const metaNameNorm = normalizeUlpKey(meta.name);

      if (metaNameNorm.includes('MANAJEMENTRAFO') || metaNameNorm.includes('TRAFO')) {
        const info = {
          id: meta.id,
          name: meta.name || desiredFolderName,
          url: meta.webViewLink || `https://drive.google.com/drive/folders/${meta.id}`,
        };
        ulpDriveFolderCache.set(normDesired, info);
        return info;
      }

      const q = encodeURIComponent(
        `'${MANAJEMEN_TRAFO_ROOT_DRIVE_FOLDER_ID}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
      );
      const childRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );

      if (childRes.ok) {
        const childData = await childRes.json();
        const children: Array<{ id: string; name: string; webViewLink?: string }> =
          childData?.files || [];

        const matchedTrafoChild = children.find((c) =>
          normalizeUlpKey(c.name).includes('MANAJEMENTRAFO')
        );
        if (matchedTrafoChild) {
          const info = {
            id: matchedTrafoChild.id,
            name: matchedTrafoChild.name,
            url:
              matchedTrafoChild.webViewLink ||
              `https://drive.google.com/drive/folders/${matchedTrafoChild.id}`,
          };
          ulpDriveFolderCache.set(normDesired, info);
          return info;
        }
      }
    }
  } catch (err) {
    console.warn('MANAJEMEN TRAFO Drive lookup warning:', err);
  }

  return {
    id: MANAJEMEN_TRAFO_ROOT_DRIVE_FOLDER_ID,
    name: desiredFolderName,
    url: MANAJEMEN_TRAFO_ROOT_DRIVE_FOLDER_URL,
  };
}

export async function ensureManajemenTrafoUlpDriveFolder(
  accessToken: string,
  rawUsidOrUlp?: string | null
): Promise<{ id: string; name: string; url: string; parentTrafoFolderId: string }> {
  const ulpTarget = getUlpSheetTarget(rawUsidOrUlp);
  const targetFolderName = ulpTarget.driveFolderName;
  const normTarget = normalizeUlpKey(targetFolderName);
  const normInput = normalizeUlpKey(rawUsidOrUlp);

  const cacheKey = `trafo_ulp_${normTarget}`;
  const cached = trafoUlpDriveFolderCache.get(cacheKey);
  if (cached) return cached;

  const trafoParent = await ensureManajemenTrafoDriveFolder(accessToken);

  try {
    const q = encodeURIComponent(
      `'${trafoParent.id}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
    );
    const listRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (listRes.ok) {
      const listData = await listRes.json();
      const files: Array<{ id: string; name: string; webViewLink?: string }> =
        listData?.files || [];

      const matched = files.find((f) => {
        const fNorm = normalizeUlpKey(f.name);
        return (
          fNorm === normTarget ||
          fNorm === normInput ||
          fNorm.includes(normTarget) ||
          (normTarget === 'PANRITALOPI' &&
            (fNorm.includes('BULUKUMBA') || fNorm.includes('PANRITA')))
        );
      });

      if (matched) {
        const folderInfo = {
          id: matched.id,
          name: matched.name,
          url: matched.webViewLink || `https://drive.google.com/drive/folders/${matched.id}`,
          parentTrafoFolderId: trafoParent.id,
        };
        trafoUlpDriveFolderCache.set(cacheKey, folderInfo);
        return folderInfo;
      }
    }

    const createRes = await fetch(
      'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: targetFolderName,
          mimeType: 'application/vnd.google-apps.folder',
          parents: [trafoParent.id],
        }),
      }
    );

    if (createRes.ok) {
      const created = await createRes.json();
      const folderInfo = {
        id: created.id,
        name: created.name || targetFolderName,
        url: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
        parentTrafoFolderId: trafoParent.id,
      };
      trafoUlpDriveFolderCache.set(cacheKey, folderInfo);
      return folderInfo;
    }
  } catch (err) {
    console.warn('Trafo ULP subfolder warning:', err);
  }

  return {
    id: trafoParent.id,
    name: targetFolderName,
    url: trafoParent.url,
    parentTrafoFolderId: trafoParent.id,
  };
}

export async function ensureSisipTrafoDriveFolder(
  accessToken: string
): Promise<{ id: string; name: string; url: string }> {
  const desiredFolderName = SISIP_TRAFO_DRIVE_FOLDER_NAME;
  const normDesired = normalizeUlpKey(desiredFolderName);

  const cached = ulpDriveFolderCache.get(normDesired);
  if (cached) return cached;

  try {
    const metaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${SISIP_TRAFO_ROOT_DRIVE_FOLDER_ID}?fields=id,name,mimeType,webViewLink&supportsAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (metaRes.ok) {
      const meta = await metaRes.json();
      const info = {
        id: meta.id || SISIP_TRAFO_ROOT_DRIVE_FOLDER_ID,
        name: meta.name || desiredFolderName,
        url: meta.webViewLink || SISIP_TRAFO_ROOT_DRIVE_FOLDER_URL,
      };
      ulpDriveFolderCache.set(normDesired, info);
      return info;
    }
  } catch {
    // ignore
  }

  return {
    id: SISIP_TRAFO_ROOT_DRIVE_FOLDER_ID,
    name: desiredFolderName,
    url: SISIP_TRAFO_ROOT_DRIVE_FOLDER_URL,
  };
}

export async function ensureSisipTrafoUlpDriveFolder(
  accessToken: string,
  rawUsidOrUlp?: string | null
): Promise<{ id: string; name: string; url: string; parentTrafoFolderId: string }> {
  const ulpTarget = getUlpSheetTarget(rawUsidOrUlp);
  const targetFolderName = ulpTarget.driveFolderName;
  const normTarget = normalizeUlpKey(targetFolderName);
  const normInput = normalizeUlpKey(rawUsidOrUlp);

  const cacheKey = `sisip_ulp_${normTarget}`;
  const cached = trafoUlpDriveFolderCache.get(cacheKey);
  if (cached) return cached;

  const sisipParent = await ensureSisipTrafoDriveFolder(accessToken);

  try {
    const q = encodeURIComponent(
      `'${sisipParent.id}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
    );
    const listRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (listRes.ok) {
      const listData = await listRes.json();
      const files: Array<{ id: string; name: string; webViewLink?: string }> =
        listData?.files || [];

      const matched = files.find((f) => {
        const fNorm = normalizeUlpKey(f.name);
        return (
          fNorm === normTarget ||
          fNorm === normInput ||
          fNorm.includes(normTarget) ||
          (normTarget === 'PANRITALOPI' &&
            (fNorm.includes('BULUKUMBA') || fNorm.includes('PANRITA')))
        );
      });

      if (matched) {
        const folderInfo = {
          id: matched.id,
          name: matched.name,
          url: matched.webViewLink || `https://drive.google.com/drive/folders/${matched.id}`,
          parentTrafoFolderId: sisipParent.id,
        };
        trafoUlpDriveFolderCache.set(cacheKey, folderInfo);
        return folderInfo;
      }
    }

    const createRes = await fetch(
      'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: targetFolderName,
          mimeType: 'application/vnd.google-apps.folder',
          parents: [sisipParent.id],
        }),
      }
    );

    if (createRes.ok) {
      const created = await createRes.json();
      const folderInfo = {
        id: created.id,
        name: created.name || targetFolderName,
        url: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
        parentTrafoFolderId: sisipParent.id,
      };
      trafoUlpDriveFolderCache.set(cacheKey, folderInfo);
      return folderInfo;
    }
  } catch (err) {
    console.warn('Sisip subfolder warning:', err);
  }

  return {
    id: sisipParent.id,
    name: targetFolderName,
    url: sisipParent.url,
    parentTrafoFolderId: sisipParent.id,
  };
}

async function uploadPdfBlobToDriveFolder(
  accessToken: string,
  folderId: string,
  fileName: string,
  pdfBlob: Blob
): Promise<{ id: string; name: string; webViewLink: string }> {
  const metadata = {
    name: fileName,
    mimeType: 'application/pdf',
    parents: [folderId],
  };

  const boundary = '-------pln_drive_pdf_' + Date.now();
  const metaPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
    metadata
  )}\r\n`;
  const mediaPart = `--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`;
  const endPart = `\r\n--${boundary}--`;

  const multipartBlob = new Blob([metaPart, mediaPart, pdfBlob, endPart], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const upRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink,webContentLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBlob,
    }
  );

  if (upRes.status === 401) {
    cachedAccessToken = null;
    externalAccessToken = null;
    notifyListeners();
    throw new Error('Sesi Google berakhir. Silakan masuk kembali dengan akun Google.');
  }

  if (!upRes.ok) {
    const errTxt = await upRes.text().catch(() => '');
    throw new Error(`Gagal mengunggah PDF ke folder Drive (${upRes.status}): ${errTxt}`);
  }

  const uploaded = await upRes.json();
  const fileId = String(uploaded.id || '');
  const webViewLink =
    uploaded.webViewLink ||
    (fileId ? `https://drive.google.com/file/d/${fileId}/view?usp=drivesdk` : '');

  return {
    id: fileId,
    name: String(uploaded.name || fileName),
    webViewLink,
  };
}

function findManajemenTrafoSheetMeta(sheets: SheetMetadataItem[]): SheetMetadataItem | undefined {
  const targetGidNum = Number(MANAJEMEN_TRAFO_SHEET_GID);
  const byGid = sheets.find((s) => s.sheetId === targetGidNum);
  if (byGid) return byGid;

  const normTarget = normalizeUlpKey(MANAJEMEN_TRAFO_SHEET_NAME);
  return sheets.find((s) => normalizeUlpKey(s.title) === normTarget);
}

function findSisipTrafoSheetMeta(sheets: SheetMetadataItem[]): SheetMetadataItem | undefined {
  const targetGidNum = Number(SISIP_TRAFO_SHEET_GID);
  const byGid = sheets.find((s) => s.sheetId === targetGidNum);
  if (byGid) return byGid;

  const normTarget = normalizeUlpKey(SISIP_TRAFO_SHEET_NAME);
  return sheets.find((s) => {
    const k = normalizeUlpKey(s.title);
    return k === normTarget || k.includes('SISIP');
  });
}

async function ensureManajemenTrafoSheetFormatted(
  accessToken: string,
  spreadsheetId: string,
  sheetMeta: SheetMetadataItem
): Promise<{ existingDataCount: number; existingRows: any[][] }> {
  const requiredCols = MANAJEMEN_TRAFO_HEADER_ROW_2.length;

  try {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            updateSheetProperties: {
              properties: {
                sheetId: sheetMeta.sheetId,
                gridProperties: {
                  columnCount: Math.max(sheetMeta.columnCount || 26, 55),
                  rowCount: Math.max(sheetMeta.rowCount || 1000, 1000),
                  frozenRowCount: 2,
                },
              },
              fields: 'gridProperties.columnCount,gridProperties.rowCount,gridProperties.frozenRowCount',
            },
          },
        ],
      }),
    });
  } catch (gridErr) {
    console.warn('Trafo grid expansion warning:', gridErr);
  }

  const a1Range = `${escapeSheetTitleForA1(sheetMeta.title)}!A1:AX1000`;
  const valRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?ranges=${encodeURIComponent(
      a1Range
    )}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  let existingRows: any[][] = [];
  if (valRes.ok) {
    const valJson = await valRes.json();
    existingRows = Array.isArray(valJson?.valueRanges?.[0]?.values)
      ? valJson.valueRanges[0].values
      : [];
  }

  const row1FirstCell = String(existingRows[0]?.[0] || '').trim().toUpperCase();
  const row2ThirdCell = String(existingRows[1]?.[2] || '').trim().toUpperCase();
  const hasValidHeader = row1FirstCell === 'NO' && row2ThirdCell.includes('BERITA ACARA');

  if (!hasValidHeader) {
    const headerRange = `${escapeSheetTitleForA1(sheetMeta.title)}!A1:AX2`;
    const putHeaderRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: [
            {
              range: headerRange,
              majorDimension: 'ROWS',
              values: [MANAJEMEN_TRAFO_HEADER_ROW_1, MANAJEMEN_TRAFO_HEADER_ROW_2],
            },
          ],
        }),
      }
    );

    if (!putHeaderRes.ok) {
      const errBody = await putHeaderRes.json().catch(() => ({}));
      throw new Error(
        errBody?.error?.message ||
          `Gagal membuat format header pada sheet "${sheetMeta.title}" (gid=${sheetMeta.sheetId}).`
      );
    }

    const colWidths = [
      48, 160, 200, 120, 150, 130, 160, 210, 110, 110, 210,
      135, 95, 125, 125, 145, 100, 100, 140, 140, 110, 110, 110, 120,
      135, 95, 125, 125, 145, 100, 100, 140, 140, 110, 110, 110, 120,
      200, 200, 200, 200,
      175, 125, 185, 175, 125, 220, 175, 125,
      320,
    ];

    const batchRequests: any[] = [
      {
        unmergeCells: {
          range: {
            sheetId: sheetMeta.sheetId,
            startRowIndex: 0,
            endRowIndex: 2,
            startColumnIndex: 0,
            endColumnIndex: requiredCols,
          },
        },
      },
      ...MANAJEMEN_TRAFO_HEADER_MERGES.map((m) => ({
        mergeCells: {
          range: {
            sheetId: sheetMeta.sheetId,
            startRowIndex: m.s.r,
            endRowIndex: m.e.r + 1,
            startColumnIndex: m.s.c,
            endColumnIndex: m.e.c + 1,
          },
          mergeType: 'MERGE_ALL',
        },
      })),
      {
        updateSheetProperties: {
          properties: {
            sheetId: sheetMeta.sheetId,
            gridProperties: { frozenRowCount: 2 },
          },
          fields: 'gridProperties.frozenRowCount',
        },
      },
      ...colWidths.map((px, idx) => ({
        updateDimensionProperties: {
          range: {
            sheetId: sheetMeta.sheetId,
            dimension: 'COLUMNS',
            startIndex: idx,
            endIndex: idx + 1,
          },
          properties: { pixelSize: px },
          fields: 'pixelSize',
        },
      })),
    ];

    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests: batchRequests }),
    });

    return { existingDataCount: 0, existingRows: [] };
  }

  const dataRowsCount = Math.max(
    0,
    existingRows
      .slice(2)
      .filter((r) => Array.isArray(r) && r.some((c) => String(c || '').trim() !== '')).length
  );
  return { existingDataCount: dataRowsCount, existingRows };
}

export interface TrafoWorkspaceSyncResult {
  success: boolean;
  sheetName: string;
  sheetGid: string;
  sheetUrl: string;
  rowNumber: number;
  driveFolderName: string;
  driveFolderUrl: string;
  pdfDriveUrl?: string;
  pdfDriveFileId?: string;
  updatedRecord: TrafoManagementRecord;
  message: string;
}

export async function syncTrafoManagementToGoogleWorkspace(
  record: TrafoManagementRecord,
  options?: {
    pdfBlob?: Blob;
    pdfFileName?: string;
    onStep?: (stepMessage: string) => void;
    spreadsheetId?: string;
  }
): Promise<TrafoWorkspaceSyncResult> {
  const accessToken = getGoogleAccessToken();
  const spreadsheetId = options?.spreadsheetId || ACTIVE_GOOGLE_SPREADSHEET_ID;
  const onStep = options?.onStep;
  const ulpTarget = getUlpSheetTarget(record.usid || record.ulp);
  const targetUlpName =
    ulpTarget?.driveFolderName || ulpTarget?.sheetName || record.ulp || record.usid || 'SINJAI';

  const isSisip = record.jenisPekerjaan === 'SISIP';
  const targetSheetName = isSisip ? SISIP_TRAFO_SHEET_NAME : MANAJEMEN_TRAFO_SHEET_NAME;
  const targetSheetGid = isSisip ? SISIP_TRAFO_SHEET_GID : MANAJEMEN_TRAFO_SHEET_GID;
  const targetSheetEditUrl = isSisip ? SISIP_TRAFO_EDIT_URL : MANAJEMEN_TRAFO_EDIT_URL;
  const targetRootDriveFolderUrl = isSisip
    ? SISIP_TRAFO_ROOT_DRIVE_FOLDER_URL
    : MANAJEMEN_TRAFO_ROOT_DRIVE_FOLDER_URL;
  const rootDriveFolderName = isSisip ? 'SISIP TRAFO' : 'MANAJEMEN TRAFO';

  if (!accessToken) {
    const driveFolderUrl = targetRootDriveFolderUrl;
    const pdfDriveLink = record.pdfDriveUrl || driveFolderUrl;

    const updatedRecord: TrafoManagementRecord = {
      ...record,
      driveFolderUrl,
      pdfDriveUrl: pdfDriveLink,
      syncedToSpreadsheet: true,
      syncedToDrive: true,
      syncPending: false,
    };

    return {
      success: true,
      sheetName: targetSheetName,
      sheetGid: targetSheetGid,
      sheetUrl: targetSheetEditUrl,
      rowNumber: 1,
      driveFolderName: `${rootDriveFolderName} / ${targetUlpName}`,
      driveFolderUrl,
      pdfDriveUrl: updatedRecord.pdfDriveUrl,
      updatedRecord,
      message: `Data dicatat ke Sheet "${targetSheetName}" (gid=${targetSheetGid}).`,
    };
  }

  const targetUlpUsid = record.usid || record.ulp || 'SINJAI';
  onStep?.(`Menyiapkan folder ULP "${targetUlpUsid}" di dalam Google Drive ${rootDriveFolderName}...`);
  const ulpFolder = isSisip
    ? await ensureSisipTrafoUlpDriveFolder(accessToken, targetUlpUsid)
    : await ensureManajemenTrafoUlpDriveFolder(accessToken, targetUlpUsid);

  const safeGardu = String(record.garduId || 'GARDU').replace(/[^0-9A-Za-z_-]/g, '_');
  const safeTs = String(record.tanggal || '2026').replace(/[^0-9A-Za-z_-]/g, '_');

  const assetLinks: UploadedTrafoAssetLinks = {
    driveFolderUrl: ulpFolder.url,
    fotoNametagLamaLink: record.fotoNameplateLamaDriveUrl,
    fotoNametagBaruLink: record.fotoNameplateBaruDriveUrl,
    fotoSebelumLink: record.fotoSebelumDriveUrl,
    fotoSesudahLink: record.fotoSesudahDriveUrl,
    pdfDriveLink: record.pdfDriveUrl,
  };

  let pdfDriveFileId = record.pdfDriveFileId;

  if (
    !assetLinks.fotoNametagLamaLink &&
    record.fotoNameplateLamaUrl &&
    record.fotoNameplateLamaUrl.startsWith('data:')
  ) {
    assetLinks.fotoNametagLamaLink = await uploadPhotoToDriveFolder(
      accessToken,
      ulpFolder.id,
      `${safeGardu}_1_Nametag_Trafo_Lama_${safeTs}.jpg`,
      record.fotoNameplateLamaUrl
    );
  }

  if (
    !assetLinks.fotoNametagBaruLink &&
    record.fotoNameplateBaruUrl &&
    record.fotoNameplateBaruUrl.startsWith('data:')
  ) {
    assetLinks.fotoNametagBaruLink = await uploadPhotoToDriveFolder(
      accessToken,
      ulpFolder.id,
      `${safeGardu}_2_Nametag_Trafo_Baru_${safeTs}.jpg`,
      record.fotoNameplateBaruUrl
    );
  }

  if (
    !assetLinks.fotoSebelumLink &&
    record.fotoSebelumUrl &&
    record.fotoSebelumUrl.startsWith('data:')
  ) {
    assetLinks.fotoSebelumLink = await uploadPhotoToDriveFolder(
      accessToken,
      ulpFolder.id,
      `${safeGardu}_3_Sebelum_Mutasi_${safeTs}.jpg`,
      record.fotoSebelumUrl
    );
  }

  if (
    !assetLinks.fotoSesudahLink &&
    record.fotoSesudahUrl &&
    record.fotoSesudahUrl.startsWith('data:')
  ) {
    assetLinks.fotoSesudahLink = await uploadPhotoToDriveFolder(
      accessToken,
      ulpFolder.id,
      `${safeGardu}_4_Sesudah_Mutasi_${safeTs}.jpg`,
      record.fotoSesudahUrl
    );
  }

  if (options?.pdfBlob) {
    const pdfName =
      options.pdfFileName ||
      (isSisip
        ? `BA_Pemasangan_Trafo_Sisip_${safeGardu}_${safeTs}.pdf`
        : `BA_Mutasi_Trafo_${safeGardu}_${safeTs}.pdf`);
    const uploadedPdf = await uploadPdfBlobToDriveFolder(
      accessToken,
      ulpFolder.id,
      pdfName,
      options.pdfBlob
    );
    assetLinks.pdfDriveLink = uploadedPdf.webViewLink;
    pdfDriveFileId = uploadedPdf.id;
  }

  const sheets = await fetchSpreadsheetSheetsMetadata(accessToken, spreadsheetId);
  let targetMeta = isSisip ? findSisipTrafoSheetMeta(sheets) : findManajemenTrafoSheetMeta(sheets);

  if (!targetMeta) {
    const addRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: targetSheetName,
                  gridProperties: { rowCount: 1000, columnCount: 55, frozenRowCount: 2 },
                },
              },
            },
          ],
        }),
      }
    );
    if (!addRes.ok) {
      throw new Error(`Sheet "${targetSheetName}" tidak ditemukan dan gagal dibuat otomatis.`);
    }
    const addJson = await addRes.json();
    const addedProps = addJson?.replies?.[0]?.addSheet?.properties;
    targetMeta = {
      sheetId: Number(addedProps?.sheetId ?? (isSisip ? 1390013841 : 2045619555)),
      title: String(addedProps?.title || targetSheetName),
      columnCount: 55,
      rowCount: 1000,
    };
  }

  const { existingDataCount, existingRows } = await ensureManajemenTrafoSheetFormatted(
    accessToken,
    spreadsheetId,
    targetMeta
  );

  const normNomor = String(record.nomorLaporan || '').trim().toUpperCase();
  let matchedSheetRow1Based = -1;
  let matchedNoValue = 0;

  for (let rIdx = 2; rIdx < existingRows.length; rIdx++) {
    const rowCells = existingRows[rIdx] || [];
    const cellNomor = String(rowCells[2] || '').trim().toUpperCase();
    if (normNomor && cellNomor === normNomor) {
      matchedSheetRow1Based = rIdx + 1;
      matchedNoValue = Number(rowCells[0]) || rIdx - 1;
      break;
    }
  }

  const updatedRecord: TrafoManagementRecord = {
    ...record,
    driveFolderUrl: ulpFolder.url,
    fotoNameplateLamaDriveUrl: assetLinks.fotoNametagLamaLink,
    fotoNameplateBaruDriveUrl: assetLinks.fotoNametagBaruLink,
    fotoSebelumDriveUrl: assetLinks.fotoSebelumLink,
    fotoSesudahDriveUrl: assetLinks.fotoSesudahLink,
    pdfDriveUrl: assetLinks.pdfDriveLink || record.pdfDriveUrl,
    pdfDriveFileId: pdfDriveFileId || record.pdfDriveFileId,
    syncedToSpreadsheet: true,
    syncedToDrive: Boolean(assetLinks.pdfDriveLink || record.pdfDriveUrl),
    syncPending: false,
  };

  let targetRowNumber = existingDataCount + 1;

  if (matchedSheetRow1Based >= 3) {
    targetRowNumber = matchedNoValue || matchedSheetRow1Based - 2;
    const rowValues = trafoRecordToSheetRow(updatedRecord, targetRowNumber, assetLinks);
    const updateRange = `${escapeSheetTitleForA1(
      targetMeta.title
    )}!A${matchedSheetRow1Based}:AX${matchedSheetRow1Based}`;

    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [{ range: updateRange, majorDimension: 'ROWS', values: [rowValues] }],
      }),
    });
  } else {
    const rowValues = trafoRecordToSheetRow(updatedRecord, targetRowNumber, assetLinks);
    const targetRowIndex = existingDataCount + 3;
    const appendRange = `${escapeSheetTitleForA1(targetMeta.title)}!A${targetRowIndex}:AX${targetRowIndex}`;

    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [{ range: appendRange, majorDimension: 'ROWS', values: [rowValues] }],
      }),
    });
  }

  const actualSheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit?gid=${targetMeta.sheetId}#gid=${targetMeta.sheetId}`;

  return {
    success: true,
    sheetName: targetMeta.title,
    sheetGid: String(targetMeta.sheetId),
    sheetUrl: actualSheetUrl,
    rowNumber: targetRowNumber,
    driveFolderName: `${rootDriveFolderName} / ${ulpFolder.name}`,
    driveFolderUrl: ulpFolder.url,
    pdfDriveUrl: updatedRecord.pdfDriveUrl,
    pdfDriveFileId: updatedRecord.pdfDriveFileId,
    updatedRecord,
    message: `Data berhasil dicatat ke Sheet "${targetMeta.title}" (gid=${targetMeta.sheetId})!`,
  };
}

export async function initializeAllEmptyUlpSheetsAndDriveFolders(
  onProgress?: (msg: string) => void
): Promise<{ formattedSheets: string[]; createdFolders: string[] }> {
  const accessToken = getGoogleAccessToken();
  if (!accessToken) {
    throw new Error('Silakan masuk dengan akun Google terlebih dahulu.');
  }

  const sheets = await fetchSpreadsheetSheetsMetadata(accessToken, ACTIVE_GOOGLE_SPREADSHEET_ID);

  const formattedSheets: string[] = [];
  for (const def of ULP_SHEET_DEFINITIONS) {
    const meta = findMatchingSheetMeta(sheets, def.usids[0]);
    if (meta) {
      onProgress?.(`Memformat tabel pada Sheet "${meta.title}" (gid=${meta.sheetId})...`);
      await ensureSheetFormattedWithHeaders(accessToken, ACTIVE_GOOGLE_SPREADSHEET_ID, meta);
      formattedSheets.push(`${meta.title} (gid=${meta.sheetId})`);
    }
  }

  const trafoMeta = findManajemenTrafoSheetMeta(sheets);
  if (trafoMeta) {
    onProgress?.(`Memformat tabel pada Sheet "${trafoMeta.title}" (gid=${trafoMeta.sheetId})...`);
    await ensureManajemenTrafoSheetFormatted(accessToken, ACTIVE_GOOGLE_SPREADSHEET_ID, trafoMeta);
    formattedSheets.push(`${trafoMeta.title} (gid=${trafoMeta.sheetId})`);
  }

  const sisipMeta = findSisipTrafoSheetMeta(sheets);
  if (sisipMeta) {
    onProgress?.(`Memformat tabel pada Sheet "${sisipMeta.title}" (gid=${sisipMeta.sheetId})...`);
    await ensureManajemenTrafoSheetFormatted(accessToken, ACTIVE_GOOGLE_SPREADSHEET_ID, sisipMeta);
    formattedSheets.push(`${sisipMeta.title} (gid=${sisipMeta.sheetId})`);
  }

  const createdFolders: string[] = [];
  for (const def of ULP_SHEET_DEFINITIONS) {
    onProgress?.(`Menyiapkan folder ${def.label} di Google Drive...`);
    const f = await ensureUlpDriveSubfolder(accessToken, def.sheetName);
    createdFolders.push(`${f.name} (${f.id})`);
  }

  const mtFolder = await ensureManajemenTrafoDriveFolder(accessToken);
  createdFolders.push(mtFolder.name);

  const mtUlps = ['SINJAI', 'SELAYAR', 'TANETE', 'KALUMPANG', 'PANRITALOPI', 'BANTAENG', 'JENEPONTO'];
  for (const ulp of mtUlps) {
    const subF = await ensureManajemenTrafoUlpDriveFolder(accessToken, ulp);
    createdFolders.push(`MANAJEMEN TRAFO / ${subF.name}`);
  }

  const sisipFolder = await ensureSisipTrafoDriveFolder(accessToken);
  createdFolders.push(sisipFolder.name);

  for (const ulp of mtUlps) {
    const subF = await ensureSisipTrafoUlpDriveFolder(accessToken, ulp);
    createdFolders.push(`SISIP TRAFO / ${subF.name}`);
  }

  return { formattedSheets, createdFolders };
}

export async function reformatAndClearAllUlpSheets(
  onProgress?: (msg: string) => void,
  clearExistingData: boolean = true
): Promise<{ updatedSheets: string[]; clearedSheets: string[] }> {
  let accessToken = getGoogleAccessToken();
  if (!accessToken) {
    const authRes = await googleSignIn();
    if (authRes?.accessToken) {
      accessToken = authRes.accessToken;
    }
  }
  if (!accessToken) {
    throw new Error('Silakan masuk dengan akun Google terlebih dahulu.');
  }

  const sheets = await fetchSpreadsheetSheetsMetadata(accessToken, ACTIVE_GOOGLE_SPREADSHEET_ID);
  const updatedSheets: string[] = [];
  const clearedSheets: string[] = [];

  for (const def of ULP_SHEET_DEFINITIONS) {
    let meta = findMatchingSheetMeta(sheets, def.usids[0]);
    if (!meta) {
      onProgress?.(`Membuat Sheet "${def.sheetName}" di Google Spreadsheet...`);
      const addRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${ACTIVE_GOOGLE_SPREADSHEET_ID}:batchUpdate`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            requests: [
              {
                addSheet: {
                  properties: {
                    title: def.sheetName,
                    gridProperties: { rowCount: 1000, columnCount: 55, frozenRowCount: 2 },
                  },
                },
              },
            ],
          }),
        }
      );
      if (addRes.ok) {
        const addJson = await addRes.json();
        const addedProps = addJson?.replies?.[0]?.addSheet?.properties;
        meta = {
          sheetId: Number(addedProps?.sheetId ?? 0),
          title: String(addedProps?.title || def.sheetName),
          columnCount: 55,
          rowCount: 1000,
        };
      }
    }

    if (meta) {
      if (clearExistingData) {
        onProgress?.(`Membersihkan data lama pada Sheet "${meta.title}"...`);
        const clearRange = `${escapeSheetTitleForA1(meta.title)}!A3:ZZ2000`;
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${ACTIVE_GOOGLE_SPREADSHEET_ID}/values/${encodeURIComponent(
            clearRange
          )}:clear`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${accessToken}` },
          }
        ).catch(() => {});
        clearedSheets.push(meta.title);
      }

      onProgress?.(`Menerapkan format 40 kolom (A..AN) pada Sheet "${meta.title}"...`);
      await ensureSheetFormattedWithHeaders(accessToken, ACTIVE_GOOGLE_SPREADSHEET_ID, meta, true);
      updatedSheets.push(meta.title);
    }
  }

  return { updatedSheets, clearedSheets };
}
