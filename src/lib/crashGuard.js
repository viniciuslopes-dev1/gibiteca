// Percebe quando o iPhone derruba o leitor por falta de memória: enquanto a IA dos
// balões está em uso na tela, fica uma marca salva. Fechar, trocar de app ou sair
// do leitor apaga a marca; se ela ainda está lá ao abrir, a página caiu.
import { NS } from './appId.js';

const KEY = NS + '.ia-em-uso';

export function crashedLastTime(store = globalThis.localStorage) {
  const yes = !!store?.getItem(KEY);
  if (yes) store.removeItem(KEY);
  return yes;
}

// liga a marca; devolve a função que desliga
export function guard(store = localStorage, doc = document, win = window) {
  const sync = () => (doc.visibilityState === 'visible' ? store.setItem(KEY, '1') : store.removeItem(KEY));
  const off = () => store.removeItem(KEY);
  sync();
  doc.addEventListener('visibilitychange', sync);
  win.addEventListener('pagehide', off);
  return () => { off(); doc.removeEventListener('visibilitychange', sync); win.removeEventListener('pagehide', off); };
}
