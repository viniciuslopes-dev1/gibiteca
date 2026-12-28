import { naturalCompare } from './natural.js';
import { byReadingOrder } from './order.js';

export const arcOf = (c) => c.arc || 'Outras';
export const seriesOf = (c) => c.series || c.title;
export const seriesItems = (all, name) => all.filter((c) => seriesOf(c) === name).sort((a, b) => naturalCompare(a.issue || '', b.issue || ''));

// Conjuntos a que uma HQ pertence, para baixar tudo de uma vez: a fase e a série.
// Conjunto de uma HQ só, ou igual ao anterior, não aparece.
export function groupsOf(comic, all) {
  const out = [];
  if (comic.collection) out.push({ kind: 'fase', name: arcOf(comic), items: all.filter((c) => c.collection === comic.collection && arcOf(c) === arcOf(comic)).sort(byReadingOrder) });
  const series = seriesItems(all, seriesOf(comic));
  const phase = new Set(out[0]?.items.map((c) => c.id));
  if (series.length !== phase.size || series.some((c) => !phase.has(c.id))) out.push({ kind: 'série', name: seriesOf(comic), items: series });
  return out.filter((g) => g.items.length > 1);
}
