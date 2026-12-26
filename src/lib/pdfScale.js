// Em que largura (px) desenhar uma página de PDF.
//
// Quase toda HQ em PDF é uma foto por página. Desenhar no tamanho exato dessa
// foto não perde nem inventa pixel: antes toda página saía com a mesma largura,
// e as páginas duplas (2880 px) e os scans grandes encolhiam.
//
// pageW, pageH: tamanho da página no PDF
// image:    {w, h} da maior foto da página, ou null
// screenW:  largura padrão, usada quando a página não é uma foto só
// drawn:    a página também tem texto ou desenho vetorial (fica melhor em mais resolução)
export const MAX_PIXELS = 9_000_000; // memória do iPhone: ~36 MB por página aberta

export function pdfRenderWidth({ pageW, pageH, image, screenW, drawn = false }) {
  const ratio = pageH / pageW;
  const fullPage = image && Math.abs(image.h / image.w / ratio - 1) < 0.03;
  let w = screenW;
  if (fullPage) w = drawn ? Math.max(image.w, screenW) : image.w;
  return Math.max(1, Math.floor(Math.min(w, Math.sqrt(MAX_PIXELS / ratio))));
}

// Lê a lista de comandos da página (pdf.js): a maior foto e se há texto/desenho.
export function pageContent({ fnArray, argsArray }, OPS) {
  let image = null, drawn = false;
  fnArray.forEach((fn, i) => {
    if (fn === OPS.paintImageXObject) {
      const [, w, h] = argsArray[i];
      if (w > 0 && h > 0 && (!image || w * h > image.w * image.h)) image = { w, h };
    } else if (fn === OPS.showText || fn === OPS.constructPath) drawn = true;
  });
  return { image, drawn };
}
