// Balões: cache em memória -> Supabase -> detecção local (worker)
import { sb } from './supabase.js';
import { orderBoxes } from './readingOrder.js';

let worker = null;
let seq = 0;
const waiting = new Map();
function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('../workers/bubbles.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      waiting.delete(e.data.id);
      e.data.error ? w.reject(new Error(e.data.error)) : w.resolve(e.data);
    };
  }
  return worker;
}

export async function detectOnBlob(blob, rtl) {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, 1100 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const img = ctx.getImageData(0, 0, w, h);
  const id = ++seq;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    getWorker().postMessage({ id, width: w, height: h, data: img.data.buffer, rtl }, [img.data.buffer]);
  });
}

const mem = new Map(); // `${comicId}:${page}` -> {boxes, panels, edited}

function unpack(row) {
  const v = row?.boxes;
  if (!v) return null;
  if (Array.isArray(v)) return { boxes: v, panels: [], edited: row.edited };
  return { boxes: v.boxes || [], panels: v.panels || [], edited: row.edited, rtl: v.rtl };
}

export async function getBubbles(comicId, page, getBlob, rtl) {
  const key = `${comicId}:${page}`;
  if (mem.has(key)) {
    const m = mem.get(key);
    if (!m.edited && m.rtl !== undefined && m.rtl !== rtl) { m.boxes = orderBoxes(m.boxes, m.panels, rtl); m.rtl = rtl; }
    return m;
  }
  try {
    if (!navigator.onLine) throw new Error('offline');
    const { data, error } = await sb().from('comic_bubbles').select('boxes, edited').eq('comic_id', comicId).eq('page', page).abortSignal(AbortSignal.timeout(3000)).maybeSingle();
    if (error) throw error;
    const u = unpack(data);
    if (u) {
      if (!u.edited && u.rtl !== rtl) u.boxes = orderBoxes(u.boxes, u.panels, rtl);
      u.rtl = rtl;
      mem.set(key, u);
      return u;
    }
  } catch { /* offline: detecta localmente */ }
  const blob = await getBlob();
  const res = await detectOnBlob(blob, rtl);
  const out = { boxes: res.boxes, panels: res.panels, edited: false, rtl };
  mem.set(key, out);
  save(comicId, page, out).catch(() => {});
  return out;
}

export async function redetect(comicId, page, getBlob, rtl) {
  mem.delete(`${comicId}:${page}`);
  const res = await detectOnBlob(await getBlob(), rtl);
  const out = { boxes: res.boxes, panels: res.panels, edited: false, rtl };
  mem.set(`${comicId}:${page}`, out);
  await save(comicId, page, out);
  return out;
}

export async function saveEdited(comicId, page, data, rtl) {
  const boxes = orderBoxes(data.boxes, data.panels || [], rtl);
  const out = { ...data, boxes, edited: true, rtl };
  mem.set(`${comicId}:${page}`, out);
  await save(comicId, page, out);
  return out;
}

async function save(comicId, page, d) {
  await sb().from('comic_bubbles').upsert({
    comic_id: comicId, page, boxes: { v: 1, boxes: d.boxes, panels: d.panels, rtl: d.rtl }, edited: !!d.edited, updated_at: new Date().toISOString(),
  });
}
