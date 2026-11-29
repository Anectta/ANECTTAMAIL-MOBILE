import type { MessageHeader } from '@/types/mail';

/**
 * Regras da lista de e-mails com uma ou várias fontes (conta + pasta), como na Caixa
 * unificada. O UID só é único dentro de uma pasta de uma conta: por isso cada mensagem é
 * identificada por conta + pasta + UID.
 */

export type SortMode = 'uid' | 'date';

/** Situação de cada fonte (conta + pasta) na lista. */
export interface SourceState {
  hasMore: boolean;
  /** Menor UID já carregado (para "carregar mais"). */
  oldestUid: number;
  /** Data da mensagem mais antiga já carregada. */
  oldestDate: number;
}

export const sourceKey = (accountId: string, folder: string) => `${accountId}|${folder}`;

/** Identidade da mensagem na lista (conta + pasta + UID). */
export function msgKey(h: Pick<MessageHeader, 'uid' | 'accountId' | 'folder'>): string {
  return `${h.accountId || ''}|${h.folder || ''}|${h.uid}`;
}

/** Marca as mensagens com a conta e a pasta de onde vieram. */
export function tagHeaders(list: MessageHeader[], accountId: string, folder: string): MessageHeader[] {
  return list.map((h) => (h.accountId === accountId && h.folder === folder ? h : { ...h, accountId, folder }));
}

/**
 * Ordem da lista: numa pasta só, a do servidor (UID, do mais novo ao mais antigo); juntando
 * contas, pela data (UIDs de contas diferentes não se comparam).
 */
export function sortHeaders(list: MessageHeader[], mode: SortMode): MessageHeader[] {
  const out = [...list];
  if (mode === 'uid') out.sort((a, b) => b.uid - a.uid);
  else out.sort((a, b) => b.date - a.date || b.uid - a.uid);
  return out;
}

/** Junta mensagens à lista, sem repetir (a que chega substitui a que já estava). */
export function mergeByKey(list: MessageHeader[], extra: MessageHeader[], mode: SortMode): MessageHeader[] {
  const incoming = new Map(extra.map((h) => [msgKey(h), h]));
  const kept = list.filter((h) => !incoming.has(msgKey(h)));
  return sortHeaders([...kept, ...incoming.values()], mode);
}

/** Estado de uma fonte a partir das mensagens dela que já estão na lista. */
export function describeSource(items: MessageHeader[], hasMore: boolean): SourceState {
  let oldestUid = 0;
  let oldestDate = 0;
  for (const h of items) {
    if (!oldestUid || h.uid < oldestUid) oldestUid = h.uid;
    if (!oldestDate || h.date < oldestDate) oldestDate = h.date;
  }
  return { hasMore, oldestUid, oldestDate };
}

/**
 * Juntando contas, só aparece o que está garantido em ordem: até a data mais recente entre
 * as mensagens mais antigas das contas que ainda têm o que carregar. Sem esse corte, um
 * e-mail antigo de uma conta apareceria antes de e-mails mais novos de outra que ainda não
 * carregaram. Com uma fonte só (ou nada mais a carregar), não há corte.
 */
export function unifiedCutoff(states: SourceState[]): number | null {
  if (states.length < 2) return null;
  let cutoff: number | null = null;
  for (const s of states) {
    if (!s.hasMore || !s.oldestDate) continue;
    if (cutoff === null || s.oldestDate > cutoff) cutoff = s.oldestDate;
  }
  return cutoff;
}

export function applyCutoff(list: MessageHeader[], cutoff: number | null): MessageHeader[] {
  return cutoff === null ? list : list.filter((h) => h.date >= cutoff);
}

/** Qual fonte carregar a seguir: a que segura o corte (a mais antiga dela é a mais recente). */
export function nextSourceToLoad(states: Record<string, SourceState>): string | null {
  let best: string | null = null;
  let bestDate = -1;
  for (const [key, s] of Object.entries(states)) {
    if (!s.hasMore || !s.oldestUid) continue;
    if (s.oldestDate > bestDate) {
      best = key;
      bestDate = s.oldestDate;
    }
  }
  return best;
}

export interface SourceGroup {
  accountId: string;
  folder: string;
  items: MessageHeader[];
}

/** Separa as mensagens por conta + pasta (cada ação vai para o servidor certo). */
export function groupBySource(list: MessageHeader[]): SourceGroup[] {
  const map = new Map<string, SourceGroup>();
  for (const h of list) {
    const accountId = h.accountId || '';
    const folder = h.folder || '';
    const key = sourceKey(accountId, folder);
    let g = map.get(key);
    if (!g) {
      g = { accountId, folder, items: [] };
      map.set(key, g);
    }
    g.items.push(h);
  }
  return [...map.values()];
}

/** Cores que identificam cada conta na Caixa unificada (diferentes das cores dos remetentes). */
export const ACCOUNT_COLORS = ['#38bdf8', '#f59e0b', '#a78bfa', '#34d399', '#f472b6', '#fb923c'];

export function accountColor(index: number): string {
  return ACCOUNT_COLORS[((index % ACCOUNT_COLORS.length) + ACCOUNT_COLORS.length) % ACCOUNT_COLORS.length];
}
