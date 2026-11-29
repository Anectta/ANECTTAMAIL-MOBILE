import { describe, expect, it } from 'vitest';
import type { MailAccount, MessageHeader } from '@/types/mail';
import { buildDraft, buildQuickReply, emptyDraft, replyGoesElsewhere, replyTarget, textToHtml } from './compose';
import { DEFAULT_SIGNATURE } from './signature';

const account: MailAccount = {
  id: 'a1',
  email: 'eu@exemplo.com.br',
  displayName: 'Eu',
  imapHost: 'imap.exemplo.com.br',
  imapPort: 993,
  imapSecurity: 'ssl',
  smtpHost: 'smtp.exemplo.com.br',
  smtpPort: 465,
  smtpSecurity: 'ssl',
};

const header = (extra: Partial<MessageHeader> = {}): MessageHeader => ({
  uid: 10,
  messageId: '<m10@loja.com>',
  inReplyTo: '',
  references: '<m9@loja.com>',
  from: { name: 'Loja Exemplo', email: 'naoresponda@loja.com' },
  to: [{ name: 'Eu', email: 'eu@exemplo.com.br' }],
  cc: [{ name: 'Bia', email: 'bia@exemplo.com.br' }],
  subject: 'Pedido 123',
  date: Date.UTC(2026, 10, 27, 15, 0),
  seen: true,
  flagged: false,
  answered: false,
  hasAttachments: false,
  size: 10,
  ...extra,
});

const body = { uid: 10, text: 'Seu pedido saiu.', html: '', attachments: [] };

describe('respostas', () => {
  it('responde para o Reply-To quando o remetente pede', () => {
    const h = header({ replyTo: [{ name: 'Atendimento', email: 'sac@loja.com' }] });
    expect(replyTarget(h).email).toBe('sac@loja.com');
    expect(replyGoesElsewhere(h)).toBe(true);
    expect(replyTarget(header()).email).toBe('naoresponda@loja.com');
    expect(replyGoesElsewhere(header({ replyTo: [{ name: '', email: 'NAORESPONDA@loja.com' }] }))).toBe(false);
  });

  it('resposta rápida: texto, assinatura, citação e cabeçalhos da conversa', () => {
    const out = buildQuickReply(header({ replyTo: [{ name: '', email: 'sac@loja.com' }] }), body, '  Obrigado! ', DEFAULT_SIGNATURE);
    expect(out.to).toEqual(['sac@loja.com']);
    expect(out.subject).toBe('Re: Pedido 123');
    expect(out.inReplyTo).toBe('<m10@loja.com>');
    expect(out.references).toBe('<m9@loja.com> <m10@loja.com>');
    expect(out.text.startsWith('Obrigado!\n\n-- \nEnviado do meu celular\n\nEm ')).toBe(true);
    expect(out.text).toContain('Loja Exemplo escreveu:\n> Seu pedido saiu.');
    expect(out.html).toContain('<div style="color:#64748b">Enviado do meu celular</div>');
  });

  it('sem assinatura, nada é acrescentado', () => {
    const out = buildQuickReply(header(), body, 'Ok', null);
    expect(out.text.startsWith('Ok\n\nEm ')).toBe(true);
  });

  it('o editor começa com a assinatura e o cursor no lugar certo', () => {
    expect(emptyDraft(DEFAULT_SIGNATURE).body).toBe('\n\n-- \nEnviado do meu celular');
    expect(emptyDraft(null).body).toBe('');
    const d = buildDraft('replyAll', header(), body, account, DEFAULT_SIGNATURE, 'Pode ser amanhã?');
    expect(d.to).toBe('Loja Exemplo <naoresponda@loja.com>');
    expect(d.cc).toBe('Bia <bia@exemplo.com.br>');
    expect(d.body.startsWith('Pode ser amanhã?\n\n-- \nEnviado do meu celular\n\nEm ')).toBe(true);
    expect(d.caret).toBe('Pode ser amanhã?'.length);
    const fwd = buildDraft('forward', header(), body, account, DEFAULT_SIGNATURE);
    expect(fwd.body.startsWith('\n\n-- \nEnviado do meu celular\n\n---------- Mensagem encaminhada')).toBe(true);
  });

  it('HTML: assinatura em cinza até a linha em branco; citação com barra', () => {
    const html = textToHtml('Oi\n\n-- \nAna\nComercial\n\n> citado');
    expect(html).toContain('<div>Oi</div>');
    expect(html).toContain('<div style="color:#64748b">--&nbsp;</div>');
    expect(html).toContain('<div style="color:#64748b">Comercial</div>');
    expect(html).toContain('border-left:3px solid #cbd5e1');
    expect(html).not.toContain('<div style="color:#64748b">&lt;');
  });
});
