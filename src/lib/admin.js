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
  throw new Error(navigator.onLine === false ? 'Sem conexão. Confira sua internet e tente de novo.' : 'Algo deu errado. Tente de novo em instantes.');
}

export const isAdmin = async () => (await call('is_admin')) === true;
export const summary = () => call('admin_summary', { p_app: APP });
export const clients = (search, filter, offset = 0) => call('admin_clients', { p_app: APP, p_search: search, p_filter: filter, p_offset: offset });
export const client = (id) => call('admin_client', { p_user: id });
export const requests = (answered, offset = 0) => call('admin_requests', { p_answered: answered, p_offset: offset });
export const log = (before = null, target = null) => call('admin_log_page', { p_before: before, p_target: target });

export const setBlock = (id, blocked, reason) => call('admin_set_block', { p_user: id, p_blocked: blocked, p_reason: reason });
export const setQuota = (id, bytes) => call('admin_set_quota', { p_user: id, p_quota: bytes });
export const setAdmin = (id, on) => call('admin_set_admin', { p_user: id, p_admin: on });
export const answerRequest = (id, text) => call('admin_answer_request', { p_id: id, p_answer: text });

export const createTestAccount = (email, password) => callFunction('admin', { action: 'criar_conta', email, password });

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
export const deleteFromCatalog = (list) => inBatches(list, async (part) => {
  const { deleted } = await callFunction('r2', { action: 'delete', keys: part.map((c) => c.file_path) });
  if (deleted === part.length) await Promise.all(part.map((c) => removeCachedFile(c.id).catch(() => {})));
  return deleted;
});
export const LICENSES = { sem_licenca: 'Sem licença', contrato: 'Com contrato', dominio_publico: 'Domínio público', propria: 'Obra própria' };

// ---------- textos ----------
const SUB = { pending: 'Aguardando pagamento', active: 'Em dia', past_due: 'Atrasada', canceled: 'Cancelada', refunded: 'Reembolsada', expired: 'Não concluída' };
export function subLabel(row) {
  if (row.exempt) return 'Liberada sem pagar';
  if (!row.sub) return 'Sem assinatura';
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
const titles = ({ quantas, titulos }) => (titulos || []).join(', ') + (quantas > (titulos || []).length ? ` e mais ${quantas - titulos.length}` : '');
export function logText({ action, detail }) {
  switch (action) {
    case 'ver_conta': return 'Abriu a ficha';
    case 'bloquear': return `Bloqueou a conta. Motivo: ${detail.motivo}`;
    case 'desbloquear': return 'Desbloqueou a conta';
    case 'mudar_espaco': return `Mudou o espaço de ${gb(detail.de)} para ${gb(detail.para)}`;
    case 'dar_admin': return 'Tornou administrador';
    case 'tirar_admin': return 'Tirou o acesso de administrador';
    case 'criar_conta': return 'Criou a conta de teste';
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
