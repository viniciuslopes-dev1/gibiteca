// Cria contas já confirmadas, com senha provisória, e dá senha nova a quem esqueceu a sua (serve
// enquanto não há serviço de e-mail). Também apaga contas da cópia pessoal.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { serve, caller, ipOf, rateLimit, Refused } from '../_shared/http.ts';
import { finishDeletion } from '../_shared/cleanup.ts';
import * as r2 from '../_shared/r2.ts';

// ação pedida pelo app -> função do banco que confere se é administrador e se a senha é recente
const CHECK: Record<string, string> = {
  criar_conta: 'admin_allow_email',             // app à venda
  criar_conta_copia: 'admin_allow_copy',        // cópia pessoal
  nova_senha: 'admin_check_copy_account',       // cópia pessoal
  apagar_conta: 'admin_start_deletion',         // cópia pessoal
};

serve('admin', async (body, req) => {
  const action = String(body.action || '');
  if (!Object.hasOwn(CHECK, action)) throw new Refused('Ação inválida');
  const reset = action === 'nova_senha', erase = action === 'apagar_conta', existing = reset || erase;
  const email = String(body.email || '').trim().toLowerCase(), password = String(body.password || ''), userId = String(body.userId || '');
  if (existing ? !/^[0-9a-f-]{36}$/i.test(userId) : !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Refused(existing ? 'Conta não encontrada.' : 'Confira o e-mail digitado.');
  if (erase && !r2.configured) throw new Refused('O armazenamento está fora do ar. Tente mais tarde.', 503);
  if (!erase && password.length < 10) throw new Refused('A senha precisa de pelo menos 10 caracteres.');
  const c = await caller(req);
  await rateLimit(c, 'admin_criar_conta', 30, 3600, true);
  // com o acesso de quem pediu: é o banco que confere quem é
  const asCaller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${c.token}` } }, auth: { persistSession: false, autoRefreshToken: false },
  });
  const allow = await asCaller.rpc(CHECK[action], existing ? { p_user: userId } : { p_email: email });
  if (allow.error?.message === 'login_antigo') throw new Refused('Digite sua senha para continuar.', 403, 'login_antigo');
  if (allow.error?.code === '42501') throw new Refused('Esta área é só para administradores.', 403, 'negado');
  if (allow.error?.code === 'P0001') throw new Refused(allow.error.message, 409, action === 'criar_conta' ? 'da_copia' : 'recusado');
  if (allow.error) throw allow.error;
  const note = async (target: string) => {
    const r = await c.sb.rpc('admin_note_by', { p_admin: c.id, p_action: action, p_target: target, p_detail: {}, p_ip: ipOf(req) });
    if (r.error) console.error('admin_note_by', r.error); // a mudança já foi feita: quem pediu precisa saber
  };
  if (erase) {
    await note(userId); // se algo falhar daqui em diante, repetir o pedido ou a faxina termina
    await finishDeletion(c.sb, userId);
    return { ok: true };
  }
  const { data, error } = reset
    ? await c.sb.auth.admin.updateUserById(userId, { password })
    : await c.sb.auth.admin.createUser({ email, password, email_confirm: true });
  if (error?.code === 'email_exists') throw new Refused('Já existe uma conta com este e-mail.', 409, 'ja_existe');
  if (error?.code === 'weak_password') throw new Refused('Senha fraca. Use uma mais longa e menos comum.', 400, 'senha_fraca');
  if (error) throw error;
  await note(data.user.id);
  if (reset) { // quem ainda estava dentro com a senha antiga sai
    const out = await asCaller.rpc('admin_end_sessions', { p_user: userId });
    if (out.error) console.error('admin_end_sessions', out.error);
  }
  return { ok: true, user_id: data.user.id };
});
