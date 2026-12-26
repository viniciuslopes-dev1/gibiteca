// Exclusão da conta pelo próprio cliente: cancela a assinatura, apaga arquivos, capas,
// linhas do banco e o login. Não dá para desfazer.
import { serve, caller, rateLimit, logEvent, Refused, type Caller } from '../_shared/http.ts';
import * as r2 from '../_shared/r2.ts';
import { finishDeletion } from '../_shared/cleanup.ts';

const RECENT = 10 * 60; // segundos desde que a senha foi digitada

// O token já foi validado por caller(); aqui só lemos quando foi o último login
function lastLogin(token: string) {
  const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const { amr } = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))));
  return Math.max(0, ...(Array.isArray(amr) ? amr : []).map((a: { timestamp?: number }) => a.timestamp || 0));
}

async function cancelSubscription(c: Caller) {
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/assinatura`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.token}`, apikey: Deno.env.get('SUPABASE_ANON_KEY')!, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'encerrar_conta' }),
  });
  if (res.ok) return;
  // a função ainda não foi publicada: não existe assinatura para cancelar
  if (res.status === 404 && (await res.clone().json().catch(() => ({}))).code === 'NOT_FOUND') return;
  console.error('assinatura', res.status, await res.text());
  throw new Refused('Não conseguimos cancelar sua assinatura agora, então a conta não foi apagada. Tente de novo em instantes.', 502, 'assinatura');
}

serve('conta', async (body, req) => {
  if (body.action !== 'delete') throw new Refused('Ação inválida');
  if (!r2.configured) throw new Refused('O armazenamento está fora do ar. Tente mais tarde.', 503);
  const c = await caller(req);
  await rateLimit(c, 'conta_delete', 10, 3600);
  if (Date.now() / 1000 - lastLogin(c.token) > RECENT) throw new Refused('Digite sua senha de novo para apagar a conta.', 401, 'login_antigo');
  if (await keepsCatalog(c)) throw new Refused('Esta conta administra o catálogo e não pode ser apagada pelo app.', 409, 'conta_do_catalogo');
  if (await sharesShelf(c)) throw new Refused('Outra pessoa lê a sua estante. Encerre o compartilhamento antes de apagar a conta.', 409, 'estante_compartilhada');
  if (await isAdmin(c)) throw new Refused('Esta conta é de administrador. Tire o acesso de administrador antes de apagar.', 409, 'administrador');
  await cancelSubscription(c);
  const { data, error } = await c.sb.rpc('start_account_deletion', { p_user: c.id });
  if (error) throw error;
  if (data !== 'ok') throw new Refused('Não foi possível apagar esta conta.', 409, data);
  await logEvent(c, 'conta_apagada', req);
  await finishDeletion(c.sb, c.id);
  return { ok: true };
});

async function keepsCatalog(c: Caller) {
  const adm = await c.sb.from('admins').select('user_id').eq('user_id', c.id).maybeSingle();
  if (adm.error) throw adm.error;
  const own = await c.sb.from('comics').select('id', { count: 'exact', head: true }).match({ user_id: c.id, in_catalog: true });
  if (own.error) throw own.error;
  return !!adm.data || !!own.count;
}

async function sharesShelf(c: Caller) {
  const { count, error } = await c.sb.from('library_members').select('*', { count: 'exact', head: true }).eq('owner_id', c.id);
  if (error) throw error;
  return !!count;
}

// Sem isto, o último administrador poderia apagar a conta e ninguém mais entraria no painel
async function isAdmin(c: Caller) {
  const { data, error } = await c.sb.from('admins').select('user_id').eq('user_id', c.id).maybeSingle();
  if (error) throw error;
  return !!data;
}
