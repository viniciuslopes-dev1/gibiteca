// Envio, leitura e exclusão dos arquivos das HQs no Cloudflare R2.
// O navegador só recebe links temporários, sempre dentro da pasta de quem pediu.
import { serve, caller, ipOf, logEvent, rateLimit, Refused, type Caller } from '../_shared/http.ts';
import * as r2 from '../_shared/r2.ts';
import { sweep } from '../_shared/cleanup.ts';

const TYPES: Record<string, string> = {
  cbz: 'application/vnd.comicbook+zip', zip: 'application/vnd.comicbook+zip',
  cbr: 'application/vnd.comicbook-rar', rar: 'application/vnd.comicbook-rar',
  cb7: 'application/x-cb7', '7z': 'application/x-cb7',
  cbt: 'application/x-cbt', tar: 'application/x-cbt', pdf: 'application/pdf',
};
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const KEY = new RegExp(`^(${UUID})/${UUID}/comic\\.(${Object.keys(TYPES).join('|')})$`);
const ID = new RegExp(`^${UUID}$`);

const REFUSALS: Record<string, [string, number]> = {
  so_leitura: ['Sua conta só lê esta estante.', 403],
  conta_encerrada: ['Esta conta está sendo encerrada.', 403],
  sem_assinatura: ['Para enviar HQs, libere o app com o pagamento único.', 402],
  tamanho_invalido: ['O arquivo está vazio.', 400],
  arquivo_grande: ['O arquivo passa do tamanho máximo aceito.', 413],
  ja_enviado: ['Esta HQ já foi enviada.', 409],
  sem_espaco: ['Não há espaço na sua conta para esta HQ. Exclua alguma da estante. O espaço de uma HQ enviada há pouco volta em até uma hora.', 413],
  muitos_arquivos: ['Sua estante chegou ao número máximo de HQs.', 413],
};

function comicId(v: unknown) {
  if (typeof v !== 'string' || !ID.test(v)) throw new Refused('HQ inválida');
  return v;
}

const denied = () => new Refused('Acesso negado', 403, 'acesso_negado');

// Chaves pedidas pelo app: cada uma tem de ser de quem pediu, de uma estante liberada para
// quem pediu ou, se "catalog" permitir, de uma HQ do catálogo
async function keysOf(c: Caller, v: unknown, owners: string[], catalog: boolean, licensed = false) {
  if (!Array.isArray(v) || !v.length || v.length > 50) throw new Refused('Chaves inválidas');
  const others = v.filter((k) => {
    const m = typeof k === 'string' ? k.match(KEY) : null;
    if (!m) throw denied();
    return !owners.includes(m[1]);
  });
  if (others.length) {
    if (!catalog) throw denied();
    let q = c.sb.from('comics').select('file_path').eq('in_catalog', true).in('file_path', others);
    if (licensed) q = q.neq('license', 'sem_licenca'); // cliente só recebe HQ com direito de distribuição
    const { data, error } = await q;
    if (error) throw error;
    const found = new Set(data.map((r) => r.file_path));
    if (others.some((k) => !found.has(k))) throw denied();
  }
  return [...new Set(v as string[])];
}

async function isAdmin(c: Caller) {
  const { data, error } = await c.sb.from('admins').select('user_id').eq('user_id', c.id).maybeSingle();
  if (error) throw error;
  return !!data;
}

async function put(c: Caller, body: Record<string, unknown>) {
  const id = comicId(body.comicId);
  const ext = String(body.ext || '').toLowerCase();
  if (!Object.hasOwn(TYPES, ext)) throw new Refused('Formato não suportado');
  const size = Number(body.size);
  if (!Number.isSafeInteger(size)) throw new Refused('Tamanho inválido');
  await rateLimit(c, 'r2_put', 1000, 3600);
  const key = `${c.id}/${id}/comic.${ext}`;
  // "pessoal" é como a primeira versão da cópia pedia
  const app: r2.App = body.app === 'copia' || body.pessoal === true ? 'copia' : 'venda';
  if (!r2.ready(app)) throw new Refused('O envio de HQs ainda não está disponível.', 503, 'sem_armazenamento');
  const { data, error } = await c.sb.rpc('reserve_upload_in', {
    p_user: c.id, p_comic: id, p_key: key, p_size: size, p_app: app,
  }).single();
  if (error) throw error;
  const { result, app: saved } = data as { result: string; app: r2.App };
  if (result !== 'ok') {
    const [msg, status] = REFUSALS[result] || ['Não foi possível enviar.', 400];
    throw new Refused(msg, status, result);
  }
  return { url: await r2.store(saved).signPut(key, size, TYPES[ext]), contentType: TYPES[ext], filePath: key };
}

