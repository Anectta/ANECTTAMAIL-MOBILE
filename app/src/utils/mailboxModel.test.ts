import { describe, expect, it } from 'vitest';
import type { MessageHeader } from '@/types/mail';
import {
  accountColor,
  applyCutoff,
  describeSource,
  groupBySource,
  mergeByKey,
  msgKey,
  nextSourceToLoad,
  sortHeaders,
  tagHeaders,
  unifiedCutoff,
} from './mailboxModel';

const DAY = 86_400_000;
const h = (uid: number, day: number, accountId = 'a', folder = 'INBOX'): MessageHeader => ({
  uid,
  messageId: `<${accountId}${uid}@t>`,
  inReplyTo: '',
  references: '',
  from: { name: '', email: 'x@y.com' },
  to: [],
  cc: [],
  subject: `${accountId}${uid}`,
  date: day * DAY,
  seen: false,
  flagged: false,
  answered: false,
  hasAttachments: false,
  size: 1,
  accountId,
  folder,
});

describe('lista com várias contas', () => {
  it('o mesmo UID em contas diferentes são mensagens diferentes', () => {
    expect(msgKey(h(5, 1, 'a'))).not.toBe(msgKey(h(5, 1, 'b')));
    const merged = mergeByKey([h(5, 1, 'a')], [h(5, 2, 'b'), h(5, 3, 'a')], 'date');
    expect(merged.map((m) => m.subject)).toEqual(['a5', 'b5']);
    expect(merged[0].date).toBe(3 * DAY); // a nova versão substitui a anterior
  });

  it('marca conta e pasta, e ordena por data ao juntar contas', () => {
    const tagged = tagHeaders([{ ...h(1, 1), accountId: undefined, folder: undefined }], 'b', 'INBOX');
    expect(tagged[0]).toMatchObject({ accountId: 'b', folder: 'INBOX' });
    expect(sortHeaders([h(9, 1, 'a'), h(2, 5, 'b')], 'date').map((m) => m.subject)).toEqual(['b2', 'a9']);
    expect(sortHeaders([h(2, 5), h(9, 1)], 'uid').map((m) => m.uid)).toEqual([9, 2]);
  });

  it('corte: não mostra o que pode estar fora de ordem até a outra conta carregar', () => {
    // Conta A: carregou até o dia 10 (e tem mais); conta B: carregou até o dia 2 (e tem mais)
    const a = describeSource([h(30, 12, 'a'), h(29, 10, 'a')], true);
    const b = describeSource([h(8, 11, 'b'), h(7, 2, 'b')], true);
    expect(a).toEqual({ hasMore: true, oldestUid: 29, oldestDate: 10 * DAY });
    const cutoff = unifiedCutoff([a, b]);
    expect(cutoff).toBe(10 * DAY);
    const all = [h(30, 12, 'a'), h(29, 10, 'a'), h(8, 11, 'b'), h(7, 2, 'b')];
    expect(applyCutoff(all, cutoff).map((m) => m.subject)).toEqual(['a30', 'a29', 'b8']);
    // A próxima a carregar é a conta que segura o corte
    expect(nextSourceToLoad({ 'a|INBOX': a, 'b|INBOX': b })).toBe('a|INBOX');
  });

  it('sem corte com uma conta só ou quando nada mais falta carregar', () => {
    expect(unifiedCutoff([describeSource([h(1, 1)], true)])).toBeNull();
    expect(unifiedCutoff([describeSource([h(1, 1)], false), describeSource([h(1, 5, 'b')], false)])).toBeNull();
    expect(nextSourceToLoad({ 'a|INBOX': describeSource([h(1, 1)], false) })).toBeNull();
  });

  it('agrupa por conta e pasta para cada ação ir ao servidor certo', () => {
    const groups = groupBySource([h(1, 1, 'a'), h(2, 1, 'b'), h(3, 1, 'a'), h(4, 1, 'a', 'Arquivo')]);
    expect(groups.map((g) => [g.accountId, g.folder, g.items.map((m) => m.uid)])).toEqual([
      ['a', 'INBOX', [1, 3]],
      ['b', 'INBOX', [2]],
      ['a', 'Arquivo', [4]],
    ]);
  });

  it('cor de cada conta', () => {
    expect(accountColor(0)).toBe('#38bdf8');
    expect(accountColor(6)).toBe(accountColor(0));
  });
});
