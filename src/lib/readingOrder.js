import { orderPanels } from './panels.js';
// Ordem de leitura dos balões, usada pelo detector e pelo editor de balões.
// ordem de leitura: quadros na ordem do corte; dentro do quadro, linhas de cima p/ baixo
export function orderBoxes(boxes, panels, rtl) {
  const panelOf = (b) => {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    let best = -1, bestD = Infinity;
    panels.forEach((p, i) => {
      const inside = cx >= p.x && cx <= p.x + p.w && cy >= p.y && cy <= p.y + p.h;
      const d = inside ? 0 : Math.hypot(cx - (p.x + p.w / 2), cy - (p.y + p.h / 2));
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  };
  // ordena quadros: por faixas (linhas de quadros) e direção
  const pOrder = orderPanels(panels, rtl);
  const rank = new Map(pOrder.map((p, k) => [p.i, k]));
  const groups = new Map();
  for (const b of boxes) {
    const k = panels.length ? rank.get(panelOf(b)) ?? 0 : 0;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(b);
  }
  const result = [];
  [...groups.keys()].sort((a, b) => a - b).forEach((k) => {
    const g = groups.get(k);
    sortReading(g, rtl);
    result.push(...g);
  });
  return keepChainsTogether(result);
}

// Balões da mesma fala (mesmo b.g) ficam em sequência, a partir do primeiro deles.
export function keepChainsTogether(list) {
  if (!list.some((b) => b.g != null)) return list;
  const out = [], done = new Set();
  for (const b of list) {
    if (done.has(b)) continue;
    if (b.g == null) { out.push(b); continue; }
    for (const c of list) if (c.g === b.g && !done.has(c)) { out.push(c); done.add(c); }
  }
  return out;
}

// Passos do modo balão: cada passo é um balão, ou uma fala encadeada inteira.
export function bubbleSteps(boxes, together = true) {
  const steps = [];
  boxes.forEach((b, i) => {
    const last = steps[steps.length - 1];
    if (together && b.g != null && last && boxes[last[0]].g === b.g) last.push(i);
    else steps.push([i]);
  });
  return steps;
}

function sortReading(items, rtl) {
  items.sort((a, b) => a.y - b.y);
  const rows = [];
  for (const it of items) {
    // mesma "linha" só se os topos estão perto: um balão bem mais alto que o
    // outro vem antes, mesmo estando à direita (leitura em Z das HQs)
    const row = rows.find((r) => {
      const top = Math.max(r.y0, it.y), bot = Math.min(r.y1, it.y + it.h);
      return bot - top > Math.min(r.y1 - r.y0, it.h) * 0.4 && Math.abs(it.y - r.top) < Math.min(r.h, it.h) * 0.6;
    });
    if (row) { row.items.push(it); row.y0 = Math.min(row.y0, it.y); row.y1 = Math.max(row.y1, it.y + it.h); }
    else rows.push({ y0: it.y, y1: it.y + it.h, top: it.y, h: it.h, items: [it] });
  }
  rows.sort((a, b) => a.y0 - b.y0);
  items.length = 0;
  for (const r of rows) {
    r.items.sort((a, b) => (rtl ? (b.x + b.w) - (a.x + a.w) : a.x - b.x));
    items.push(...r.items);
  }
}
