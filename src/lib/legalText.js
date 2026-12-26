// Leitor mínimo do Markdown dos textos legais (src/legal/*.md): títulos, parágrafos, listas,
// tabelas, negrito e links. Devolve blocos simples; quem desenha é o LegalPage.
import { EMPRESA, ROTULOS } from '../legal/empresa.js';

// {{campo}} vira o dado do fornecedor ou um trecho { falta } que a página destaca
export function inline(text, empresa = EMPRESA) {
  const out = [];
  const re = /\{\{(\w+)\}\}|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push({ t: text.slice(last, m.index) });
    if (m[1]) out.push(empresa[m[1]] ? { t: empresa[m[1]] } : { falta: ROTULOS[m[1]] || m[1] });
    else if (m[2]) out.push({ b: m[2] });
    else out.push({ a: m[3], href: m[4] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: text.slice(last) });
  return out;
}

const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function parse(md) {
  const blocks = [];
  for (const chunk of md.trim().split(/\n\s*\n/)) {
    const lines = chunk.split('\n');
    const h = lines[0].match(/^(#{1,3}) (.+)/);
    if (h) blocks.push({ type: 'h', level: h[1].length, text: h[2] });
    else if (lines[0].startsWith('|')) blocks.push({ type: 'table', head: cells(lines[0]), rows: lines.slice(2).map(cells) });
    else if (/^- /.test(lines[0])) blocks.push({ type: 'ul', items: lines.map((l) => l.replace(/^- /, '')) });
    else if (/^\d+\. /.test(lines[0])) blocks.push({ type: 'ol', items: lines.map((l) => l.replace(/^\d+\. /, '')) });
    else blocks.push({ type: 'p', text: lines.join(' ') });
  }
  return blocks;
}

export const dadosFaltando = (empresa = EMPRESA) => Object.keys(ROTULOS).filter((k) => !empresa[k]);
