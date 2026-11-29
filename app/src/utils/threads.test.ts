import { describe, expect, it } from 'vitest';
import type { MessageHeader } from '@/types/mail';
import { cleanEmailText } from '@/shared/astro/textClean';
import {
  groupConversations,
  hasHtmlQuote,
  mergeThread,
  parseIdList,
  participantsLabel,
  threadSearchIds,
} from './threads';

const DAY = 86_400_000;
const m = (
  uid: number,
  day: number,
  ids: { id: string; reply?: string; refs?: string },
  extra: Partial<MessageHeader> = {}
): MessageHeader => ({
  uid,
  messageId: `<${ids.id}>`,
  inReplyTo: ids.reply ? `<${ids.reply}>` : '',
  references: ids.refs || '',
  from: { name: 'Rafael Moura', email: 'rafael@cliente.com' },
  to: [],
  cc: [],
  subject: 'Re: Proposta',
  date: day * DAY,
  seen: true,
  flagged: false,
  answered: false,
  hasAttachments: false,
  size: 1,
  accountId: 'a',
  folder: 'INBOX',
  ...extra,
});

describe('conversas', () => {
  it('lê listas de identificadores', () => {
    expect(parseIdList('<A@x.com>  <b@y.com>')).toEqual(['a@x.com', 'b@y.com']);
    expect(parseIdList('')).toEqual([]);
    expect(threadSearchIds(m(1, 1, { id: 'r2@c', reply: 'r1@c', refs: '<p1@me> <r1@c>' }))).toEqual(['<p1@me>', '<r1@c>', '<r2@c>']);
  });

  it('junta as respostas, inclusive as que citam um e-mail seu que está em Enviados', () => {
    // Na Entrada: duas respostas do cliente ao seu e-mail <p1@me> (que está em Enviados)
    const list = [
      m(30, 5, { id: 'r2@c', reply: 'p3@me', refs: '<p1@me> <r1@c> <p3@me>' }, { seen: false }),
      m(29, 4, { id: 'fatura@banco' }, { subject: 'Fatura disponível' }),
      m(28, 3, { id: 'r1@c', reply: 'p1@me', refs: '<p1@me>' }, { flagged: true }),
      m(27, 2, { id: 'fatura2@banco' }, { subject: 'Fatura disponível' }),
    ];
    const convs = groupConversations(list);
    expect(convs.map((c) => c.messages.map((x) => x.uid))).toEqual([[30, 28], [29], [27]]);
    expect(convs[0]).toMatchObject({ unread: 1, flagged: true });
    expect(convs[0].latest.uid).toBe(30);
    // Mesmo assunto, sem ligação: continuam separadas
    expect(convs[1].key).not.toBe(convs[2].key);
  });

  it('a chave da conversa não muda quando chega uma resposta nova', () => {
    const a = groupConversations([m(28, 3, { id: 'r1@c', reply: 'p1@me', refs: '<p1@me>' })]);
    const b = groupConversations([
      m(31, 6, { id: 'r3@c', reply: 'r1@c', refs: '<p1@me> <r1@c>' }),
      m(28, 3, { id: 'r1@c', reply: 'p1@me', refs: '<p1@me>' }),
    ]);
    expect(b).toHaveLength(1);
    expect(b[0].key).toBe(a[0].key);
  });

  it('não junta conversas de contas diferentes', () => {
    const list = [
      m(5, 2, { id: 'x@c', refs: '<p1@me>' }, { accountId: 'a' }),
      m(5, 2, { id: 'y@c', refs: '<p1@me>' }, { accountId: 'b' }),
    ];
    expect(groupConversations(list)).toHaveLength(2);
  });

  it('quem participa, com "Você" para as suas contas', () => {
    const msgs = [
      m(3, 3, { id: 'c' }),
      m(2, 2, { id: 'b' }, { from: { name: 'Eu', email: 'Eu@Exemplo.com' } }),
      m(1, 1, { id: 'a' }, { from: { name: 'Ana Lima', email: 'ana@x.com' } }),
    ];
    expect(participantsLabel(msgs, ['eu@exemplo.com'])).toBe('Ana, Você, Rafael');
  });

  it('junta o que veio do servidor com a lista, sem repetir e por data', () => {
    const fromList = [m(30, 5, { id: 'r2@c' }, { seen: false })];
    const found = [
      m(30, 5, { id: 'r2@c' }, { seen: true }),
      m(7, 1, { id: 'p1@me' }, { folder: 'Itens Enviados' }),
    ];
    const merged = mergeThread(found, fromList);
    expect(merged.map((x) => [x.messageId, x.folder, x.seen])).toEqual([
      ['<p1@me>', 'Itens Enviados', true],
      ['<r2@c>', 'INBOX', false],
    ]);
  });

  it('reconhece histórico citado e mostra só o texto novo de cada mensagem', () => {
    expect(hasHtmlQuote('<p>Ok</p><div class="gmail_quote">Em seg...</div>')).toBe(true);
    expect(hasHtmlQuote('<p>Só texto</p>')).toBe(false);
    const text = 'Combinado, aguardo.\n\n-- \nEnviado do meu celular\n\nEm seg., 24/11, Rafael escreveu:\n> Obrigado!';
    expect(cleanEmailText({ body: text })).toBe('Combinado, aguardo.');
  });
});
