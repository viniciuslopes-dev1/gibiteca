import { useEffect, useState } from 'react';

const KEY = 'gibiteca.reader';

export const DEFAULT_READER = {
  mode: 'paged',          // 'paged' (página a página) | 'scroll' (rolagem vertical contínua)
  tapTurn: true,          // tocar nas laterais vira a página
  swipeTurn: true,        // arrastar a folha vira a página
  animation: 'slide',     // 'slide' | 'fade' | 'none'
  direction: 'ltr',       // 'ltr' (ocidental) | 'rtl' (mangá)
  fit: 'contain',         // 'contain' (tela) | 'width' (largura) | 'height' (altura)
  invertTap: false,       // inverte as laterais
  background: 'black',    // 'black' | 'gray' | 'white'
  keepAwake: true,
  showPageNumber: false,
  doubleTapZoom: true,
  // modo balão a balão
  bubbleMode: false,
  bubbleZoom: 2.2,
  bubbleShowPageFirst: true,
  bubbleDim: 0.72,
};

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (!saved.v) delete saved.showPageNumber; // v2: tela cheia por padrão
    return { ...DEFAULT_READER, ...saved, v: 2 };
  }
  catch { return { ...DEFAULT_READER }; }
}

const listeners = new Set();
let current = load();

export function getReaderSettings() { return current; }
export function setReaderSettings(patch) {
  current = { ...current, ...patch, v: 2 };
  localStorage.setItem(KEY, JSON.stringify(current));
  listeners.forEach((l) => l(current));
}
export function resetReaderSettings() {
  current = { ...DEFAULT_READER };
  localStorage.setItem(KEY, JSON.stringify(current));
  listeners.forEach((l) => l(current));
}

export function useReaderSettings() {
  const [s, set] = useState(current);
  useEffect(() => { listeners.add(set); return () => listeners.delete(set); }, []);
  return [s, setReaderSettings];
}
