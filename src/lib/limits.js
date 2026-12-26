// Limites ao abrir um arquivo de HQ. Protegem de arquivos feitos para travar o aparelho
// (ex.: um ZIP pequeno que vira dezenas de GB ao abrir).
export const LIMITS = {
  pages: 5000,
  pageBytes: 150 * 1024 * 1024,        // uma página, já descompactada
  totalBytes: 6 * 1024 * 1024 * 1024,  // o arquivo inteiro, já descompactado
};

// entries: [{ size }] com o tamanho descompactado que o próprio arquivo declara
export function checkEntries(entries, limits = LIMITS) {
  if (entries.length > limits.pages) throw new UnsafeFileError('páginas demais');
  let total = 0;
  for (const { size } of entries) {
    const n = Number(size) || 0;
    if (n > limits.pageBytes) throw new UnsafeFileError('uma página é grande demais');
    total += n;
  }
  if (total > limits.totalBytes) throw new UnsafeFileError('o conteúdo é grande demais');
}

export class UnsafeFileError extends Error {
  constructor(why) {
    super(`Este arquivo não pode ser aberto: ${why}.`);
    this.name = 'UnsafeFileError';
  }
}
