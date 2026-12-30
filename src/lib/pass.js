// Pagamento único do app à venda, do lado da tela: quem ainda não pagou (ou nem tem conta) vê a estante e as capas,
// e cada ação abre a janela de pagamento. Quem barra de verdade é o servidor (funções r2 e passe).
// Na cópia pessoal nada disto existe: "locked" nunca liga.
import { useSyncExternalStore } from 'react';
import { sb } from './supabase.js';
import { IS_COPY, NS } from './appId.js';
import { callFunction } from './library.js';
import { isMine } from './passRules.js';
import { withTimeout } from './online.js';

const KEY = NS + '.passe', MINE = NS + '.minhas';
const FREE = { uid: undefined, ready: false, mode: 'off', locked: false, price: null, refundDays: 7, pending: null, purchase: null, open: false, want: null, method: null };
let state = FREE;
const subs = new Set();
const set = (patch) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const usePass = () => useSyncExternalStore(subscribe, () => state);

const read = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
const write = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* sem espaço ou bloqueado */ } };
let wanted = null; // pediu para pagar antes de ter conta: { want, method }, e a tela volta depois de entrar
let mine = new Set(read(MINE) || []); // HQs que a própria pessoa enviou: abrem sempre

// uid nulo = visitante. Sem resposta do servidor, vale a última situação guardada desta conta.
export async function loadPass(uid) {
  if (IS_COPY) return;
  if (state.uid !== uid) {
    const saved = read(KEY);
    set({ ...FREE, ...(uid && saved?.uid === uid ? saved : {}), uid, ready: false, open: false });
  }
  try {
    const { data, error } = await withTimeout(sb().rpc('my_pass'), 8000);
    if (state.uid !== uid) return; // a conta mudou no meio
    if (error) throw error;
    set({ mode: data.mode, locked: data.locked === true, price: data.price_cents, refundDays: data.refund_days, pending: data.pending, purchase: data.purchase });
    if (uid) { write(KEY, { uid, mode: data.mode, locked: data.locked === true, price: data.price_cents }); if (wanted && data.locked) set({ open: true, ...wanted }); wanted = null; }
  } catch (e) { console.warn('my_pass', e?.message); } finally { if (state.uid === uid) set({ ready: true }); }
}

export function rememberMine(comics, uid) {
  if (IS_COPY || !uid) return;
  mine = new Set(comics.filter((c) => isMine(c, uid)).map((c) => c.id));
  write(MINE, [...mine]);
}

// want: a HQ que a pessoa tentou abrir. A tela mostra a capa dela e, depois de pago, abre a leitura.
export const openPaywall = (want = null) => set({ open: true, want, method: null });
export const closePaywall = () => set({ open: false });
export const payAfterLogin = (method) => { wanted = { want: state.want, method }; closePaywall(); };
export const isBarred = (...ids) => state.locked && !(ids.length && ids.every((id) => mine.has(id)));
// Barra a ação e mostra a janela se a conta ainda não foi liberada
export function mustPay(...ids) {
  const barred = isBarred(...ids);
  if (barred) openPaywall(ids.length === 1 ? ids[0] : null);
  return barred;
}

// a janela fica aberta para mostrar que liberou; os detalhes da compra chegam em seguida
const seen = (r) => { if (r.status === 'paid') { set({ locked: false, pending: null }); loadPass(state.uid); } return r; };
export async function startPayment(input) {
  try {
    const r = seen(await callFunction('passe', { action: 'criar', ...input }));
    if (r.status === 'pending') set({ pending: r.method });
    return r;
  } catch (e) {
    if (e.code === 'sem_cobranca') set({ pending: null });
    if (e.code === 'preco_mudou') loadPass(state.uid);
    throw e;
  }
}
export async function checkPayment() {
  const r = seen(await callFunction('passe', { action: 'conferir' }));
  if (r.status !== 'pending') set({ pending: null });
  return r;
}
export const simulatePayment = async () => seen(await callFunction('passe', { action: 'simular' }));
export async function refundPurchase() {
  const r = await callFunction('passe', { action: 'devolver' });
  await loadPass(state.uid);
  return r;
}
