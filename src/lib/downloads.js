// Downloads para ler offline: liga a fila ao armazenamento e às telas
import { useSyncExternalStore } from 'react';
import { createDownloadQueue } from './downloadQueue.js';
import { downloadComic, localComic, removeDownload } from './library.js';
import { cachedIds, clearFileCache, getMisc, onClear, onFileSaved, setMisc, storageEstimate } from './cache.js';
import { warmBalloons } from './bubbles.js';
import { formatBytes } from './meta.js';
import { isOnline } from './online.js';
import { mustPay } from './pass.js';

// ---------- o que já está no aparelho ----------
let saved = new Set();
const savedSubs = new Set();
const setSaved = (s) => { saved = s; savedSubs.forEach((f) => f()); };
const subSaved = (f) => { savedSubs.add(f); return () => savedSubs.delete(f); };
export const useSaved = () => useSyncExternalStore(subSaved, () => saved);
export const refreshSaved = () => cachedIds().then((ids) => setSaved(new Set(ids))).catch(() => {});
onFileSaved((id) => { if (!saved.has(id)) setSaved(new Set([...saved, id])); });

// ---------- fila ----------
const QUEUE = 'fila-downloads';
const queue = createDownloadQueue({
  online: isOnline,
  save: (ids) => setMisc(QUEUE, ids),
  async download(id, onProgress, signal) {
    if ((await cachedIds()).includes(id)) return; // já veio por outro caminho (abriu para ler)
    const comic = await localComic(id);
    if (!comic) throw Object.assign(new Error('Esta HQ não está mais na estante.'), { fromServer: true });
    await downloadComic(comic, onProgress, { signal, mustSave: true });
  },
});
onClear(() => { queue.cancel(); setSaved(new Set()); });

export const useQueue = () => useSyncExternalStore(queue.subscribe, queue.get);
// estado de uma HQ na fila: null, 'fila' ou a porcentagem (texto e número não redesenham à toa)
export const useDownload = (id) => useSyncExternalStore(queue.subscribe, () => {
  const s = queue.get();
  return s.current === id ? Math.round(s.progress * 100) : s.queue.includes(id) ? 'fila' : null;
});

// Tela ligada enquanto baixa: com o iPhone bloqueado, o sistema pausa o app
let lock = null;
async function keepAwake() {
  const on = !!queue.get().current && document.visibilityState === 'visible';
  if (on && !lock && navigator.wakeLock) {
    lock = 'pedindo';
    lock = await navigator.wakeLock.request('screen').catch(() => null);
    lock?.addEventListener('release', () => { lock = null; });
    if (!queue.get().current) lock?.release();
  } else if (!on && lock?.release) { lock.release(); lock = null; }
}
queue.subscribe(keepAwake);

export async function downloadAll(comics) {
  if (mustPay(...comics.map((c) => c.id))) return;
  const missing = comics.filter((c) => !saved.has(c.id));
  if (!missing.length) return;
  const need = missing.reduce((n, c) => n + (c.file_size || 0), 0);
  const est = await storageEstimate().catch(() => null);
  const free = est?.quota ? est.quota - est.usage : null;
  if (free !== null && need > free && !confirm(`Faltam ${formatBytes(need)} e o aparelho libera cerca de ${formatBytes(free)} para o app. Baixar o que couber?`)) return;
  navigator.storage?.persist?.().catch(() => {}); // pede para o sistema não apagar as HQs sozinho
  warmBalloons();
  queue.add(missing.map((c) => c.id));
}
export const cancelDownloads = (ids) => queue.cancel(ids);
export const resumeDownloads = () => queue.resume();
export const dismissDownloads = () => queue.dismiss();

export async function removeAll(comics) {
  const ids = comics.map((c) => c.id);
  queue.cancel(ids);
  for (const id of ids) await removeDownload(id);
  await refreshSaved();
}
export async function removeEverything() {
  queue.cancel();
  await clearFileCache();
  await refreshSaved();
}

// Ao abrir o app e quando a internet volta: continua o que faltou
let restored = false;
export async function continueDownloads() {
  if (!restored) {
    restored = true;
    const ids = await getMisc(QUEUE).catch(() => null);
    if (ids?.length) return queue.add(ids);
  }
  if (queue.get().paused === 'offline' || queue.get().paused === 'error') queue.resume();
}
