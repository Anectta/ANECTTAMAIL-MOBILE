import type { MessageHeader, ServerSearch } from '@/types/mail';

/** Filtros rápidos do topo da lista. */
export type QuickFilter = 'all' | 'unread' | 'flagged' | 'attachments';

export const QUICK_FILTERS: ReadonlyArray<{ id: QuickFilter; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: 'unread', label: 'Não lidas' },
  { id: 'flagged', label: 'Com estrela' },
  { id: 'attachments', label: 'Com anexos' },
];

export function matchesQuery(h: MessageHeader, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [h.subject, h.from.name, h.from.email, h.snippet || '', ...h.to.map((t) => `${t.name} ${t.email}`)]
    .join(' ')
    .toLowerCase()
    .includes(q);
}

export function matchesFilter(h: MessageHeader, filter: QuickFilter): boolean {
  switch (filter) {
    case 'unread':
      return !h.seen;
    case 'flagged':
      return h.flagged;
    case 'attachments':
      return h.hasAttachments;
    default:
      return true;
  }
}

/** Mensagens que passam no filtro e na busca (entre as que já estão no aparelho). */
export function filterHeaders(list: MessageHeader[], filter: QuickFilter, query: string): MessageHeader[] {
  if (filter === 'all' && !query.trim()) return list;
  return list.filter((h) => matchesFilter(h, filter) && matchesQuery(h, query));
}

/**
 * O que pedir ao servidor para continuar a busca. O IMAP sabe procurar texto, não lidas e
 * estrela; "com anexo" ele não sabe, então esse filtro fica só no aparelho.
 */
export function serverSearchFor(filter: QuickFilter, query: string): ServerSearch | null {
  const text = query.trim();
  const unseen = filter === 'unread';
  const flagged = filter === 'flagged';
  if (!text && !unseen && !flagged) return null;
  const search: ServerSearch = {};
  if (text) search.text = text;
  if (unseen) search.unseen = true;
  if (flagged) search.flagged = true;
  return search;
}
