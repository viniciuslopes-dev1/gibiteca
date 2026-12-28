// Balões: cache em memória -> Supabase -> detecção local (worker)
import { sb } from './supabase.js';
import { getMisc, setMisc, onClear } from './cache.js';
import { isOnline, withTimeout } from './online.js';
import { orderBoxes } from './readingOrder.js';
import modelUrl from '../assets/text-det.onnx?url';
import sharpUrl from '../assets/balloon-sharp.bin?url';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';

// Versão do detector. Detecções salvas com versão menor (e não editadas à mão)
// são refeitas na hora de abrir a página.
export const DETECT_VERSION = 5; // 3: contorno exato (s) e falas encadeadas (g); 5: rabicho, divisa entre balões encostados, borda inteira
const urls = () => ({ model: new URL(modelUrl, location.href).href, wasm: new URL(wasmUrl, location.href).href });

// O detector (15 MB, uma vez só) entra no cache do service worker junto com a primeira HQ
// baixada, para o modo balão funcionar sem internet mesmo sem nunca ter sido usado
export function warmBalloons() {
  if (!navigator.serviceWorker?.controller || !isOnline()) return;
  for (const u of [...Object.values(urls()), ...(navigator.gpu ? [new URL(sharpUrl, location.href).href] : [])]) fetch(u).catch(() => {});
}

let worker = null;
let seq = 0;
// o detector ocupa ~220 MB e o WebAssembly nunca devolve: parado há um tempo, fecha
const IDLE = 30_000;
let idleT = null;
function closeWhenIdle() {
  clearTimeout(idleT);
  idleT = setTimeout(() => { if (!waiting.size) { worker?.terminate(); worker = null; } }, IDLE);
}
const waiting = new Map();
function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('../workers/bubbles.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      waiting.delete(e.data.id);
      closeWhenIdle();
      e.data.error ? w.reject(new Error(e.data.error)) : w.resolve(e.data);
    };
  }
  return worker;
}

export async function detectOnBlob(blob, rtl) {
  const bmp = await createImageBitmap(blob);
  // página simples: 1400 no lado maior; página dupla (deitada): até 1800,
  // senão as letras ficam pequenas demais para o detector
  const wide = bmp.width > bmp.height * 1.2;
  const scale = Math.min(1, (wide ? 1800 : 1400) / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const img = ctx.getImageData(0, 0, w, h);
  const id = ++seq;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    getWorker().postMessage({ id, width: w, height: h, data: img.data.buffer, rtl, urls: urls() }, [img.data.buffer]);
  });
}

const mem = new Map(); // `${comicId}:${page}` -> {boxes, panels, edited}
onClear(() => mem.clear());

// Balões guardados no aparelho com a HQ baixada: {página: {boxes, edited, pending}}.
// "pending": correção feita à mão que ainda não chegou ao servidor.
const localKey = (comicId) => 'baloes:' + comicId;
const localRow = async (comicId, page) => (await getMisc(localKey(comicId)).catch(() => null))?.[page];
async function saveLocal(comicId, page, row) {
  const pages = (await getMisc(localKey(comicId)).catch(() => null)) || {};
  await setMisc(localKey(comicId), { ...pages, [page]: row });
}
const PENDING = 'baloes-pendentes'; // ["id:página"]
const pendingList = async () => (await getMisc(PENDING).catch(() => null)) || [];
export async function flushBubbles() {
  for (const key of await pendingList()) {
    const [comicId, page] = key.split(':');
    const row = await localRow(comicId, page);
    if (row?.pending) {
      if (!(await push(comicId, Number(page), row.boxes, true))) return;
      await saveLocal(comicId, page, { ...row, pending: false });
    }
    await setMisc(PENDING, (await pendingList()).filter((k) => k !== key));
  }
}

