import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  onSnapshot,
  Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { PendingKvaApproval, PengukuranRecord, Substation, UserSession } from '../types/gardu';
import {
  getGoogleAccessToken,
  syncPengukuranToActiveGoogleWorkspace,
  syncPerubahanDataToGoogleWorkspace,
  withTimeout,
} from './garduWorkspaceService';
import { savePengukuranRecord, updateSubstationKvaInStorage } from './garduStorageService';

let dbInstance: Firestore | null = null;

export function getFirestoreDb(): Firestore | null {
  if (dbInstance) return dbInstance;
  try {
    const dbId = (firebaseConfig as Record<string, any>).firestoreDatabaseId;
    // Only connect to Firestore if an explicit database has been provisioned in firebase-applet-config.json
    if (!dbId) return null;
    const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    dbInstance = getFirestore(app, dbId);
    return dbInstance;
  } catch (err) {
    console.warn('Failed to initialize Firestore:', err);
    return null;
  }
}

const LOCAL_STORAGE_PENDING_KVA_KEY = 'pending_kva_approvals_cache';
const localSubscribers = new Set<() => void>();

function notifyAllLocalSubscribers() {
  localSubscribers.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore
    }
  });
}

export function getLocalPendingApprovals(): PendingKvaApproval[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_PENDING_KVA_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalPendingApprovals(approvals: PendingKvaApproval[]) {
  try {
    localStorage.setItem(LOCAL_STORAGE_PENDING_KVA_KEY, JSON.stringify(approvals));
  } catch {
    try {
      const compact = approvals.map((a) => ({
        ...a,
        record: sanitizeRecordForFirestore(a.record),
      }));
      localStorage.setItem(LOCAL_STORAGE_PENDING_KVA_KEY, JSON.stringify(compact));
    } catch {
      // ignore
    }
  }
}

function matchesTargetUsid(itemUsid: string, targetUsid: string): boolean {
  const aUsid = (itemUsid || '').toUpperCase().trim();
  const normTarget = (targetUsid || '').toUpperCase().trim();
  if (!normTarget || normTarget === 'ALL') return true;
  if (normTarget === 'PANRITALOPI' || normTarget === 'BULUKUMBA') {
    return (
      aUsid === 'PANRITALOPI' ||
      aUsid === 'BULUKUMBA' ||
      aUsid.includes('PANRITA') ||
      aUsid.includes('BULUKUMBA')
    );
  }
  return aUsid === normTarget;
}

export function getFilteredLocalPendingApprovals(usid: string): PendingKvaApproval[] {
  return getLocalPendingApprovals().filter((a) => matchesTargetUsid(a.usid, usid));
}

function sanitizeRecordForFirestore(rec: PengukuranRecord): PengukuranRecord {
  const cleanUrl = (u?: string) => {
    if (!u) return undefined;
    if (u.startsWith('data:') && u.length > 250000) {
      return undefined;
    }
    return u;
  };
  return JSON.parse(
    JSON.stringify({
      ...rec,
      fotoPengukuranUrl: cleanUrl(rec.fotoPengukuranUrl),
      fotoPanelUrl: cleanUrl(rec.fotoPanelUrl),
      fotoKeseluruhanUrl: cleanUrl(rec.fotoKeseluruhanUrl),
    })
  );
}

async function syncKvaApprovalToServer(approval: PendingKvaApproval): Promise<void> {
  try {
    await fetch('/api/kva-approvals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approval }),
    });
  } catch {
    // ignore network error
  }
}

async function fetchServerKvaApprovals(): Promise<PendingKvaApproval[]> {
  try {
    const resp = await fetch('/api/kva-approvals');
    if (!resp.ok) return [];
    const data = await resp.json();
    return Array.isArray(data?.approvals) ? data.approvals : [];
  } catch {
    return [];
  }
}

function mergeApprovals(
  baseList: PendingKvaApproval[],
  incomingList: PendingKvaApproval[]
): PendingKvaApproval[] {
  const map = new Map<string, PendingKvaApproval>();
  for (const item of baseList) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of incomingList) {
    if (item?.id) map.set(item.id, item);
  }
  return Array.from(map.values()).sort((a, b) =>
    String(b.submittedAt || '').localeCompare(String(a.submittedAt || ''))
  );
}