// Depois do envio: só vira arquivo da estante se o tamanho no R2 for o reservado
async function confirm(c: Caller, body: Record<string, unknown>) {
  const id = comicId(body.comicId);
  await rateLimit(c, 'r2_confirm', 1000, 3600);
  const row = { user_id: c.id, comic_id: id };
  const { data: up, error } = await c.sb.from('uploads').select('*').match(row).maybeSingle();
  if (error) throw error;
  if (!up || up.status === 'released') throw new Refused('Envio não encontrado', 404);
  if (up.status === 'stored') return { ok: true, size: up.size_bytes };
  const size = await r2.store(up.app).sizeOf(up.object_key);
  if (size === null) throw new Refused('O arquivo não chegou inteiro. Tente enviar de novo.', 409, 'nao_chegou');
  if (size !== up.size_bytes) {
    await release(c, up.object_key);
    throw new Refused('O arquivo recebido não confere com o enviado.', 409, 'nao_confere');
  }
  const done = await c.sb.from('uploads').update({ status: 'stored' }).match({ ...row, status: 'reserved' }).select('comic_id');
  if (done.error) throw done.error;
  if (!done.data.length) throw new Refused('Envio não encontrado', 404);
  return { ok: true, size };
}

async function get(c: Caller, body: Record<string, unknown>, ip: string | null) {
  await rateLimit(c, 'r2_get', 3000, 3600);
  const owners = [c.id];
  const acc = await c.sb.from('accounts').select('app').eq('user_id', c.id).maybeSingle();
  if (acc.error) throw acc.error;
  const inCopy = acc.data?.app === 'copia';
  // conta da cópia: lê a estante do dono se estiver em library_members, e só lê
  if (inCopy && c.email) {
    const { data } = await c.sb.from('library_members').select('owner_id').ilike('member_email', c.email.replace(/[\\%_]/g, '\\$&'));
    owners.push(...(data || []).map((m) => m.owner_id));
  }
  // o catálogo é do app à venda: conta da cópia não lê
  const adm = await isAdmin(c);
  const keys = await keysOf(c, body.keys, owners, !inCopy || adm, !adm);
  if (!inCopy && !adm && keys.some((k) => !k.startsWith(c.id + '/'))) await refuseUnpaid(c);
  // só arquivo conferido: um envio não confirmado não serve de depósito
  const { data, error } = await c.sb.from('uploads').select('object_key, app').eq('status', 'stored').in('object_key', keys);
  if (error) throw error;
  const stored = new Map(data.map((u) => [u.object_key, u.app as r2.App]));
  if (keys.some((k) => !stored.has(k))) throw new Refused('Este arquivo não está mais na estante.', 404, 'nao_encontrado');
  if (inCopy && !adm && keys.some((k) => stored.get(k) !== 'copia')) throw denied();
  const seen = await c.sb.rpc('note_access', { p_user: c.id, p_ip: ip });
  if (seen.error) console.error('note_access', seen.error); // sem o registro, a leitura continua
  return { urls: await Promise.all(keys.map((k) => r2.store(stored.get(k)!).signGet(k))) };
}

