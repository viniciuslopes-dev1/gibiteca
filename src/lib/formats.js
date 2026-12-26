// Abre arquivos de HQ (CBZ/ZIP, CBR/RAR, CB7/7z, CBT/TAR e PDF) e entrega as páginas como imagens.
import { unzipSync } from 'fflate';
import { naturalCompare } from './natural.js';
import { checkEntries, UnsafeFileError } from './limits.js';
import { pdfRenderWidth, pageContent } from './pdfScale.js';

const IMAGE_RE = /\.(jpe?g|png|gif|webp|avif|bmp|jxl)$/i;
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', jxl: 'image/jxl' };
const mimeOf = (name) => MIME[name.split('.').pop().toLowerCase()] || 'application/octet-stream';
const isPageName = (p) => IMAGE_RE.test(p) && !/(^|\/)(__MACOSX|\.)/.test(p);

export const SUPPORTED_EXT = ['cbz', 'cbr', 'cb7', 'cbt', 'pdf', 'zip', 'rar', '7z', 'tar'];
export const ACCEPT = SUPPORTED_EXT.map((e) => '.' + e).join(',');

// Descobre o formato real pelos primeiros bytes (muito .cbr é zip e vice-versa)
export async function sniffFormat(blob, fileName = '') {
  const head = new Uint8Array(await blob.slice(0, 512).arrayBuffer());
  const str = (a, b) => String.fromCharCode(...head.slice(a, b));
  if (head[0] === 0x50 && head[1] === 0x4b) return 'cbz';
  if (str(0, 4) === 'Rar!') return 'cbr';
  if (head[0] === 0x37 && head[1] === 0x7a && head[2] === 0xbc && head[3] === 0xaf) return 'cb7';
  if (str(0, 5) === '%PDF-' || str(0, 1024).includes('%PDF-')) return 'pdf';
  if (head.length >= 262 && str(257, 262) === 'ustar') return 'cbt';
  const ext = fileName.split('.').pop().toLowerCase();
  const map = { zip: 'cbz', rar: 'cbr', '7z': 'cb7', tar: 'cbt' };
  return map[ext] || (SUPPORTED_EXT.includes(ext) ? ext : null);
}

// ---------------- ZIP (fflate) ----------------
async function openZip(blob) {
  const data = new Uint8Array(await blob.arrayBuffer());
  const names = [];
  const pages = [];
  unzipSync(data, { filter: (f) => { if (isPageName(f.name)) { names.push(f.name); pages.push({ size: f.originalSize }); } return false; } });
  checkEntries(pages);
  names.sort(naturalCompare);
  return {
    pageCount: names.length,
    async getPageBlob(i) {
      const name = names[i];
      const out = unzipSync(data, { filter: (f) => f.name === name });
      return new Blob([out[name]], { type: mimeOf(name) });
    },
    close() {},
  };
}

// ---------------- RAR / 7z / TAR (libarchive.js em WebAssembly) ----------------
let archiveMod = null;
async function loadArchive() {
  if (!archiveMod) {
    archiveMod = await import('libarchive.js');
    const workerUrl = new URL('libarchive/worker-bundle.js', document.baseURI).href;
    archiveMod.Archive.init({ workerUrl });
  }
  return archiveMod.Archive;
}

async function openLibarchive(blob) {
  const Archive = await loadArchive();
  const file = blob instanceof File ? blob : new File([blob], 'comic');
  const archive = await Archive.open(file);
  // extractFiles() descompacta tudo na memória, não só as páginas: confere a lista crua,
  // que inclui os outros arquivos e os nomes repetidos (getFilesArray() esconde os dois).
  try { checkEntries(await archive.client.listFiles()); } catch (e) { archive.close?.(); throw e; }
  const list = (await archive.getFilesArray())
    .map((e) => ({ full: (e.path || '') + e.file.name, entry: e }))
    .filter((e) => isPageName(e.full))
    .sort((a, b) => naturalCompare(a.full, b.full));
  const index = new Map(list.map((e, i) => [e.full, i]));
  const waiters = list.map(() => {
    const w = { done: false };
    w.p = new Promise((a, b) => { w.res = (v) => { w.done = true; a(v); }; w.rej = b; });
    w.p.catch(() => {});
    return w;
  });
  const find = (ev) => {
    const name = ev.file?.name || '';
    const p = ev.path || '';
    // conforme a versão, "path" já traz o nome do arquivo ou só a pasta
    return index.get(p) ?? index.get(p + name) ?? index.get(p.endsWith(name) ? p : p + '/' + name);
  };

  // Extrai tudo em segundo plano (RAR "sólido" é muito mais rápido assim do que arquivo por arquivo)
  archive.extractFiles((ev) => {
    const i = find(ev);
    if (i !== undefined) waiters[i].res(ev.file);
  }).then((tree) => {
    // o aviso de cada arquivo pode chegar depois do fim; usa a árvore devolvida
    const walk = (node, prefix) => {
      for (const [k, v] of Object.entries(node || {})) {
        if (v instanceof Blob) {
          const i = index.get(prefix + k);
          if (i !== undefined && !waiters[i].done) waiters[i].res(v);
        } else if (v && typeof v === 'object') walk(v, prefix + k + '/');
      }
    };
    walk(tree, '');
    setTimeout(() => waiters.forEach((w) => !w.done && w.rej(new Error('Página não encontrada no arquivo'))), 3000);
  }).catch((err) => waiters.forEach((w) => !w.done && w.rej(err)));

  return {
    pageCount: list.length,
    async getPageBlob(i) {
      const f = await waiters[i].p;
      return new Blob([f], { type: mimeOf(list[i].full) });
    },
    close() { archive.close?.(); },
  };
}

