import { useEffect, useState } from 'react';

const KEY = 'gibiteca.reader';

export const DEFAULT_READER = {
  mode: 'paged',          // 'paged' (página a página) | 'scroll' (rolagem vertical contínua)
  tapTurn: true,          // tocar nas laterais vira a página
  swipeTurn: true,        // arrastar a folha vira a página
  animation: 'curl',      // 'curl' (folha virando) | 'slide' | 'fade' | 'none'
  direction: 'ltr',       // 'ltr' (ocidental) | 'rtl' (mangá)
  fit: 'contain',         // 'contain' (tela) | 'width' (largura) | 'height' (altura)
  invertTap: false,       // inverte as laterais
  background: 'black',    // 'black' | 'gray' | 'white'
  keepAwake: true,
  brightness: 1,          // 0.2..1: escurece a página (leitura à noite)
  warm: 0,                // 0..1: luz quente (tira o azul)
  tapGuideSeen: false,    // já mostrou o guia das áreas de toque
  showPageNumber: false,
  doubleTapZoom: true,
  tapBubbleZoom: true,    // tocar num balão amplia ele (fora do modo balão)
  // modo balão a balão
  bubbleMode: false,
  bubbleZoom: 2.2,
  bubbleShowPageFirst: true,
  bubbleDim: 0.72,
  bubbleSharp: false,     // balão ampliado mais nítido (IA no aparelho); derrubava o leitor no iPhone
  bubbleTogether: true,   // balões colados da mesma fala aparecem juntos
  // quadro a quadro (exclusivo com o balão a balão)
  panelMode: false,
};

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (!saved.v) delete saved.showPageNumber; // v2: tela cheia por padrão
    if ((saved.v || 0) < 3) delete saved.animation; // v3: folha virando por padrão
    if ((saved.v || 0) < 4) delete saved.bubbleSharp; // v4: desligado, também para quem já tinha salvo ligado
    return { ...DEFAULT_READER, ...saved, v: 4 };
  }
  catch { return { ...DEFAULT_READER }; }
}

const listeners = new Set();
let current = load();

export function getReaderSettings() { return current; }
export function setReaderSettings(patch) {
  current = { ...current, ...patch, v: 4 };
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
