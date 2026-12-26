// Contas da ampliação por pedaços (sem DOM, sem IA). Imagens em RGBA, 1 byte por cor.

// Divide [0, n) em pedaços de até `max`, com `pad` pixels de vizinhança de cada
// lado para a emenda não aparecer. Devolve {a, b} (miolo) e {pa, pb} (com vizinhança).
export function spans(n, max = 128, pad = 12) {
  const k = Math.ceil(n / max), out = [];
  for (let i = 0; i < k; i++) {
    const a = Math.round((n * i) / k), b = Math.round((n * (i + 1)) / k);
    out.push({ a, b, pa: Math.max(0, a - pad), pb: Math.min(n, b + pad) });
  }
  return out;
}

// recorta o pedaço (com a vizinhança) da imagem de largura W
export function cutTile(rgba, W, tx, ty) {
  const w = tx.pb - tx.pa, h = ty.pb - ty.pa, data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const j = ((ty.pa + y) * W + tx.pa) * 4;
    data.set(rgba.subarray(j, j + w * 4), y * w * 4);
  }
  return { data, w, h };
}

// cola o miolo do pedaço ampliado k vezes na imagem final
export function pasteTile(tile, dst, dstW, tx, ty, k) {
  const pw = (tx.pb - tx.pa) * k, from = (tx.a - tx.pa) * k, len = (tx.b - tx.a) * k;
  for (let y = ty.a * k; y < ty.b * k; y++) {
    const j = ((y - ty.pa * k) * pw + from) * 4;
    dst.set(tile.subarray(j, j + len * 4), (y * dstW + tx.a * k) * 4);
  }
}

// A versão ampliada tem que ter o mesmo tom médio do original em cada cor
// (pega saída preta ou lixo de uma placa de vídeo com defeito).
export function sameTone(input, output) {
  const mean = (d, c) => { let s = 0; for (let i = c; i < d.length; i += 4) s += d[i]; return s / (d.length / 4); };
  return [0, 1, 2].every((c) => Math.abs(mean(input, c) - mean(output, c)) < 15);
}
