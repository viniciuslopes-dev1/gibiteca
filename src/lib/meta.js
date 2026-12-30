// Tira série, número e ano do nome do arquivo.
// Ex.: "Saga 012 (2013) (Digital).cbz" -> { series: "Saga", issue: "12", year: 2013 }
export function parseFileName(name) {
  let base = name.replace(/\.[^.]+$/, '');
  const yearMatch = base.match(/\((19|20)\d{2}\)/);
  const year = yearMatch ? Number(yearMatch[0].slice(1, 5)) : null;
  let clean = base
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let series = clean;
  let issue = null;
  const m = clean.match(/^(.*?)(?:\s*[-#]\s*|\s+)(?:v(?:ol)?\.?\s*\d+\s+)?(?:#|n[ºo°.]?\s*|ed(?:i[çc][ãa]o)?\.?\s*|cap(?:[íi]tulo)?\.?\s*|ch\.?\s*)?(\d{1,4}(?:\.\d+)?)\s*$/i);
  if (m && m[1].trim()) {
    series = m[1].trim().replace(/[-#:]\s*$/, '').trim();
    issue = String(Number(m[2]));
  }
  const title = issue ? `${series} #${issue}` : clean || name;
  return { title, series: series || null, issue, year };
}

export function formatBytes(n) {
  if (!n && n !== 0) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0).replace('.', ',')} ${u[i]}`;
}
