import { describe, expect, it } from 'vitest';
import type { MessageHeader } from '@/types/mail';
import { filterHeaders, serverSearchFor } from './filters';

const h = (uid: number, extra: Partial<MessageHeader> = {}): MessageHeader => ({
  uid,
  messageId: `<${uid}@t>`,
  inReplyTo: '',
  references: '',
  from: { name: 'Ana Souza', email: 'ana@empresa.com.br' },
  to: [{ name: '', email: 'eu@exemplo.com' }],
  cc: [],
  subject: `Assunto ${uid}`,
  date: uid,
  seen: true,
  flagged: false,
  answered: false,
  hasAttachments: false,
  size: 10,
  ...extra,
});

describe('filtros rápidos', () => {
  const list = [h(1), h(2, { seen: false }), h(3, { flagged: true }), h(4, { hasAttachments: true, subject: 'Contrato' })];

  it('filtra não lidas, estrela e anexos', () => {
    expect(filterHeaders(list, 'all', '')).toBe(list);
    expect(filterHeaders(list, 'unread', '').map((x) => x.uid)).toEqual([2]);
    expect(filterHeaders(list, 'flagged', '').map((x) => x.uid)).toEqual([3]);
    expect(filterHeaders(list, 'attachments', '').map((x) => x.uid)).toEqual([4]);
  });

  it('combina filtro e busca por texto', () => {
    expect(filterHeaders(list, 'all', 'contrato').map((x) => x.uid)).toEqual([4]);
    expect(filterHeaders(list, 'attachments', 'assunto')).toEqual([]);
    expect(filterHeaders(list, 'all', 'ANA SOUZA')).toHaveLength(4);
  });

  it('pede ao servidor só o que o IMAP sabe buscar', () => {
    expect(serverSearchFor('all', '')).toBeNull();
    expect(serverSearchFor('attachments', '')).toBeNull();
    expect(serverSearchFor('unread', '')).toEqual({ unseen: true });
    expect(serverSearchFor('flagged', ' proposta ')).toEqual({ text: 'proposta', flagged: true });
    expect(serverSearchFor('attachments', 'nota')).toEqual({ text: 'nota' });
  });
});
