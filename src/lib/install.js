import { NS } from './appId.js';

const KEY = NS + '.install';
const WEEK = 7 * 864e5;

// Qual aparelho e navegador é este, para mostrar só os passos que servem nele.
// "safari" é a versão do Safari, ou null quando não dá para saber (outro navegador).
export function detect({ userAgent: ua = '', maxTouchPoints = 0 } = {}) {
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1); // o iPad se apresenta como Mac
  const system = ipad ? 'ipad' : /iPhone|iPod/.test(ua) ? 'iphone' : /Android/.test(ua) ? 'android' : /Macintosh/.test(ua) ? 'mac' : 'pc';
  const version = Number(ua.match(/Version\/(\d+)[\d.]* (?:Mobile\/\S+ )?Safari\//)?.[1]) || null;
  const apple = system !== 'android' && system !== 'pc';
  const other = /FxiOS|EdgiOS|EdgA?\/|OPR\/|OPT\/|OPiOS|SamsungBrowser|DuckDuckGo|Firefox|FBAN|FBAV|Instagram|; wv\)/.test(ua);
  const browser = other ? 'outro' : /CriOS|Chrome\//.test(ua) ? 'chrome' : apple && version ? 'safari' : 'outro';
  return { system, browser, safari: browser === 'safari' ? version : null };
}

// Navegadores que existem no aparelho
export const browsersFor = (system) => (system === 'android' || system === 'pc' ? ['chrome'] : ['safari', 'chrome']);

export function shouldShow(saved, now) {
  return !saved?.done && !(saved?.at && now - saved.at < WEEK && now >= saved.at);
}

let closed = false; // vale mesmo se o navegador não deixar gravar
export function isInstalled() { return matchMedia('(display-mode: standalone)').matches || !!navigator.standalone; }
export function wantsInstall() {
  if (closed || isInstalled()) return false;
  try { return shouldShow(JSON.parse(localStorage.getItem(KEY) || 'null'), Date.now()); } catch { return true; }
}
// done: já instalou, não mostra mais. Sem ele, volta daqui a uma semana.
export function closeInstall(done) {
  closed = true;
  try { localStorage.setItem(KEY, JSON.stringify(done ? { done: true } : { at: Date.now() })); } catch { /* sem espaço ou bloqueado */ }
}

// Chrome no Android e no computador: ele avisa que dá para instalar, e o aviso só chega uma vez
let offer = null;
const listeners = new Set();
const tell = () => listeners.forEach((l) => l());
if (typeof window !== 'undefined') {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; tell(); });
  addEventListener('appinstalled', () => { offer = null; closeInstall(true); tell(); });
}
export const getOffer = () => offer;
export const onOffer = (l) => { listeners.add(l); return () => listeners.delete(l); };
export async function installNow() {
  const e = offer;
  if (!e) return false;
  offer = null; // cada aviso só pode ser usado uma vez
  tell();
  await e.prompt();
  return (await e.userChoice).outcome === 'accepted';
}
