import type { AppData } from '../model';

const DB = 'wealth';
const STORE = 'kv';
/** 'data': modo local. 'remote-cache': copia offline de lo cargado desde Supabase. */
export type StoreKey = 'data' | 'remote-cache';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(req.result); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

export async function loadKey<T>(key: StoreKey): Promise<T | null> {
  try {
    return ((await tx('readonly', (s) => s.get(key))) as T | undefined) ?? null;
  } catch {
    try {
      const raw = localStorage.getItem(`${DB}:${key}`);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }
}

export async function saveKey<T>(key: StoreKey, value: T | null): Promise<void> {
  try {
    if (value == null) await tx('readwrite', (s) => s.delete(key));
    else await tx('readwrite', (s) => s.put(value, key));
  } catch {
    try {
      if (value == null) localStorage.removeItem(`${DB}:${key}`);
      else localStorage.setItem(`${DB}:${key}`, JSON.stringify(value));
    } catch { /* sin almacenamiento disponible */ }
  }
}

export const loadData = () => loadKey<AppData>('data');
export const saveData = (data: AppData) => saveKey('data', data);

/** Pide a Safari que no borre los datos por inactividad (si el navegador lo permite). */
export async function requestPersistence(): Promise<boolean> {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}
