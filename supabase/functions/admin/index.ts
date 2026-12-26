// Cria contas de teste já confirmadas, com senha provisória: serve enquanto não há serviço de e-mail.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { serve, caller, ipOf, rateLimit, Refused } from '../_shared/http.ts';

serve('admin', async (body, req) => {
  if (body.action !== 'criar_conta') throw new Refused('Ação inválida');
  const email = String(body.email || '').trim().toLowerCase(), password = String(body.password || '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Refused('Confira o e-mail digitado.');
  if (password.length < 10) throw new Refused('A senha precisa de pelo menos 10 caracteres.');
  const c = await caller(req);
  await rateLimit(c, 'admin_criar_conta', 30, 3600);
  // com o acesso de quem pediu: é o banco que confere se é administrador e se a senha é recente
  const asCaller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${c.token}` } }, auth: { persistSession: false, autoRefreshToken: false },
  });
  const allow = await asCaller.rpc('admin_allow_email', { p_email: email });
  if (allow.error?.message === 'login_antigo') throw new Refused('Digite sua senha para continuar.', 403, 'login_antigo');
  if (allow.error?.code === '42501') throw new Refused('Esta área é só para administradores.', 403, 'negado');
  if (allow.error?.code === 'P0001') throw new Refused(allow.error.message, 409, 'da_copia');
  if (allow.error) throw allow.error;
  const { data, error } = await c.sb.auth.admin.createUser({ email, password, email_confirm: true });
  if (error?.code === 'email_exists') throw new Refused('Já existe uma conta com este e-mail.', 409, 'ja_existe');
  if (error?.code === 'weak_password') throw new Refused('Senha fraca. Use uma mais longa e menos comum.', 400, 'senha_fraca');
  if (error) throw error;
  const note = await c.sb.rpc('admin_note_by', { p_admin: c.id, p_action: 'criar_conta', p_target: data.user.id, p_detail: {}, p_ip: ipOf(req) });
  if (note.error) console.error('admin_note_by', note.error); // a conta já existe: quem pediu precisa saber
  return { ok: true, user_id: data.user.id };
});
