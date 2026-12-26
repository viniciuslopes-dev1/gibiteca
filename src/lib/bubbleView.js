// Geometria do balão ampliado, usada por quem mostra (BubbleLayer) e por quem
// prepara a versão nítida antes da hora (sharp.js): os dois precisam da mesma área.

export function unionBox(list) {
  const x0 = Math.min(...list.map((b) => b.x)), y0 = Math.min(...list.map((b) => b.y));
  const x1 = Math.max(...list.map((b) => b.x + b.w)), y1 = Math.max(...list.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// área mostrada: o balão com uma folga (precisa de um pouco de fundo para achar o contorno)
export function bubbleArea(boxes) {
  const box = unionBox(boxes);
  const pad = Math.max(0.01, Math.max(box.w, box.h) * 0.06);
  const x = Math.max(0, box.x - pad), y = Math.max(0, box.y - pad);
  return { x, y, w: Math.min(1 - x, box.w + (box.x - x) + pad), h: Math.min(1 - y, box.h + (box.y - y) + pad) };
}

export const MARGIN = 8;
// quanto a área cresce na tela (w, h: tamanho dela sem ampliar)
export function bubbleScale(w, h, zoom, vw, vh) {
  return Math.max(1, Math.min(zoom, (vw - MARGIN * 2) / w, (vh * 0.82) / h));
}

// tamanho da página na tela, sem zoom
export function fitPage(nw, nh, vw, vh, fit) {
  const s = fit === 'width' ? vw / nw : fit === 'height' ? vh / nh : Math.min(vw / nw, vh / nh);
  return { width: nw * s, height: nh * s };
}
