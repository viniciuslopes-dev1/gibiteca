// Área de administrador. Quem decide o que cada pessoa pode é o banco (supabase/migrations/…_admin.sql);
// aqui só se chama e se mostra.
import { sb } from './supabase.js';
import { APP } from './appId.js';
import { callFunction, listComics } from './library.js';
import { removeCachedFile } from './cache.js';

async function call(name, params) {
  const { data, error } = await sb().rpc(name, params);
  if (!error) return data;
  if (error.message === 'login_antigo') throw Object.assign(new Error('Digite sua senha para continuar.'), { code: 'login_antigo' });
  // P0001: recusa escrita por nós, em português
  if (error.code === 'P0001') throw new Error(error.message);
  if (error.code === '42501') throw Object.assign(new Error('Esta área é só para administradores.'), { code: 'negado' });
  if (error.code === 'PGRST202') throw Object.assign(new Error('Esta função ainda não foi ativada no servidor.'), { code: 'ausente' });
  throw new Error(navigator.onLine === false ? 'Sem conexão. Confira sua internet e tente de novo.' : 'Algo deu errado. Tente de novo em instantes.');
}

export const isAdmin = async () => (await call('is_admin')) === true;
export const summary = () => call('admin_summary', { p_app: APP });
export const clients = (search, filter, offset = 0) => call('admin_clients', { p_app: APP, p_search: search, p_filter: filter, p_offset: offset });
export const passSummary = () => call('admin_pass_summary');
export const passes = (id) => call('admin_passes', { p_user: id });
export const client = (id) => call('admin_client', { p_user: id });
export const requests = (answered, offset = 0) => call('admin_requests', { p_answered: answered, p_offset: offset });
export const log = (before = null, target = null) => call('admin_log_page', { p_before: before, p_target: target });

export const setBlock = (id, blocked, reason) => call('admin_set_block', { p_user: id, p_blocked: blocked, p_reason: reason });
export const setQuota = (id, bytes) => call('admin_set_quota', { p_user: id, p_quota: bytes });
export const setAdmin = (id, on) => call('admin_set_admin', { p_user: id, p_admin: on });
export const answerRequest = (id, text) => call('admin_answer_request', { p_id: id, p_answer: text });

export const createTestAccount = (email, password) => callFunction('admin', { action: 'criar_conta', email, password });

// ---------- cópia pessoal ----------
// Quanto cada conta leu: { id: { lidas, lendo, ultima } }. Nulo se o banco ainda não tem as funções
// de 20261229050000_admin_copia_pessoas.sql; sem elas, os controles
// de conta aparecem desligados.
export const reading = () => call('admin_reading', { p_app: APP }).catch((e) => { if (e.code === 'ausente') return null; throw e; });
export const createCopyAccount = (email, password) => callFunction('admin', { action: 'criar_conta_copia', email, password });
export const setNewPassword = (id, password) => callFunction('admin', { action: 'nova_senha', userId: id, password });
export const deleteAccount = (id) => callFunction('admin', { action: 'apagar_conta', userId: id });
export const endSessions = (id) => call('admin_end_sessions', { p_user: id });
export const cancelInvite = (email) => call('admin_cancel_invite', { p_email: email });

