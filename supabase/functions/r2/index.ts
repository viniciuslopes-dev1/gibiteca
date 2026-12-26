// Envio, leitura e exclusão dos arquivos das HQs no Cloudflare R2.
// O navegador só recebe links temporários, sempre dentro da pasta de quem pediu.
import { serve, caller, rateLimit, Refused, type Caller } from '../_shared/http.ts';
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
  conta_encerrada: ['Esta conta está sendo encerrada.', 403],
  sem_assinatura: ['Sua assinatura não está ativa. As HQs que você já tem continuam disponíveis; para enviar novas, renove a assinatura.', 402],
  tamanho_invalido: ['O arquivo está vazio.', 400],
  arquivo_grande: ['O arquivo passa do tamanho máximo aceito.', 413],
  ja_enviado: ['Esta HQ já foi enviada.', 409],
  sem_espaco: ['Não há espaço na sua conta para esta HQ. Exclua alguma da estante e tente de novo.', 413],
  muitos_arquivos: ['Sua estante chegou ao número máximo de HQs.', 413],
};

function comicId(v: unknown) {
  if (typeof v !== 'string' || !ID.test(v)) throw new Refused('HQ inválida');
  return v;
}

// Chaves pedidas pelo app, conferidas uma a uma contra as pastas permitidas
function keysOf(v: unknown, owners: string[]) {
  if (!Array.isArray(v) || !v.length || v.length > 50) throw new Refused('Chaves inválidas');
  for (const k of v) {
    const m = typeof k === 'string' ? k.match(KEY) : null;
    if (!m || !owners.includes(m[1])) throw new Refused('Acesso negado', 403, 'acesso_negado');
  }
  return v as string[];
}

async function put(c: Caller, body: Record<string, unknown>) {
  const id = comicId(body.comicId);
  const ext = String(body.ext || '').toLowerCase();
  if (!Object.hasOwn(TYPES, ext)) throw new Refused('Formato não suportado');
  const size = Number(body.size);
  if (!Number.isSafeInteger(size)) throw new Refused('Tamanho inválido');
  await rateLimit(c, 'r2_put', 1000, 3600);
  const key = `${c.id}/${id}/comic.${ext}`;
  const { data, error } = await c.sb.rpc('reserve_upload', { p_user: c.id, p_comic: id, p_key: key, p_size: size });
  if (error) throw error;
  if (data !== 'ok') {
    const [msg, status] = REFUSALS[data] || ['Não foi possível enviar.', 400];
    throw new Refused(msg, status, data);
  }
  return { url: await r2.signPut(key, size, TYPES[ext]), contentType: TYPES[ext], filePath: key };
}

// Depois do envio: só vira arquivo da estante se o tamanho no R2 for o reservado
async function confirm(c: Caller, body: Record<string, unknown>) {
  const id = comicId(body.comicId);
  const row = { user_id: c.id, comic_id: id };
  const { data: up, error } = await c.sb.from('uploads').select('*').match(row).maybeSingle();
  if (error) throw error;
  if (!up) throw new Refused('Envio não encontrado', 404);
  if (up.status === 'stored') return { ok: true, size: up.size_bytes };
  const size = await r2.sizeOf(up.object_key);
  if (size === null) throw new Refused('O arquivo não chegou inteiro. Tente enviar de novo.', 409, 'nao_chegou');
  if (size !== up.size_bytes) {
    await r2.remove(up.object_key);
    await c.sb.from('uploads').delete().match(row);
    throw new Refused('O arquivo recebido não confere com o enviado.', 409, 'nao_confere');
  }
  const done = await c.sb.from('uploads').update({ status: 'stored' }).match(row);
  if (done.error) throw done.error;
  return { ok: true, size };
}

async function get(c: Caller, body: Record<string, unknown>) {
  await rateLimit(c, 'r2_get', 3000, 3600);
  const owners = [c.id];
  // estante compartilhada: só quem está em library_members, e só para ler
  if (c.email) {
    const { data } = await c.sb.from('library_members').select('owner_id').ilike('member_email', c.email.replace(/[\\%_]/g, '\\$&'));
    owners.push(...(data || []).map((m) => m.owner_id));
  }
  return { urls: await Promise.all(keysOf(body.keys, owners).map(r2.signGet)) };
}

async function del(c: Caller, body: Record<string, unknown>) {
  const keys = keysOf(body.keys, [c.id]);
  for (const key of keys) {
    await r2.remove(key);
    const cover = await c.sb.storage.from('comics').remove([key.replace(/[^/]+$/, 'cover.jpg')]);
    if (cover.error) throw cover.error;
    const { error } = await c.sb.from('uploads').delete().match({ user_id: c.id, object_key: key });
    if (error) throw error;
  }
  return { ok: true };
}

const actions: Record<string, (c: Caller, body: Record<string, unknown>) => Promise<unknown>> = { put, confirm, get, delete: del };

serve('r2', async (body, req) => {
  if (body.action === 'status') return { configured: r2.configured }; // usado por versões antigas do app
  if (!r2.configured) throw new Refused('O armazenamento está fora do ar. Tente mais tarde.', 503);
  const run = typeof body.action === 'string' && Object.hasOwn(actions, body.action) ? actions[body.action] : null;
  if (!run) throw new Refused('Ação inválida');
  const c = await caller(req);
  const out = await run(c, body);
  // @ts-ignore EdgeRuntime existe no Supabase
  if (body.action === 'put') globalThis.EdgeRuntime?.waitUntil(sweep(c.sb).catch((e) => console.error('sweep', e)));
  return out;
});