// ---------------- PDF (pdf.js) ----------------
let pdfjs = null;
async function loadPdf() {
  if (!pdfjs) {
    pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href;
  }
  return pdfjs;
}

async function openPdf(blob) {
  const lib = await loadPdf();
  const task = lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  try { checkEntries(Array(Math.min(doc.numPages, 1e5)).fill({ size: 0 })); } catch (e) { task.destroy?.(); throw e; }
  const screenW = Math.min(2200, Math.round(Math.max(window.screen.width, window.screen.height) * Math.min(window.devicePixelRatio || 1, 2)));
  let chain = Promise.resolve(); // pdf.js renderiza melhor uma página por vez
  return {
    pageCount: doc.numPages,
    getPageBlob(i) {
      const job = chain.then(async () => {
        const page = await doc.getPage(i + 1);
        const v1 = page.getViewport({ scale: 1 });
        const content = await page.getOperatorList().then((ops) => pageContent(ops, lib.OPS)).catch(() => ({ image: null }));
        const width = pdfRenderWidth({ pageW: v1.width, pageH: v1.height, screenW, ...content });
        const viewport = page.getViewport({ scale: width / v1.width });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        page.cleanup();
        const out = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.95));
        canvas.width = canvas.height = 0;
        return out;
      });
      chain = job.catch(() => {});
      return job;
    },
    close() { (task.destroy ? task.destroy() : doc.destroy?.())?.catch?.(() => {}); },
  };
}

// ---------------- API única ----------------
export async function openBook(blob, format) {
  const fmt = format || (await sniffFormat(blob, blob.name));
  const real = await sniffFormat(blob, blob.name);
  const use = real || fmt;
  let book;
  if (use === 'pdf') book = await openPdf(blob);
  else if (use === 'cbz') {
    try { book = await openZip(blob); } catch (e) { if (e instanceof UnsafeFileError) throw e; book = await openLibarchive(blob); }
  } else book = await openLibarchive(blob);
  if (!book.pageCount) throw new Error('Nenhuma página de imagem encontrada neste arquivo.');

  // cache de object URLs das páginas
  const urls = new Map();
  const pending = new Map();
  return {
    format: use,
    pageCount: book.pageCount,
    getPageBlob: (i) => book.getPageBlob(i),
    getPageUrl(i) {
      if (i < 0 || i >= book.pageCount) return Promise.resolve(null);
      if (urls.has(i)) return Promise.resolve(urls.get(i));
      if (pending.has(i)) return pending.get(i);
      const p = book.getPageBlob(i).then((b) => {
        const u = URL.createObjectURL(b);
        urls.set(i, u);
        pending.delete(i);
        return u;
      });
      pending.set(i, p);
      return p;
    },
    // libera páginas distantes para economizar memória no iPhone
    trim(center, keep = 6) {
      for (const [i, u] of urls) {
        if (Math.abs(i - center) > keep) { URL.revokeObjectURL(u); urls.delete(i); }
      }
    },
    close() {
      for (const u of urls.values()) URL.revokeObjectURL(u);
      urls.clear();
      book.close();
    },
  };
}

// Gera a capa (JPEG pequeno) a partir da primeira página
export async function makeCover(book, maxW = 480) {
  const blob = await book.getPageBlob(0);
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, maxW / bmp.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  // tira vertical (webtoon): só o topo, para a capa caber no limite de 512 KB
  canvas.height = Math.min(maxW * 2, Math.round(bmp.height * scale));
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, Math.round(bmp.height * scale));
  bmp.close?.();
  return new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
}
