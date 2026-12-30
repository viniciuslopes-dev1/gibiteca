// Exclusão da conta pelo próprio cliente: cancela a assinatura, apaga arquivos, capas,
// linhas do banco e o login. Não dá para desfazer.
import { serve, caller, ipOf, rateLimit, logEvent, Refused, type Caller } from '../_shared/http.ts';
import * as r2 from '../_shared/r2.ts';
import { createAsaas } from '../_shared/asaas.js';
import { createPass } from '../_shared/passe.js';
import { createPassRepo } from '../_shared/passeRepo.js';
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
  await rateLimit(c, 'conta_delete', 10, 3600, true);
  if (Date.now() / 1000 - lastLogin(c.token) > RECENT) throw new Refused('Digite sua senha de novo para apagar a conta.', 401, 'login_antigo');
  if (await keepsCatalog(c)) throw new Refused('Esta conta administra o catálogo e não pode ser apagada pelo app.', 409, 'conta_do_catalogo');
  if (await sharesShelf(c)) throw new Refused('Outra pessoa lê a sua estante. Encerre o compartilhamento antes de apagar a conta.', 409, 'estante_compartilhada');
  await cancelSubscription(c);
  // um Pix gerado e não pago deixa de valer: depois daqui não haveria conta para liberar
  await createPass({ asaas: createAsaas({ key: Deno.env.get('ASAAS_API_KEY') }), repo: createPassRepo(c.sb) }).closeAccount(c).catch((e) => {
    console.error('passe', e);
    throw new Refused('Não conseguimos cancelar seu pagamento em aberto agora, então a conta não foi apagada. Tente de novo em instantes.', 502, 'pagamento');
  });
  const { data, error } = await c.sb.rpc('start_account_deletion', { p_user: c.id });
  if (error) throw error;
  if (data !== 'ok') throw new Refused('Não foi possível apagar esta conta.', 409, data);
  await logEvent(c, 'conta_apagada', ipOf(req));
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
