import type { MessageHeader } from '@/types/mail';
import { msgKey } from './mailboxModel';

/**
 * Conversas: mensagens ligadas pelos cabeçalhos de resposta (Message-ID, In-Reply-To e
 * References), sempre dentro da mesma conta. Não junta pelo assunto (e-mails diferentes com
 * o mesmo assunto, como "Fatura disponível", continuam separados).
 */

const normId = (id: string) => id.trim().replace(/^<|>$/g, '').trim().toLowerCase();

/** "<a@x> <b@y>" → ["a@x", "b@y"] (para comparar: sem < >, em minúsculas). */
export function parseIdList(value: string | null | undefined): string[] {
  const v = value || '';
  const tokens = v.match(/<[^<>\s]+>/g) || v.split(/\s+/);
  return tokens.map(normId).filter((x) => x.length > 0);
}

/** Os identificadores como vieram no e-mail ("<a@x>"), para buscar no servidor. */
export function rawIdList(value: string | null | undefined): string[] {
  return (value || '').match(/<[^<>\s]+>/g) || [];
}

/** Identificadores para achar a conversa de uma mensagem no servidor (ela e as que ela cita). */
export function threadSearchIds(h: Pick<MessageHeader, 'messageId' | 'inReplyTo' | 'references'>): string[] {
  const out: string[] = [];
  for (const id of [...rawIdList(h.references), ...rawIdList(h.inReplyTo), ...rawIdList(h.messageId)]) {
    if (!out.includes(id)) out.push(id);
  }
  if (out.length === 0 && h.messageId.trim()) out.push(h.messageId.trim());
  return out;
}

export interface Conversation {
  /** Identidade estável da conversa na lista. */
  key: string;
  /** Na ordem da lista: a primeira é a mais nova. */
  messages: MessageHeader[];
  latest: MessageHeader;
  unread: number;
  flagged: boolean;
  hasAttachments: boolean;
}

/** Cada mensagem sozinha (quando o agrupamento está desligado). */
export function singleConversation(h: MessageHeader): Conversation {
  return { key: msgKey(h), messages: [h], latest: h, unread: h.seen ? 0 : 1, flagged: h.flagged, hasAttachments: h.hasAttachments };
}

/** Junta a lista em conversas, mantendo a ordem dela (a conversa fica onde está sua mensagem mais nova). */
export function groupConversations(list: MessageHeader[]): Conversation[] {
  const parent = list.map((_, i) => i);
  const find = (i: number): number => {
    let x = i;
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };
  const scoped = (h: MessageHeader, id: string) => `${h.accountId || ''}|${id}`;

  // Message-ID → mensagem
  const byId = new Map<string, number>();
  list.forEach((h, i) => {
    const id = normId(h.messageId || '');
    if (!id) return;
    const key = scoped(h, id);
    const other = byId.get(key);
    if (other === undefined) byId.set(key, i);
    else union(i, other);
  });
  // Quem cita quem; e quem cita a mesma mensagem (ex.: duas respostas a um e-mail seu que
  // está em Enviados, fora desta lista)
  const byRef = new Map<string, number>();
  list.forEach((h, i) => {
    for (const ref of [...parseIdList(h.references), ...parseIdList(h.inReplyTo)]) {
      const key = scoped(h, ref);
      const target = byId.get(key);
      if (target !== undefined) union(i, target);
      const first = byRef.get(key);
      if (first === undefined) byRef.set(key, i);
      else union(i, first);
    }
  });

  const groups = new Map<number, number[]>();
  list.forEach((_, i) => {
    const r = find(i);
    const g = groups.get(r);
    if (g) g.push(i);
    else groups.set(r, [i]);
  });

  return [...groups.keys()]
    .sort((a, b) => a - b)
    .map((root) => {
      const messages = (groups.get(root) as number[]).map((i) => list[i]);
      const latest = messages[0];
      // Chave estável: a raiz da conversa (primeiro identificador do References)
      const roots = messages.map(
        (m) => parseIdList(m.references)[0] || parseIdList(m.inReplyTo)[0] || normId(m.messageId || '')
      );
      const rootId = roots.filter(Boolean).sort()[0];
      return {
        key: rootId ? `${latest.accountId || ''}|conversa|${rootId}` : msgKey(latest),
        messages,
        latest,
        unread: messages.filter((m) => !m.seen).length,
        flagged: messages.some((m) => m.flagged),
        hasAttachments: messages.some((m) => m.hasAttachments),
      };
    });
}

/** "Rafael, Você" — quem participa (do primeiro ao último), com "Você" para as suas contas. */
export function participantsLabel(messages: MessageHeader[], myEmails: string[], max = 3): string {
  const mine = new Set(myEmails.map((e) => e.trim().toLowerCase()));
  const names: string[] = [];
  for (const m of [...messages].reverse()) {
    const email = (m.from.email || '').trim().toLowerCase();
    const name = mine.has(email) ? 'Você' : (m.from.name || '').trim().split(/\s+/)[0] || email.split('@')[0] || '?';
    if (!names.includes(name)) names.push(name);
  }
  return names.length > max ? `${names.slice(0, max).join(', ')}…` : names.join(', ');
}

/**
 * Junta as mensagens da conversa achadas no servidor com as que já estão na lista (as da lista
 * têm prioridade: já trazem lida/estrela atualizadas), sem repetir a mesma mensagem.
 */
export function mergeThread(found: MessageHeader[], fromList: MessageHeader[]): MessageHeader[] {
  const out: MessageHeader[] = [];
  const seen = new Set<string>();
  for (const m of [...fromList, ...found]) {
    const id = normId(m.messageId || '') || msgKey(m);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(m);
  }
  return out.sort((a, b) => a.date - b.date || a.uid - b.uid);
}

export const sameMessage = (a: MessageHeader, b: MessageHeader) =>
  msgKey(a) === msgKey(b) || (Boolean(normId(a.messageId || '')) && normId(a.messageId || '') === normId(b.messageId || ''));

/** O HTML tem histórico citado (resposta do Gmail, Outlook, Apple...)? */
export function hasHtmlQuote(html: string): boolean {
  return [
    /<div[^>]*class=["'][^"']*\bgmail_quote\b/i,
    /<blockquote\b/i,
    /<div[^>]*id=["']?(divRplyFwdMsg|appendonsend|mail-editor-reference-message-container)\b/i,
    /<div[^>]*class=["'][^"']*\b(moz-cite-prefix|yahoo_quoted|protonmail_quote|zmail_extra)\b/i,
    /<hr[^>]*id=["']?stopSpelling/i,
  ].some((re) => re.test(html || ''));
}

/** CSS que esconde o histórico citado dentro do quadro do e-mail (com opção de mostrar). */
export const HIDE_QUOTES_CSS = `
  <style>
    .gmail_quote, .gmail_attr, blockquote, #divRplyFwdMsg, #divRplyFwdMsg ~ *, #appendonsend, #appendonsend ~ *,
    #mail-editor-reference-message-container, .moz-cite-prefix, .moz-cite-prefix ~ *, .yahoo_quoted,
    .protonmail_quote, .zmail_extra, hr#stopSpelling, hr#stopSpelling ~ * { display: none !important; }
  </style>`;
