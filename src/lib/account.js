// Conta do cliente: cadastro, senha, e-mail, espaço, cópia dos dados e exclusão
import { sb } from './supabase.js';
import { APP, NS } from './appId.js';
import { callFunction, clearLocalData, flushProgress, isAdmin } from './library.js';
import { withTimeout } from './online.js';

export const MIN_PASSWORD = 10;
const UID_KEY = NS + '.uid';
const appUrl = () => location.origin + location.pathname;
const check = ({ data, error }) => { if (error) throw error; return data; };

// Mensagens do Supabase Auth em português; o que não for conhecido vira um texto geral
export function authMessage(e) {
  const code = e?.code || '', m = e?.message || '';
  if (code === 'invalid_credentials') return 'E-mail ou senha incorretos.';
  if (code === 'email_not_confirmed') return 'Falta confirmar seu e-mail.';
  if (code === 'otp_expired') return 'Código errado ou vencido. Confira os números ou peça outro.';
  if (code === 'weak_password') return `Senha fraca. Use pelo menos ${MIN_PASSWORD} caracteres e evite senhas comuns.`;
  if (code === 'same_password') return 'A senha nova precisa ser diferente da atual.';
  if (code === 'email_exists') return 'Não é possível usar este e-mail.';
  if (code === 'email_address_invalid' || code === 'validation_failed') return 'Confira o e-mail digitado.';
  if (code === 'email_address_not_authorized') return 'Não conseguimos enviar e-mail para este endereço.';
  if (/^over_.*rate_limit$/.test(code)) return 'Muitas tentativas. Espere alguns minutos e tente de novo.';
  if (code === 'signup_disabled' || /Database error saving new user|Cadastro fechado/i.test(m)) return 'O cadastro ainda não está aberto para este e-mail.';
  if (/fetch|network/i.test(m)) return 'Sem conexão. Confira sua internet e tente de novo.';
  return 'Algo deu errado. Tente de novo em instantes.';
}

// ---------- entrar e cadastrar ----------
export async function signupOpen() {
  const { data } = await sb().from('app_config').select('signup_open').maybeSingle();
  return !!data?.signup_open;
}
export const signIn = async (email, password) => check(await sb().auth.signInWithPassword({ email, password }));
export const signUp = async (email, password, data) => check(await sb().auth.signUp({ email, password, options: { emailRedirectTo: appUrl(), data } }));
export const confirmSignup = async (email, token) => check(await sb().auth.verifyOtp({ email, token, type: 'signup' }));
export const resendSignup = async (email) => check(await sb().auth.resend({ type: 'signup', email, options: { emailRedirectTo: appUrl() } }));
export const requestRecovery = async (email) => check(await sb().auth.resetPasswordForEmail(email, { redirectTo: appUrl() }));
export const confirmRecovery = async (email, token) => check(await sb().auth.verifyOtp({ email, token, type: 'recovery' }));

// ---------- senha e e-mail ----------
export async function setPassword(password) {
  check(await sb().auth.updateUser({ password }));
  await sb().auth.signOut({ scope: 'others' }).catch(() => {}); // quem estava com a senha antiga sai
}
export async function changePassword(email, current, next) {
  await signIn(email, current);
  await setPassword(next);
}
export async function requestEmailChange(email, password, newEmail) {
  await signIn(email, password);
  check(await sb().auth.updateUser({ email: newEmail }, { emailRedirectTo: appUrl() }));
}
// Os dois endereços confirmam: o atual autoriza e o novo prova que é da pessoa
export async function confirmEmailChange(email, token) {
  check(await sb().auth.verifyOtp({ email, token, type: 'email_change' }));
}

// ---------- sair ----------
export async function signOut(scope = 'local') {
  await withTimeout(flushProgress(), 3000).catch(() => {}); // o que foi lido offline vai antes de apagar tudo daqui
  const { error } = await sb().auth.signOut({ scope });
  // sem internet, este aparelho sai do mesmo jeito; sair de todos depende do servidor
  if (error && scope !== 'local') throw error;
  await clearLocalData();
  localStorage.removeItem(UID_KEY);
  location.hash = '';
  location.reload(); // zera também o que está na memória
}

