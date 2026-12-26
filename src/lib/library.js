// Acesso às HQs: registros no Supabase, arquivos no Cloudflare R2, capas no bucket comics
import { APP, IS_COPY, NS } from './appId.js';
import { sb, BUCKET } from './supabase.js';
import { openBook, makeCover, sniffFormat } from './formats.js';
import { parseFileName } from './meta.js';
import { setCachedFile, removeCachedFile, clearAllCaches } from './cache.js';

// ---------- Cloudflare R2, via Edge Function "r2" ----------
// Chama uma Edge Function e troca o erro genérico pela mensagem que o servidor escreveu
export async function callFunction(name, body) {
  const { data, error } = await sb().functions.invoke(name, { body });
  if (!error) return data;
  let info = null;
  try { info = await error.context.json(); } catch { /* sem resposta do servidor */ }
  if (!info) throw new Error('Não consegui falar com o servidor. Confira sua internet e tente de novo.');
  throw Object.assign(new Error(info.error || 'Algo deu errado. Tente de novo.'), { code: info.code, fromServer: true });
}
const r2 = (action, params) => callFunction('r2', { action, ...params });

function putWithProgress(url, blob, contentType, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`O envio falhou (${xhr.status}). Tente de novo.`)));
    xhr.onerror = () => reject(new Error('A conexão caiu durante o envio. Tente de novo.'));
    xhr.send(blob);
  });
}

// Progresso é por usuário (tabela comic_progress); a estante pode ser compartilhada.
const PROGRESS = ['current_page', 'finished', 'favorite', 'last_read_at'];
export async function myUserId() {
  const { data } = await sb().auth.getSession();
  return data.session?.user?.id || null;
}
// Quem pode mudar uma HQ: no catálogo, só administradores; na própria estante, o dono.
// É só para a tela: quem garante são as políticas do banco e a função r2.
let adminCheck = null; // { uid, value }
export async function isAdmin() {
  const uid = await myUserId();
  if (!uid) return false;
  if (adminCheck?.uid !== uid) {
    const { data, error } = await sb().rpc('is_admin');
    if (error) return false;
    adminCheck = { uid, value: data === true };
  }
  return adminCheck.value;
}
// Na cópia, só o dono envia; no app à venda, cada cliente envia para a própria estante
export const canUpload = async () => !IS_COPY || isAdmin();
export async function canEdit(comic) {
  return comic.in_catalog ? isAdmin() : comic.user_id === (await myUserId());
}

function merge(comic, prog) {
  const base = { ...comic, current_page: 0, finished: false, favorite: false, last_read_at: null };
  return prog ? { ...base, ...Object.fromEntries(PROGRESS.map((k) => [k, prog[k]])) } : base;
}

async function fetchAll(query) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query().range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

export async function listComics() {
  const uid = await myUserId();
  const [comics, progress] = await Promise.all([
    fetchAll(() => sb().from('comics').select('*').eq('app', APP).order('created_at', { ascending: false })),
    fetchAll(() => sb().from('comic_progress').select('*').eq('user_id', uid)).catch(() => []),
  ]);
  const byId = new Map(progress.map((p) => [p.comic_id, p]));
  return comics.map((c) => merge(c, byId.get(c.id)));
}

export async function getComic(id) {
  if (!navigator.onLine) throw new Error('Sem internet');
  const uid = await myUserId();
  const signal = AbortSignal.timeout(8000);
  const [{ data, error }, prog] = await Promise.all([
    sb().from('comics').select('*').eq('id', id).abortSignal(signal).single(),
    sb().from('comic_progress').select('*').eq('user_id', uid).eq('comic_id', id).abortSignal(signal).maybeSingle(),
  ]);
  if (error) throw error;
  return merge(data, prog.data);
}

// Atualiza a HQ: campos de progresso vão para comic_progress (do usuário atual),
// o resto (título, série, etc.) para comics (só o dono consegue).
export async function updateComic(id, patch, current) {
  const prog = {}, meta = {};
  for (const [k, v] of Object.entries(patch)) (PROGRESS.includes(k) ? prog : meta)[k] = v;
  let row = current || null;
  if (Object.keys(meta).length) {
    const { data, error } = await sb().from('comics').update(meta).eq('id', id).select().single();
    if (error) throw error;
    row = { ...(row || {}), ...data };
  }
  let p = null;
  if (Object.keys(prog).length) {
    const { data, error } = await sb().from('comic_progress')
      .upsert({ comic_id: id, user_id: await myUserId(), ...prog }, { onConflict: 'user_id,comic_id' })
      .select().single();
    if (error) throw error;
    p = data;
  }
  if (!row) row = await getComic(id);
  return p ? { ...row, ...Object.fromEntries(PROGRESS.map((k) => [k, p[k]])) } : row;
}

