// Guarda as HQs baixadas no próprio iPhone (IndexedDB) para abrir rápido e ler offline.
import { NS } from './appId.js';
import { createStore, get, set, del, keys, clear } from 'idb-keyval';

const files = createStore(NS + '-files', 'files');
const misc = createStore(NS + '-misc', 'misc');

export const getCachedFile = (id) => get(id, files);
export const setCachedFile = (id, blob) => set(id, blob, files).catch(() => {});
export const removeCachedFile = (id) => del(id, files);
export const cachedIds = () => keys(files);
export const clearFileCache = () => clear(files);

export const clearAllCaches = () => Promise.all([clear(files), clear(misc)]);

export const getMisc = (k) => get(k, misc);
export const setMisc = (k, v) => set(k, v, misc).catch(() => {});

export async function storageEstimate() {
  if (!navigator.storage?.estimate) return null;
  return navigator.storage.estimate();
}
