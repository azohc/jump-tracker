/** Recordings and the trained model, kept in this browser only. */
import type { NetData } from './net';
import type { Report } from './train';
import type { MovementId, Session } from './types';

export type SavedModel = { net: NetData; report: Report; trainedAt: string; sessions: number; focus?: MovementId };

const open = new Promise<IDBDatabase>((resolve, reject) => {
  const r = indexedDB.open('play-alta-dance', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('sessions', { keyPath: 'id' });
    r.result.createObjectStore('models');
  };
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});

async function run<T>(store: string, mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await open).transaction(store, mode);
  const request = act(tx.objectStore(store));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const allSessions = () => run<Session[]>('sessions', 'readonly', (s) => s.getAll());
export const saveSession = (x: Session) => run('sessions', 'readwrite', (s) => s.put(x));
export const deleteSession = (id: string) => run('sessions', 'readwrite', (s) => s.delete(id));
export const loadModel = () => run<SavedModel | undefined>('models', 'readonly', (s) => s.get('current'));
export const saveModel = (m: SavedModel) => run('models', 'readwrite', (s) => s.put(m, 'current'));