export async function deleteComic(comic) {
  await r2('delete', { keys: [comic.file_path] }); // o servidor apaga a linha, o arquivo e a capa
  await removeCachedFile(comic.id);
}

// ---------- capas: URLs assinadas guardadas por alguns dias ----------
const COVER_KEY = NS + '.covers';
let coverCache = (() => { try { return JSON.parse(localStorage.getItem(COVER_KEY) || '{}'); } catch { return {}; } })();
const COVER_TTL = 60 * 60 * 24 * 7; // 7 dias

export async function coverUrls(comics) {
  const now = Date.now();
  const missing = comics.filter((c) => c.cover_path && !(coverCache[c.cover_path]?.exp > now + 3600e3)).map((c) => c.cover_path);
  if (missing.length) {
    for (let i = 0; i < missing.length; i += 100) {
      const { data } = await sb().storage.from(BUCKET).createSignedUrls(missing.slice(i, i + 100), COVER_TTL);
      (data || []).forEach((d) => { if (d.signedUrl) coverCache[d.path] = { url: d.signedUrl, exp: now + COVER_TTL * 1000 }; });
    }
    localStorage.setItem(COVER_KEY, JSON.stringify(coverCache));
  }
  const out = {};
  comics.forEach((c) => { if (c.cover_path && coverCache[c.cover_path]) out[c.id] = coverCache[c.cover_path].url; });
  return out;
}

// Tira deste aparelho tudo o que é da conta: HQs offline, progresso guardado e capas
export async function clearLocalData() {
  coverCache = {};
  localStorage.removeItem(COVER_KEY);
  sessionStorage.removeItem('lib.filter');
  await clearAllCaches();
}

// ---------- download com progresso ----------
export async function downloadComic(comic, onProgress) {
  const { urls: [url] } = await r2('get', { keys: [comic.file_path] });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Falha ao baixar (${res.status})`);
  const total = comic.file_size || 0;
  const chunks = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (total) onProgress?.(Math.min(1, got / total));
  }
  const blob = new Blob(chunks);
  await setCachedFile(comic.id, blob);
  return blob;
}

// ---------- upload ----------
const SAFE_EXT = new Set(['cbz', 'cbr', 'cb7', 'cbt', 'pdf', 'zip', 'rar', '7z', 'tar']);

// Envia uma HQ: lê, gera capa, conta páginas, sobe arquivo e capa, cria o registro.
// O servidor reserva o espaço antes do envio e confere o tamanho depois.
// "extra" acrescenta campos à HQ (o administrador envia direto para o catálogo).
export async function uploadComic(file, onStep, extra = {}) {
  onStep?.({ step: 'Lendo arquivo…', progress: 0 });
  const format = await sniffFormat(file, file.name);
  if (!format) throw new Error('Formato não suportado');
  const book = await openBook(file, format);
  onStep?.({ step: 'Gerando capa…', progress: 0 });
  const cover = await makeCover(book);
  const pageCount = book.pageCount;
  book.close();

  const id = crypto.randomUUID();
  const ext = file.name.split('.').pop().toLowerCase();
  const { url, contentType, filePath } = await r2('put', { app: APP, comicId: id, ext: SAFE_EXT.has(ext) ? ext : format, size: file.size });
  const coverPath = filePath.replace(/[^/]+$/, 'cover.jpg');
  try {
    await putWithProgress(url, file, contentType, (p) => onStep?.({ step: 'Enviando…', progress: p }));
    onStep?.({ step: 'Salvando…', progress: 1 });
    await r2('confirm', { comicId: id });
    const up = await sb().storage.from(BUCKET).upload(coverPath, cover, { contentType: 'image/jpeg', upsert: true });
    if (up.error) throw up.error;

    const meta = parseFileName(file.name);
    const { data, error } = await sb().from('comics').insert({
      id, title: meta.title, series: meta.series, issue: meta.issue, year: meta.year,
      format, storage: 'r2', file_path: filePath, cover_path: coverPath, file_size: file.size, page_count: pageCount, ...extra,
    }).select().single();
    if (error) throw error;
    await setCachedFile(id, file);
    onStep?.({ step: 'Pronto', progress: 1 });
    return data;
  } catch (e) {
    // Se a HQ entrou na estante e só a resposta se perdeu, o servidor avisa e nada é apagado.
    // Sem resposta nem para isto, a faxina do servidor cuida da reserva depois.
    const undo = await r2('cancel', { comicId: id }).catch(() => null);
    if (undo?.kept) return getComic(id);
    throw e;
  }
}