// Tira a HQ da estante e apaga o arquivo e a capa. A linha em uploads fica como "released" até
// a faxina: se algo falhar no meio, ou um envio antigo chegar depois, ela apaga de novo.
async function del(c: Caller, body: Record<string, unknown>, ip: string | null) {
  await rateLimit(c, 'r2_delete', 200, 3600, true);
  const adm = await isAdmin(c);
  const keys = await keysOf(c, body.keys, [c.id], adm);
  if (!adm) {
    const { count, error } = await c.sb.from('comics').select('id', { count: 'exact', head: true }).eq('in_catalog', true).in('file_path', keys);
    if (error) throw error;
    if (count) throw denied();
  }
  // para na primeira falha e diz quantas já foram: o que saiu da estante não volta
  const gone: { title: string; in_catalog: boolean }[] = [];
  let failure: unknown = null;
  for (const key of keys) {
    try {
      const row = await c.sb.from('comics').delete().eq('file_path', key).select('title, in_catalog');
      if (row.error) throw row.error;
      gone.push(...row.data);
      await release(c, key);
    } catch (e) { failure = e; break; }
  }
  const catalog = gone.filter((g) => g.in_catalog);
  if (catalog.length) {
    const { error } = await c.sb.rpc('admin_note_by', { p_admin: c.id, p_action: 'catalogo_apagar', p_target: null, p_ip: ip,
      p_detail: { quantas: catalog.length, titulos: catalog.slice(0, 3).map((g) => g.title) } });
    if (error) console.error('admin_note_by', error);
  }
  // o título fica no registro do administrador, feito pelo banco; aqui entram o IP e a quantidade
  if (gone.length) await logEvent(c, 'hqs_apagadas', ip, { quantas: gone.length });
  if (failure) {
    if (!gone.length) throw failure;
    console.error('delete', failure);
  }
  return { ok: !failure, deleted: gone.length };
}

// a chave já foi conferida por quem chama
async function release(c: Caller, key: string) {
  const { data, error } = await c.sb.from('uploads').update({ status: 'released' }).eq('object_key', key).select('app').maybeSingle();
  if (error) throw error;
  if (data) await r2.store(data.app).remove(key); // todo arquivo tem linha em uploads
  const cover = await c.sb.storage.from('comics').remove([key.replace(/[^/]+$/, 'cover.jpg')]);
  if (cover.error) throw cover.error;
}

// Desiste de um envio que falhou. Se a HQ chegou a entrar na estante (a resposta se perdeu no
// caminho), nada é apagado.
async function cancel(c: Caller, body: Record<string, unknown>) {
  const id = comicId(body.comicId);
  await rateLimit(c, 'r2_cancel', 1000, 3600);
  const comic = await c.sb.from('comics').select('id').match({ user_id: c.id, id }).maybeSingle();
  if (comic.error) throw comic.error;
  if (comic.data) return { ok: true, kept: true };
  const { data: up, error } = await c.sb.from('uploads').select('object_key').match({ user_id: c.id, comic_id: id }).maybeSingle();
  if (error) throw error;
  if (up) await release(c, up.object_key);
  return { ok: true, kept: false };
}

// Conta bloqueada por um administrador não envia nem baixa. Excluir o que é seu continua valendo.
async function refuseBlocked(c: Caller) {
  const { data, error } = await c.sb.from('accounts').select('blocked_at').eq('user_id', c.id).maybeSingle();
  if (error) throw error;
  if (data?.blocked_at) throw new Refused('Sua conta está bloqueada.', 403, 'conta_bloqueada');
}

// Catálogo é só para quem pagou. As HQs que a própria pessoa enviou abrem sempre.
async function refuseUnpaid(c: Caller) {
  const { data, error } = await c.sb.rpc('has_active_subscription', { uid: c.id });
  if (error) throw error;
  if (data !== true) throw new Refused('Libere a leitura para abrir esta HQ.', 402, 'sem_passe');
}

const actions: Record<string, (c: Caller, body: Record<string, unknown>, ip: string | null) => Promise<unknown>> = { put, confirm, cancel, get, delete: del };

serve('r2', async (body, req) => {
  if (body.action === 'status') return { configured: r2.configured }; // usado por versões antigas do app
  if (!r2.configured) throw new Refused('O armazenamento está fora do ar. Tente mais tarde.', 503);
  const run = typeof body.action === 'string' && Object.hasOwn(actions, body.action) ? actions[body.action] : null;
  if (!run) throw new Refused('Ação inválida');
  const c = await caller(req);
  if (['put', 'confirm', 'get'].includes(body.action as string)) await refuseBlocked(c);
  const out = await run(c, body, ipOf(req));
  // @ts-ignore EdgeRuntime existe no Supabase
  if (body.action === 'put') globalThis.EdgeRuntime?.waitUntil(sweep(c.sb).catch((e) => console.error('sweep', e)));
  return out;
});
