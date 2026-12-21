import { naturalCompare } from './natural.js';
import { byReadingOrder } from './order.js';

// HQ anterior e próxima: na ordem de leitura da coleção (atravessa as fases)
// ou, para HQs soltas, na mesma série por número.
export function neighbors(all, comic) {
  let list = null;
  if (comic.collection) list = all.filter((c) => c.collection === comic.collection).sort(byReadingOrder);
  else if (comic.series) list = all.filter((c) => c.series === comic.series && !c.collection).sort((a, b) => naturalCompare(a.issue || a.title, b.issue || b.title));
  const i = list ? list.findIndex((c) => c.id === comic.id) : -1;
  if (i < 0) return { prev: null, next: null };
  return { prev: list[i - 1] || null, next: list[i + 1] || null };
}
