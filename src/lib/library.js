// Acesso às HQs: registros no Supabase, arquivos no Cloudflare R2, capas no bucket comics
import { APP, IS_COPY, NS } from './appId.js';
import { sb, storedSession, BUCKET } from './supabase.js';
import { openBook, makeCover, sniffFormat } from './formats.js';
import { parseFileName } from './meta.js';
import { getMisc, setMisc, removeMisc, setCachedFile, removeCachedFile, keepCover, onClear, clearAllCaches } from './cache.js';
import { PROGRESS, createProgressLog } from './progressLog.js';
import { rememberMine } from './pass.js';
import { isOnline, offlineError, withTimeout } from './online.js';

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
// A sessão guardada responde na hora; com o acesso vencido e sem internet, o Supabase leva
// meio minuto tentando renovar antes de responder.
export async function myUserId() {
  const saved = storedSession();
  if (saved) return saved.user.id;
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
    if (!isOnline()) return false;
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

// ---------- progresso: anotado no aparelho e enviado quando há internet ----------
const refusedCode = (e) => /^(22|23|42)/.test(e?.code || ''); // o banco recusou: repetir não adianta
const checked = ({ data, error }) => { if (error) throw Object.assign(new Error(error.message), { refused: refusedCode(error) }); return data; };
const log = createProgressLog({
  load: () => getMisc('progresso'),
  save: (entries) => setMisc('progresso', entries),
  async fetchLastRead(id) {
    const row = checked(await withTimeout(sb().from('comic_progress').select('last_read_at').eq('user_id', await myUserId()).eq('comic_id', id).maybeSingle(), 20_000));
    return row?.last_read_at || null;
  },
  async send(id, patch) {
    checked(await withTimeout(sb().from('comic_progress').upsert({ comic_id: id, user_id: await myUserId(), ...patch }, { onConflict: 'user_id,comic_id' }), 20_000));
  },
});
onClear(() => log.reset());
export const flushProgress = async () => (isOnline() ? log.flush() : false);

// ---------- estante ----------
// A última estante recebida fica no aparelho: é ela que abre na hora e sem internet
export async function localComics() {
  const saved = await getMisc('estante').catch(() => null);
  return saved && log.overlay(saved);
}
export async function localComic(id) {
  const row = (await getMisc('estante').catch(() => null))?.find((c) => c.id === id) || (await getMisc('comic:' + id).catch(() => null));
  return row ? (await log.overlay([row]))[0] : null;
}

export async function listComics() {
  if (!isOnline()) throw offlineError();
  const uid = await myUserId();
  // app à venda, visitante sem conta: só o catálogo, com as capas e sem o endereço dos arquivos
  if (!IS_COPY && !uid) {
    const rows = (await withTimeout(fetchAll(() => sb().rpc('vitrine')), 25_000)).map((c) => merge(c));
    await setMisc('estante', rows);
    return rows;
  }
  const sent = await log.sentIds();
  const [comics, progress] = await withTimeout(Promise.all([
    fetchAll(() => sb().from('comics').select('*').eq('app', APP).order('created_at', { ascending: false }).order('id')),
    fetchAll(() => sb().from('comic_progress').select('*').eq('user_id', uid).order('comic_id')),
  ]), 25_000);
  const byId = new Map(progress.map((p) => [p.comic_id, p]));
  const rows = comics.map((c) => merge(c, byId.get(c.id)));
  if (uid !== (await myUserId())) throw new Error('A conta mudou.'); // não guarda a estante de quem saiu
  rememberMine(rows, uid);
  await setMisc('estante', rows);
  await log.settle(sent);
  return log.overlay(rows);
}

// "saved": o arquivo já está no aparelho, então a rede tem pouco tempo para responder
export async function getComic(id, { saved = false } = {}) {
  try {
    if (!isOnline()) throw offlineError();
    const uid = await myUserId();
    const [data, prog] = await withTimeout(Promise.all([
      sb().from('comics').select('*').eq('id', id).single().then(checked),
      sb().from('comic_progress').select('*').eq('user_id', uid).eq('comic_id', id).maybeSingle().then(checked),
    ]), saved ? 3000 : 12_000);
    const row = merge(data, prog);
    await setMisc('comic:' + id, row);
    return (await log.overlay([row]))[0];
  } catch (e) {
    const row = await localComic(id);
    if (!row) throw e;
    return row;
  }
}

// Atualiza a HQ: o progresso (do usuário atual) é anotado no aparelho e enviado em segundo plano;
// o resto (título, série, etc.) vai direto para comics, só com internet (só o dono consegue).
export async function updateComic(id, patch, current) {
  const prog = {}, meta = {};
  for (const [k, v] of Object.entries(patch)) (PROGRESS.includes(k) ? prog : meta)[k] = v;
  let row = current || null;
  if (Object.keys(meta).length) {
    if (!isOnline()) throw offlineError();
    const { data, error } = await sb().from('comics').update(meta).eq('id', id).select().single();
    if (error) throw error;
    row = { ...(row || {}), ...data, ...(row && Object.fromEntries(PROGRESS.map((k) => [k, row[k]]))) };
  }
  if (Object.keys(prog).length) {
    await log.record(id, prog);
    flushProgress().catch(() => {});
  }
  return { ...(row || (await getComic(id))), ...prog };
}

export async function deleteComic(comic) {
  await r2('delete', { keys: [comic.file_path] }); // o servidor apaga a linha, o arquivo e a capa
  await removeDownload(comic.id);
  await log.forget(comic.id);
}

// Tira do aparelho o arquivo e os balões guardados com ele. A capa fica para a estante offline.
export async function removeDownload(id) {
  await removeCachedFile(id);
  const mine = Object.entries((await getMisc('baloes:' + id).catch(() => null)) || {}).filter(([, r]) => r.pending);
  if (mine.length) await setMisc('baloes:' + id, Object.fromEntries(mine)); // correção que ainda não foi enviada
  else await removeMisc('baloes:' + id);
}

// ---------- capas: URLs assinadas guardadas por alguns dias ----------
const COVER_KEY = NS + '.covers';
let coverCache = (() => { try { return JSON.parse(localStorage.getItem(COVER_KEY) || '{}'); } catch { return {}; } })();
const COVER_TTL = 60 * 60 * 24 * 7; // 7 dias

// "local": só os links já conhecidos, sem rede. Um link vencido ainda serve para achar a capa
// guardada no aparelho.
export async function coverUrls(comics, { local = false } = {}) {
  const now = Date.now();
  const missing = local || !isOnline() ? [] : comics.filter((c) => c.cover_path && !(coverCache[c.cover_path]?.exp > now + 3600e3)).map((c) => c.cover_path);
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
// O arquivo fica guardado no aparelho junto com os dados, a capa e os balões da HQ.
// "mustSave": sem espaço para guardar é erro; ao abrir para ler, a leitura segue mesmo assim.
export async function downloadComic(comic, onProgress, { signal, mustSave = false } = {}) {
  if (!isOnline()) throw offlineError('Esta HQ ainda não foi baixada neste aparelho. Conecte-se à internet para abrir.');
  const { urls: [url] } = await r2('get', { keys: [comic.file_path] });
  signal?.throwIfAborted();
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Falha ao baixar (${res.status})`);
  const total = comic.file_size || 0;
  const chunks = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    // conexão que caiu sem avisar: um minuto sem receber nada conta como queda
    const { done, value } = await withTimeout(reader.read(), 60_000).catch((e) => { reader.cancel().catch(() => {}); throw e; });
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (total) onProgress?.(Math.min(1, got / total));
  }
  signal?.throwIfAborted();
  const blob = new Blob(chunks);
  const extras = keepExtras(comic);
  if (mustSave) await extras; // antes do arquivo: "baixada" quer dizer completa
  try { await setCachedFile(comic.id, blob); } catch (e) { if (mustSave) throw e; }
  return blob;
}

// O que mais a HQ usa offline. Nada aqui impede a leitura, então falha não derruba o download.
async function keepExtras(comic) {
  const cover = async () => keepCover((await coverUrls([comic]))[comic.id]);
  const bubbles = async () => {
    const rows = checked(await sb().from('comic_bubbles').select('page, boxes, edited').eq('comic_id', comic.id));
    const mine = (await getMisc('baloes:' + comic.id)) || {};
    const pages = Object.fromEntries(rows.map((r) => [r.page, { boxes: r.boxes, edited: r.edited }]));
    for (const [p, r] of Object.entries(mine)) if (r.pending) pages[p] = r;
    await setMisc('baloes:' + comic.id, pages);
  };
  await withTimeout(Promise.allSettled([cover(), bubbles()]), 15_000).catch(() => {});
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
    await setCachedFile(id, file).catch(() => {}); // já está na nuvem; aqui é só para abrir rápido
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