function unpack(row) {
  const v = row?.boxes;
  if (!v) return null;
  if (Array.isArray(v)) return { boxes: v, panels: [], edited: row.edited, v: 1 };
  return { boxes: v.boxes || [], panels: v.panels || [], edited: row.edited, rtl: v.rtl, v: v.v || 1, engine: v.engine };
}
// detecção antiga e não editada: vale refazer com o detector novo
// v4 (IA de balões, desfeita): refaz também, com o detector de volta
const stale = (u) => !u.edited && (u.v || 1) < DETECT_VERSION;

export async function getBubbles(comicId, page, getBlob, rtl) {
  const key = `${comicId}:${page}`;
  // resultado da reserva (sem IA) não fica preso no cache: tenta a IA de novo
  if (mem.has(key) && mem.get(key).engine === 1 && !mem.get(key).edited) mem.delete(key);
  if (mem.has(key)) {
    const m = mem.get(key);
    if (!m.edited && m.rtl !== undefined && m.rtl !== rtl) { m.boxes = orderBoxes(m.boxes, m.panels, rtl); m.rtl = rtl; }
    return m;
  }
  const use = (u) => {
    if (!u.edited && u.rtl !== rtl) u.boxes = orderBoxes(u.boxes, u.panels, rtl);
    u.rtl = rtl;
    mem.set(key, u);
    return u;
  };
  const kept = await localRow(comicId, page);
  if (kept?.pending) return use(unpack(kept));
  try {
    if (!isOnline()) throw new Error('offline');
    const { data, error } = await withTimeout(sb().from('comic_bubbles').select('boxes, edited').eq('comic_id', comicId).eq('page', page).maybeSingle(), 3000);
    if (error) throw error;
    const u = unpack(data);
    if (u && !stale(u)) return use(u);
  } catch { /* offline: usa os guardados com a HQ ou detecta no aparelho */
    const u = unpack(kept);
    if (u && !stale(u)) return use(u);
  }
  const blob = await getBlob();
  const res = await detectOnBlob(blob, rtl);
  const out = { boxes: res.boxes, panels: res.panels, edited: false, rtl, engine: res.engine };
  mem.set(key, out);
  // só guarda no banco o resultado da IA: o da reserva é refeito quando ela voltar
  if (res.engine >= DETECT_VERSION) save(comicId, page, out).catch(() => {});
  return out;
}

export async function redetect(comicId, page, getBlob, rtl) {
  mem.delete(`${comicId}:${page}`);
  const res = await detectOnBlob(await getBlob(), rtl);
  const out = { boxes: res.boxes, panels: res.panels, edited: false, rtl, engine: res.engine };
  mem.set(`${comicId}:${page}`, out);
  if (res.engine >= DETECT_VERSION) await save(comicId, page, out);
  return out;
}

export async function saveEdited(comicId, page, data, rtl) {
  const boxes = orderBoxes(data.boxes, data.panels || [], rtl);
  const out = { ...data, boxes, edited: true, rtl };
  mem.set(`${comicId}:${page}`, out);
  if (!(await save(comicId, page, out))) {
    // sem conexão: fica no aparelho e vai quando a internet voltar
    await saveLocal(comicId, page, { boxes: packed(out), edited: true, pending: true });
    await setMisc(PENDING, [...new Set([...(await pendingList()), `${comicId}:${page}`])]);
  }
  return out;
}

const packed = (d) => ({ v: DETECT_VERSION, engine: d.engine, boxes: d.boxes, panels: d.panels, rtl: d.rtl });
const save = (comicId, page, d) => push(comicId, page, packed(d), !!d.edited);

// false: não chegou ao servidor, vale tentar depois. Uma recusa do banco não se repete.
async function push(comicId, page, boxes, edited) {
  if (!isOnline()) return false;
  try {
    const { error } = await withTimeout(sb().from('comic_bubbles').upsert({
      comic_id: comicId, page, boxes, edited, updated_at: new Date().toISOString(),
    }), 8000);
    return !error || /^(22|23|42)/.test(error.code || '');
  } catch { return false; }
}
