// ============================================================
// IndexedDB 持久层:订单(核心要求)+ 用户新增荒料。
// 种子荒料为代码内置 8 块;IDB 中只存用户新增/修改的荒料。
// ============================================================

import type { BlockRecord, OrderRecord } from './types';

const DB_NAME = 'stone-layout-studio-db';
const DB_VERSION = 1;
export const STORE_BLOCKS = 'blocks';
export const STORE_ORDERS = 'orders';

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BLOCKS)) {
        db.createObjectStore(STORE_BLOCKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ORDERS)) {
        const os = db.createObjectStore(STORE_ORDERS, { keyPath: 'id' });
        os.createIndex('createdAt', 'createdAt');
        os.createIndex('status', 'status');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        const req = fn(s);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

export function idbPut<T>(store: string, value: T): Promise<IDBValidKey> {
  return tx(store, 'readwrite', (s) => s.put(value as never));
}

export function idbGet<T>(store: string, key: string): Promise<T | undefined> {
  return tx<T | undefined>(store, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
}

export function idbGetAll<T>(store: string): Promise<T[]> {
  return tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
}

export function idbDelete(store: string, key: string): Promise<void> {
  return tx(store, 'readwrite', (s) => s.delete(key) as IDBRequest<undefined>).then(() => undefined);
}

// ---------------- 业务封装 ----------------

export async function loadCustomBlocks(): Promise<BlockRecord[]> {
  try {
    return await idbGetAll<BlockRecord>(STORE_BLOCKS);
  } catch (e) {
    console.warn('读取荒料库失败', e);
    return [];
  }
}

export async function saveBlock(block: BlockRecord): Promise<void> {
  await idbPut(STORE_BLOCKS, block);
}

export async function deleteBlockRecord(id: string): Promise<void> {
  await idbDelete(STORE_BLOCKS, id);
}

export async function loadOrders(): Promise<OrderRecord[]> {
  try {
    const list = await idbGetAll<OrderRecord>(STORE_ORDERS);
    return list.sort((a, b) => b.createdAt - a.createdAt);
  } catch (e) {
    console.warn('读取订单失败', e);
    return [];
  }
}

export async function saveOrder(order: OrderRecord): Promise<void> {
  await idbPut(STORE_ORDERS, order);
}

export async function deleteOrder(id: string): Promise<void> {
  await idbDelete(STORE_ORDERS, id);
}

export async function clearAllData(): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction([STORE_BLOCKS, STORE_ORDERS], 'readwrite');
    t.objectStore(STORE_BLOCKS).clear();
    t.objectStore(STORE_ORDERS).clear();
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
