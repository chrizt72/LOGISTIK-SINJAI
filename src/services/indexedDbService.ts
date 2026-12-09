import { PengukuranRecord, Substation, TrafoManagementRecord } from '../types/gardu';

const DB_NAME = 'pln_master_gardu_idb_v1';
const DB_VERSION = 1;
const STORE_SUBSTATIONS = 'substations';
const STORE_PENGUKURAN = 'pengukuran';
const STORE_TRAFO = 'trafo_records';

function openGarduDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SUBSTATIONS)) {
          db.createObjectStore(STORE_SUBSTATIONS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_PENGUKURAN)) {
          db.createObjectStore(STORE_PENGUKURAN, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_TRAFO)) {
          db.createObjectStore(STORE_TRAFO, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbGetAllSubstations(): Promise<Substation[]> {
  const db = await openGarduDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SUBSTATIONS, 'readonly');
      const store = tx.objectStore(STORE_SUBSTATIONS);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbSaveSubstations(items: Substation[]): Promise<void> {
  const db = await openGarduDb();
  if (!db || !Array.isArray(items)) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SUBSTATIONS, 'readwrite');
      const store = tx.objectStore(STORE_SUBSTATIONS);
      store.clear();
      for (const item of items) {
        if (item?.id) store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbGetAllPengukuranRecords(): Promise<PengukuranRecord[]> {
  const db = await openGarduDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PENGUKURAN, 'readonly');
      const store = tx.objectStore(STORE_PENGUKURAN);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbSavePengukuranRecord(record: PengukuranRecord): Promise<void> {
  const db = await openGarduDb();
  if (!db || !record?.id) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PENGUKURAN, 'readwrite');
      tx.objectStore(STORE_PENGUKURAN).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbGetAllTrafoRecords(): Promise<TrafoManagementRecord[]> {
  const db = await openGarduDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_TRAFO, 'readonly');
      const store = tx.objectStore(STORE_TRAFO);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbSaveTrafoRecord(record: TrafoManagementRecord): Promise<void> {
  const db = await openGarduDb();
  if (!db || !record?.id) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_TRAFO, 'readwrite');
      tx.objectStore(STORE_TRAFO).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
