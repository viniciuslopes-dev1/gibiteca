// Entrega um arquivo para a pessoa guardar. No iPhone instalado, a folha de compartilhar é o
// caminho para "Salvar em Arquivos"; nos demais, o download comum.
export async function saveFile(blob, name) {
  const safe = name.replace(/[\\/:*?"<>|]+/g, '-');
  const file = new File([blob], safe, { type: blob.type || 'application/octet-stream' });
  if (matchMedia('(display-mode: standalone)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (e) { if (e.name === 'AbortError') return; /* sem permissão para compartilhar: baixa */ }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: safe });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
