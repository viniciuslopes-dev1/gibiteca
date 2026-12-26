// Aceite dos termos, registro de acesso e pedidos sobre dados (supabase/migrations/20261226180000_lgpd.sql).
import { sb } from './supabase.js';
import { IS_COPY } from './appId.js';
import { EM_VIGOR, VERSAO } from '../legal/empresa.js';

// os termos são do app à venda; a cópia pessoal nunca pede aceite
export const PEDE_ACEITE = EM_VIGOR && !IS_COPY;

// enquanto o texto é rascunho nada é gravado: quem se cadastrar aceita quando ele entrar em vigor
export const dadosDoAceite = () => (PEDE_ACEITE ? { versao: VERSAO, maior_de_18: true } : null);

const MARCA = 'hqverso.aceite';
const marcar = (userId) => localStorage.setItem(MARCA, `${userId}:${VERSAO}`);

// 'atual': aceitou a versão em vigor | 'antiga': aceitou uma anterior | 'nenhuma' | null: não deu para saber (offline)
export async function situacaoDoAceite(userId) {
  if (localStorage.getItem(MARCA) === `${userId}:${VERSAO}`) return 'atual';
  if (!navigator.onLine) return null;
  // sinal ruim não pode segurar a leitura: desiste em 4 s
  const { data, error } = await sb().from('legal_acceptances').select('versao').eq('user_id', userId).abortSignal(AbortSignal.timeout(4000)).retry(false);
  if (error) return null;
  if (!data.some((a) => a.versao === VERSAO)) return data.length ? 'antiga' : 'nenhuma';
  marcar(userId);
  return 'atual';
}

export async function aceitarTermos(userId) {
  const { error } = await sb().rpc('aceitar_termos', { p_versao: VERSAO, p_maior_de_18: true });
  if (error) throw error;
  marcar(userId);
}

// Marco Civil, art. 15. Falha (offline, por exemplo) não atrapalha a leitura.
export async function registrarAcesso() {
  try { await sb().rpc('registrar_acesso'); } catch { /* tenta de novo na próxima abertura */ }
}

export async function criarPedido(tipo, mensagem) {
  const { data, error } = await sb().rpc('criar_pedido_dados', { p_tipo: tipo, p_mensagem: mensagem });
  if (error) throw error;
  return data;
}

export async function meusPedidos() {
  const { data, error } = await sb().from('data_requests').select('protocolo, tipo, criado_em, prazo, respondido_em, resposta').order('criado_em', { ascending: false });
  if (error) throw error;
  return data;
}