export async function submitPendingKvaApproval(
  data: Omit<PendingKvaApproval, 'id' | 'status' | 'submittedAt'>
): Promise<PendingKvaApproval> {
  const id = `KVA-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const approval: PendingKvaApproval = {
    ...data,
    id,
    status: 'PENDING',
    submittedAt: new Date().toISOString(),
  };

  const currentLocal = getLocalPendingApprovals();
  const nextLocal = mergeApprovals(currentLocal, [approval]);
  saveLocalPendingApprovals(nextLocal);
  notifyAllLocalSubscribers();

  await syncKvaApprovalToServer({
    ...approval,
    record: sanitizeRecordForFirestore(approval.record),
  });

  const db = getFirestoreDb();
  if (db) {
    try {
      await setDoc(doc(db, 'pending_kva_approvals', id), {
        ...approval,
        record: sanitizeRecordForFirestore(approval.record),
      });
    } catch (err) {
      console.warn('Firestore setDoc warning:', err);
    }
  }

  return approval;
}

export function subscribePendingKvaApprovals(
  usid: string,
  callback: (approvals: PendingKvaApproval[]) => void
): () => void {
  let isActive = true;

  const emitFiltered = () => {
    if (!isActive) return;
    callback(getFilteredLocalPendingApprovals(usid));
  };

  emitFiltered();
  localSubscribers.add(emitFiltered);

  const pollServer = async () => {
    const serverItems = await fetchServerKvaApprovals();
    if (!isActive || serverItems.length === 0) return;
    const merged = mergeApprovals(getLocalPendingApprovals(), serverItems);
    saveLocalPendingApprovals(merged);
    emitFiltered();
  };

  pollServer().catch(() => {});
  const intervalId = setInterval(() => {
    pollServer().catch(() => {});
  }, 15000);

  let unsubFirestore: (() => void) | null = null;
  const db = getFirestoreDb();
  if (db) {
    try {
      unsubFirestore = onSnapshot(
        collection(db, 'pending_kva_approvals'),
        (snap) => {
          const fsItems: PendingKvaApproval[] = [];
          snap.forEach((docSnap) => {
            const d = docSnap.data() as PendingKvaApproval;
            if (d?.id) fsItems.push(d);
          });
          if (fsItems.length > 0) {
            const merged = mergeApprovals(getLocalPendingApprovals(), fsItems);
            saveLocalPendingApprovals(merged);
            emitFiltered();
          }
        },
        (err) => {
          console.warn('Firestore snapshot warning:', err);
        }
      );
    } catch {
      // ignore
    }
  }

  return () => {
    isActive = false;
    clearInterval(intervalId);
    localSubscribers.delete(emitFiltered);
    if (unsubFirestore) unsubFirestore();
  };
}

export async function approvePendingKvaApproval(
  approval: PendingKvaApproval,
  supervisor: UserSession
): Promise<{ updatedSubstations: Substation[]; updatedApproval: PendingKvaApproval }> {
  const nowIso = new Date().toISOString();
  const approvedRecord: PengukuranRecord = {
    ...approval.record,
    kapasitasKva: approval.proposedKva,
    fasa: approval.proposedFasa || approval.record.fasa,
    syncedToSpreadsheet: true,
    syncPending: false,
  };

  const updatedApproval: PendingKvaApproval = {
    ...approval,
    status: 'APPROVED',
    approvedAt: nowIso,
    reviewedAt: nowIso,
    approvedBy: supervisor.nama || supervisor.username || 'Supervisor',
    record: approvedRecord,
  };

  const updatedSubstations = updateSubstationKvaInStorage(
    approval.garduId,
    approval.proposedKva
  );
  savePengukuranRecord(approvedRecord);

  const nextLocal = mergeApprovals(getLocalPendingApprovals(), [updatedApproval]);
  saveLocalPendingApprovals(nextLocal);
  notifyAllLocalSubscribers();

  await syncKvaApprovalToServer({
    ...updatedApproval,
    record: sanitizeRecordForFirestore(approvedRecord),
  });

  try {
    await fetch('/api/spreadsheet/pengukuran', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ record: approvedRecord }),
    });
  } catch {
    // ignore
  }

  if (getGoogleAccessToken()) {
    try {
      await withTimeout(syncPengukuranToActiveGoogleWorkspace(approvedRecord), 20000);
      await withTimeout(syncPerubahanDataToGoogleWorkspace(approvedRecord), 20000);
    } catch (wsErr) {
      console.warn('Workspace sync after kVA approval warning:', wsErr);
    }
  }

  const db = getFirestoreDb();
  if (db) {
    try {
      await setDoc(doc(db, 'pending_kva_approvals', updatedApproval.id), {
        ...updatedApproval,
        record: sanitizeRecordForFirestore(approvedRecord),
      });
    } catch {
      // ignore
    }
  }

  return { updatedSubstations, updatedApproval };
}

export async function rejectPendingKvaApproval(
  approval: PendingKvaApproval,
  supervisor: UserSession,
  rejectionReason = 'Ditolak oleh Supervisor'
): Promise<PendingKvaApproval> {
  const nowIso = new Date().toISOString();
  const updatedApproval: PendingKvaApproval = {
    ...approval,
    status: 'REJECTED',
    rejectedAt: nowIso,
    reviewedAt: nowIso,
    rejectedBy: supervisor.nama || supervisor.username || 'Supervisor',
    rejectionReason,
  };

  const nextLocal = mergeApprovals(getLocalPendingApprovals(), [updatedApproval]);
  saveLocalPendingApprovals(nextLocal);
  notifyAllLocalSubscribers();

  await syncKvaApprovalToServer({
    ...updatedApproval,
    record: sanitizeRecordForFirestore(updatedApproval.record),
  });

  const db = getFirestoreDb();
  if (db) {
    try {
      await setDoc(doc(db, 'pending_kva_approvals', updatedApproval.id), {
        ...updatedApproval,
        record: sanitizeRecordForFirestore(updatedApproval.record),
      });
    } catch {
      // ignore
    }
  }

  return updatedApproval;
}
