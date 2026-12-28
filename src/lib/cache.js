// Guarda as HQs baixadas no próprio iPhone (IndexedDB) para abrir rápido e ler offline.
import { NS } from './appId.js';
import { createStore, get, set, del, keys, clear } from 'idb-keyval';

const files = createStore(NS + '-files', 'files');
const misc = createStore(NS + '-misc', 'misc');

export const getCachedFile = (id) => get(id, files);
const savedHooks = new Set(), clearHooks = new Set();
export const onFileSaved = (f) => { savedHooks.add(f); };
export const onClear = (f) => { clearHooks.add(f); };
// falha (aparelho cheio, por exemplo) chega a quem chamou: não dizer que baixou sem ter guardado
export const setCachedFile = (id, blob) => set(id, blob, files).then(() => savedHooks.forEach((f) => f(id)));
export const removeCachedFile = (id) => del(id, files);
export const cachedIds = () => keys(files);
export const clearFileCache = () => clear(files);

// Capas: o service worker guarda as que aparecem na tela (vite.config.js usa o mesmo nome)
const COVERS = NS + '-capas';
const COVER_MATCH = { ignoreSearch: true }; // o link assinado muda, a capa não
export async function keepCover(url) {
  if (!url || !globalThis.caches) return;
  const c = await caches.open(COVERS);
  if (await c.match(url, COVER_MATCH)) return;
  const res = await fetch(url);
  if (res.ok) await c.put(url, res);
}

export const clearAllCaches = () => {
  clearHooks.forEach((f) => f());
  return Promise.all([clear(files), clear(misc), globalThis.caches?.delete(COVERS)]);
};

export const getMisc = (k) => get(k, misc);
export const setMisc = (k, v) => set(k, v, misc).catch(() => {});
export const removeMisc = (k) => del(k, misc);

export async function storageEstimate() {
  if (!navigator.storage?.estimate) return null;
  return navigator.storage.estimate();
}
