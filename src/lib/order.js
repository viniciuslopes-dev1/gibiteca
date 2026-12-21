import { naturalCompare } from './natural.js';

// Ordem de leitura: coleção -> fase -> posição na fase -> série/número
export function byReadingOrder(a, b) {
  return (a.arc_order ?? 1e9) - (b.arc_order ?? 1e9)
    || naturalCompare(a.arc || '', b.arc || '')
    || (a.reading_order ?? 1e9) - (b.reading_order ?? 1e9)
    || naturalCompare(a.series || a.title, b.series || b.title)
    || naturalCompare(a.issue || '', b.issue || '');
}

export const comicLabel = (c) => c.title;

// Onde a HQ fica: "Coleção › Fase", ou a série quando não está numa coleção
export const comicPlace = (c) => (c.collection ? [c.collection, c.arc].filter(Boolean).join(' › ') : c.series && c.series !== c.title ? c.series : '');
