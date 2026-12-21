// Leitura quadro a quadro: quanto ampliar e para onde mover a página para
// que um quadro caiba inteiro, centralizado na tela.
//
// panel: {x,y,w,h} normalizado (0..1) na página
// base:  {left, top, width, height} da imagem na tela, sem zoom
// W, H:  tamanho da área de leitura
// Devolve {s, x, y} no formato do zoom do leitor (translate + scale, origem 0 0)
// e o retângulo do quadro já ampliado (para escurecer o resto).
export function panelZoom(panel, base, W, H, pad = 0.03) {
  const px = base.left + panel.x * base.width;
  const py = base.top + panel.y * base.height;
  const pw = Math.max(1, panel.w * base.width);
  const ph = Math.max(1, panel.h * base.height);
  const s = Math.min(5, Math.max(1, Math.min((W * (1 - 2 * pad)) / pw, (H * (1 - 2 * pad)) / ph)));
  const x = W / 2 - (px + pw / 2) * s;
  const y = H / 2 - (py + ph / 2) * s;
  return { s, x, y, frame: { left: px * s + x, top: py * s + y, width: pw * s, height: ph * s } };
}

// passo seguinte/anterior; null = virar a página
export function nextPanel(idx, n, dir, showPageFirst) {
  const min = showPageFirst ? -1 : 0;
  const t = idx + dir;
  if (t < min || t > n - 1) return null;
  return t;
}