// Grava um plano de acervo.js: [{ id, patch }]. HQs com a mesma mudança vão juntas, em lotes de 50.
export async function applyPlan(plan) {
  const groups = new Map();
  for (const { id, patch } of plan) {
    const key = JSON.stringify(patch);
    if (!groups.has(key)) groups.set(key, { patch, ids: [] });
    groups.get(key).ids.push(id);
  }
  const jobs = [...groups.values()].flatMap(({ patch, ids }) => Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) => ({ patch, ids: ids.slice(i * 50, i * 50 + 50) })));
  let done = 0, failed = false;
  const worker = async () => {
    for (let job; !failed && (job = jobs.shift());) {
      const { data, error } = await sb().from('comics').update(job.patch).in('id', job.ids).select('id');
      done += data?.length || 0;
      if (error || data.length < job.ids.length) failed = true;
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  if (failed) throw new Error(done ? `Parou em ${done} de ${plan.length}. Confira a lista e tente de novo com as que faltam.` : 'Nada mudou. Confira sua internet e tente de novo.');
}

// ---------- catálogo ----------
export const catalog = async () => (await listComics()).filter((c) => c.in_catalog);
// Em lotes de 50. Cada lote diz quantas foram; se parar no meio, o erro conta a verdade.
async function inBatches(list, run) {
  let done = 0, why = null;
  for (let i = 0; i < list.length && !why; i += 50) {
    const part = list.slice(i, i + 50);
    try { const n = await run(part); done += n; if (n < part.length) why = new Error(); } catch (e) { why = e; }
  }
  if (!why) return;
  if (done) throw new Error(`Parou em ${done} de ${list.length}. Confira a lista e tente de novo com as que faltam.`);
  throw new Error(why.fromServer ? why.message : 'Nada mudou. Confira sua internet e tente de novo.');
}
export const setLicense = (list, license, note) => inBatches(list, async (part) => {
  const { data, error } = await sb().from('comics').update({ license, license_note: note || null }).in('id', part.map((c) => c.id)).select('id');
  if (error) throw error;
  return data.length;
});
// Volta para a estante de quem enviou, sem apagar nada. O banco só deixa quem enviou fazer isso.
// A licença volta ao padrão: ela só vale para HQ do catálogo.
export const takeOutOfCatalog = (list) => inBatches(list, async (part) => {
  const { data, error } = await sb().from('comics').update({ in_catalog: false, license: 'sem_licenca', license_note: null })
    .in('id', part.map((c) => c.id)).select('id');
  if (error) throw error;
  return data.length;
});
export const deleteComics = (list) => inBatches(list, async (part) => {
  const { deleted } = await callFunction('r2', { action: 'delete', keys: part.map((c) => c.file_path) });
  if (deleted === part.length) await Promise.all(part.map((c) => removeCachedFile(c.id).catch(() => {})));
  return deleted;
});
export const LICENSES = { sem_licenca: 'Sem licença', contrato: 'Com contrato', dominio_publico: 'Domínio público', propria: 'Obra própria' };

// ---------- textos ----------
const PASS = { pending: 'Esperando pagamento', paid: 'Pago', canceled: 'Não concluído', refunded: 'Devolvido' };
export const passLabel = (p) => (p.status === 'paid' && p.refund_requested_at ? 'Devolução pedida' : PASS[p.status] || p.status) + (p.environment === 'test' ? ' (teste)' : '');
// mensalidade antiga: só aparece se alguém tiver uma
const SUB = { pending: 'Aguardando pagamento', active: 'Em dia', past_due: 'Atrasada', canceled: 'Cancelada', refunded: 'Reembolsada', expired: 'Não concluída' };
export function subLabel(row) {
  if (row.exempt) return 'Liberada sem pagar';
  if (!row.sub) return null;
  if (row.sub.refund_requested_at && row.sub.status !== 'refunded') return 'Reembolso pedido';
  return (SUB[row.sub.status] || row.sub.status) + (row.sub.environment === 'test' ? ' (teste)' : '');
}
const PAY = { PENDING: 'Em aberto', CONFIRMED: 'Paga', RECEIVED: 'Paga', RECEIVED_IN_CASH: 'Paga', OVERDUE: 'Vencida', REFUNDED: 'Devolvida', REFUND_REQUESTED: 'Devolução pedida', REFUND_IN_PROGRESS: 'Devolvendo', AWAITING_RISK_ANALYSIS: 'Em análise' };
export const payLabel = (s) => PAY[s] || s;
export const REQUEST_TYPES = {
  acesso: 'Saber quais dados temos', correcao: 'Corrigir um dado', copia: 'Receber uma cópia dos dados', exclusao: 'Apagar dados',
  oposicao: 'Parar um uso dos dados', compartilhamento: 'Saber com quem compartilhamos', outro: 'Outro assunto',
};
const gb = (b) => (b === null || b === undefined ? 'sem limite' : `${(b / 1024 ** 3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`);
const titles = ({ quantas, titulos }) => {
  const shown = (titulos || []).slice(0, 3);
  return shown.join(', ') + (quantas > shown.length ? ` e mais ${quantas - shown.length}` : '');
};
export function logText({ action, detail }) {
  switch (action) {
    case 'ver_conta': return 'Abriu a ficha';
    case 'bloquear': return `Bloqueou a conta. Motivo: ${detail.motivo}`;
    case 'desbloquear': return 'Desbloqueou a conta';
    case 'mudar_espaco': return `Mudou o espaço de ${gb(detail.de)} para ${gb(detail.para)}`;
    case 'dar_admin': return 'Tornou administrador';
    case 'tirar_admin': return 'Tirou o acesso de administrador';
    case 'criar_conta': return 'Criou a conta de teste';
    case 'criar_conta_copia': return 'Criou a conta';
    case 'nova_senha': return 'Deu uma senha nova';
    case 'desconectar': return 'Desconectou de todos os aparelhos';
    case 'cancelar_convite': return 'Cancelou um convite';
    case 'apagar_conta': return 'Apagou a conta';
    case 'copia_adicionar': return `Adicionou ao acervo: ${titles(detail)}`;
    case 'copia_editar': return `Alterou no acervo: ${titles(detail)}`;
    case 'copia_apagar': return `Apagou do acervo: ${titles(detail)}`;
    case 'catalogo_adicionar': return `Adicionou ao catálogo: ${titles(detail)}`;
    case 'catalogo_editar': return `Alterou no catálogo: ${titles(detail)}`;
    case 'catalogo_apagar': return `Apagou do catálogo: ${titles(detail)}`;
    case 'responder_pedido': return `Respondeu o pedido ${detail.protocolo}`;
    default: return action;
  }
}
const day = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' });
const time = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
// data pura ("2026-12-26") não tem fuso: ao meio-dia ela não escorrega para a véspera
export const fmtDay = (d) => (d ? day.format(new Date(d.length === 10 ? d + 'T12:00:00-03:00' : d)) : '—');
export const fmtTime = (d) => (d ? time.format(new Date(d)) : '—');
export const fmtMoney = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
