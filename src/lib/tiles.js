// Contas da ampliação por pedaços (sem DOM, sem IA).

// Divide [0, n) em pedaços de até `max`, com `pad` pixels de vizinhança de cada
// lado para a emenda não aparecer. Devolve {a, b} (miolo) e {pa, pb} (com vizinhança).
export function spans(n, max = 224, pad = 12) {
  const k = Math.ceil(n / max), out = [];
  for (let i = 0; i < k; i++) {
    const a = Math.round((n * i) / k), b = Math.round((n * (i + 1)) / k);
    out.push({ a, b, pa: Math.max(0, a - pad), pb: Math.min(n, b + pad) });
  }
  return out;
}

// recorte RGBA -> tensor RGB 0..1 em planos (NCHW)
export function toPlanes(rgba, W, tx, ty) {
  const w = tx.pb - tx.pa, h = ty.pb - ty.pa, n = w * h;
  const out = new Float32Array(3 * n);
  for (let y = 0; y < h; y++) {
    let j = ((ty.pa + y) * W + tx.pa) * 4;
    for (let o = y * w, e = o + w; o < e; o++, j += 4) {
      out[o] = rgba[j] / 255; out[n + o] = rgba[j + 1] / 255; out[2 * n + o] = rgba[j + 2] / 255;
    }
  }
  return { data: out, w, h };
}

// Copia o miolo da saída (4x) para a imagem final (k = 2 ou 4), tirando a média.
export function pasteTile(planes, dst, dstW, tx, ty, k) {
  const pw = (tx.pb - tx.pa) * 4, n = pw * (ty.pb - ty.pa) * 4;
  const q = 4 / k, area = q * q;
  for (let y = ty.a * k; y < ty.b * k; y++) {
    const sy = (y - ty.pa * k) * q;
    for (let x = tx.a * k; x < tx.b * k; x++) {
      const sx = (x - tx.pa * k) * q, d = (y * dstW + x) * 4;
      for (let c = 0; c < 3; c++) {
        let v = 0;
        for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) v += Math.min(1, Math.max(0, planes[c * n + (sy + j) * pw + sx + i]));
        dst[d + c] = (v / area) * 255; // Uint8ClampedArray arredonda
      }
      dst[d + 3] = 255;
    }
  }
}

// A versão ampliada tem que ter o mesmo tom médio do original em cada cor
// (pega saída preta, lixo ou NaN de uma placa de vídeo com defeito).
export function sameTone(input, output) {
  const n = input.length / 3, m = output.length / 3;
  for (let c = 0; c < 3; c++) {
    let a = 0, b = 0;
    for (let i = c * n; i < (c + 1) * n; i++) a += input[i];
    for (let i = c * m; i < (c + 1) * m; i++) b += output[i];
    if (!(Math.abs(a / n - b / m) < 0.06)) return false;
  }
  return true;
}