// Outra pessoa entrou neste aparelho: apaga o que era da conta anterior antes de abrir a estante
export async function claimDevice(uid) {
  const last = localStorage.getItem(UID_KEY);
  if (last && last !== uid) await clearLocalData();
  localStorage.setItem(UID_KEY, uid);
}

// ---------- bloqueio ----------
// O servidor barra o que vem dele. O que já está no aparelho, quem fecha é o app: ao saber do
// bloqueio ele apaga as HQs baixadas (App.jsx). Sem internet, vale a última resposta.
const BLOCK_KEY = NS + '.bloqueio';
export async function blockStatus(uid) {
  const { data, error } = await sb().from('accounts').select('blocked_at, blocked_reason').eq('user_id', uid).maybeSingle();
  if (error || !data) return savedBlock(uid); // toda conta tem a sua linha: sem ela, nada foi conferido
  const block = data.blocked_at ? { reason: data.blocked_reason } : null;
  if (block) localStorage.setItem(BLOCK_KEY, JSON.stringify({ uid, ...block })); else localStorage.removeItem(BLOCK_KEY);
  return block;
}
export function savedBlock(uid) {
  try {
    const b = JSON.parse(localStorage.getItem(BLOCK_KEY) || 'null');
    return b?.uid === uid ? b : null;
  } catch { return null; }
}

// ---------- app à venda ou cópia pessoal ----------
// Só para mostrar a tela certa: quem separa os dados é o servidor. Sem resposta, deixa entrar.
export async function wrongApp(uid) {
  const { data } = await sb().from('accounts').select('app').eq('user_id', uid).maybeSingle();
  return !!data && data.app !== APP && !(await isAdmin());
}

// ---------- espaço ----------
export async function usage() {
  return check(await sb().rpc('account_usage'));
}

// ---------- baixar os dados ----------
// Toda tabela com dados do cliente entra aqui. "only" filtra as linhas.
export const EXPORT_TABLES = [
  { table: 'accounts', name: 'conta' },
  { table: 'comics', name: 'hqs' },
  { table: 'comic_progress', name: 'progresso_de_leitura' },
  { table: 'comic_bubbles', name: 'baloes_ajustados_a_mao', only: { edited: true } },
  { table: 'uploads', name: 'arquivos_enviados' },
  { table: 'pass_purchases', name: 'pagamentos', optional: true },
  { table: 'legal_acceptances', name: 'aceites', optional: true },
  { table: 'access_logs', name: 'registros_de_acesso', optional: true },
  { table: 'data_requests', name: 'pedidos_sobre_dados', optional: true },
];

export async function exportData(client = sb()) {
  const user = check(await client.auth.getUser()).user;
  const out = {
    gerado_em: new Date().toISOString(),
    login: { id: user.id, email: user.email, criado_em: user.created_at, email_confirmado_em: user.email_confirmed_at, ultimo_acesso: user.last_sign_in_at },
  };
  for (const { table, name, only, optional } of EXPORT_TABLES) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      let q = client.from(table).select('*').eq('user_id', user.id);
      for (const [k, v] of Object.entries(only || {})) q = q.eq(k, v);
      const { data, error } = await q.range(from, from + 999);
      if (error && optional && error.code === 'PGRST205') break; // tabela ainda não criada
      if (error) throw error; // cópia incompleta não serve: melhor avisar
      rows.push(...data);
      if (data.length < 1000) break;
    }
    out[name] = rows;
  }
  return out;
}

// ---------- apagar a conta ----------
export async function deleteAccount(email, password) {
  await signIn(email, password); // o servidor exige senha digitada há pouco
  await callFunction('conta', { action: 'delete' });
  await sb().auth.signOut({ scope: 'local' }).catch(() => {});
  localStorage.removeItem(NS + '.auth');
  await clearLocalData();
  localStorage.removeItem(UID_KEY);
}
