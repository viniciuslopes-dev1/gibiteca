// Balão ampliado mais nítido (IA no aparelho), preparado antes de a pessoa tocar.
// Quem lê vê o balão normal na hora; a versão nítida entra por cima quando existe.
import { useEffect, useState } from 'react';
import { bubbleArea, bubbleScale, fitPage } from './bubbleView.js';
import { createQueue, STOPPED } from './sharpQueue.js';
import modelUrl from '../assets/balloon-sharp.bin?url';

const MAX_INPUT = 450_000; // pixels: recortes maiores demorariam demais
const model = () => new URL(modelUrl, location.href).href;
export const sharpSupported = () => typeof navigator !== 'undefined' && !!navigator.gpu;

// Só uma página aberta em pixels por vez (são 13 a 26 MB cada), solta quando a fila para.
let open = null; // {src, bmp: Promise<ImageBitmap>}
function pageBitmap(src) {
  if (open?.src !== src) {
    closePage();
    open = { src, bmp: fetch(src).then((r) => r.blob()).then((b) => createImageBitmap(b)) };
  }
  return open.bmp;
}
function closePage() {
  open?.bmp.then((b) => b.close(), () => {});
  open = null;
}

let worker = null, seq = 0;
let slow = false; // aparelho lento: prepara menos balões, para não esquentar nem gastar bateria à toa
let dead = false; // sem placa de vídeo, ou ela falhou duas vezes: não tenta mais
const waiting = new Map();
function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('../workers/sharp.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); w?.(e.data); };
    worker.onerror = () => { waiting.forEach((w) => w({ error: 'worker' })); waiting.clear(); };
  }
  return worker;
}

export function sharpJob(src, boxes, zoom, fit) {
  const a = bubbleArea(boxes);
  return { key: `${src}|${a.x},${a.y},${a.w},${a.h}|${zoom}|${fit}`, src, area: a, zoom, fit };
}

function run(job) {
  const id = ++seq;
  let stopped = false;
  const promise = (async () => {
    if (dead) return null;
    const im = await pageBitmap(job.src);
    if (stopped) throw STOPPED;
    const nw = im.width, nh = im.height, a = job.area;
    const x = Math.floor(a.x * nw), y = Math.floor(a.y * nh);
    const w = Math.min(nw, Math.ceil((a.x + a.w) * nw)) - x, h = Math.min(nh, Math.ceil((a.y + a.h) * nh)) - y;
    // quantos pixels da tela para cada pixel do arquivo
    const page = fitPage(nw, nh, innerWidth, innerHeight, job.fit);
    const scale = bubbleScale(a.w * page.width, a.h * page.height, job.zoom, innerWidth, innerHeight);
    const need = (page.width / nw) * scale * Math.min(devicePixelRatio || 1, 3);
    if (need < 1.1 || w * h > MAX_INPUT || w < 8 || h < 8) return null; // o arquivo já basta
    const k = need > 2.6 && w * h < 150_000 ? 4 : 2;

    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(im, x, y, w, h, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data.buffer;
    const t0 = performance.now();
    const r = await new Promise((res) => {
      waiting.set(id, res);
      getWorker().postMessage({ id, width: w, height: h, k, data, model: model() }, [data]);
    });
    if (r.stopped) throw STOPPED;
    if (r.error) { console.warn('[balão nítido]', r.error); dead = !!r.dead; return null; }
    slow = performance.now() - t0 > 1500;
    c.width = r.width; c.height = r.height;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height), 0, 0);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.92));
    c.width = c.height = 0;
    if (!blob) return null;
    // o recorte em fração da página, já no pixel inteiro (para encaixar certo por cima)
    return { url: URL.createObjectURL(blob), x: x / nw, y: y / nh, w: w / nw, h: h / nh };
  })();
  return { promise, stop() { stopped = true; if (waiting.has(id)) worker?.postMessage({ stop: id }); } };
}

const queue = createQueue(run, { max: 24, onEvict: (r) => URL.revokeObjectURL(r.url), onIdle: closePage });
export function planSharp(jobs, urgent) {
  queue.plan(dead ? [] : slow ? jobs.slice(0, 4) : jobs, urgent);
}
export function closeSharp() {
  queue.clear();
  closePage();
  // devolve a memória do modelo ao sair do leitor
  worker?.terminate(); worker = null;
  waiting.forEach((w) => w({ stopped: true })); waiting.clear();
}

export function useSharp(key) {
  const [, tick] = useState(0);
  useEffect(() => queue.subscribe((k) => { if (k === key) tick((n) => n + 1); }), [key]);
  return key ? queue.get(key) : null;
}
