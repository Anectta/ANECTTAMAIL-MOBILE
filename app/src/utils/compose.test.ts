import { describe, expect, it } from 'vitest';
import type { MailAccount, MessageBody, MessageHeader } from '@/types/mail';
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

const body: MessageBody = { uid: 10, text: 'Seu pedido saiu.', html: '', attachments: [] };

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
});

describe('editor', () => {
  it('e-mail novo começa com a assinatura e o cursor na primeira linha', () => {
    expect(emptyDraft(DEFAULT_SIGNATURE)).toMatchObject({ body: '\n\n-- \nEnviado do meu celular', caretLine: 0 });
    expect(emptyDraft(null).body).toBe('');
  });

  it('responder: texto já digitado + assinatura no editor; a mensagem original vai à parte', () => {
    const d = buildDraft('replyAll', header(), body, account, { sig: DEFAULT_SIGNATURE, lead: 'Pode ser\namanhã?' });
    expect(d.to).toBe('Loja Exemplo <naoresponda@loja.com>');
    expect(d.cc).toBe('Bia <bia@exemplo.com.br>');
    expect(d.body).toBe('Pode ser\namanhã?\n\n-- \nEnviado do meu celular');
    expect(d.caretLine).toBe(1);
    expect(d.quote?.kind).toBe('reply');
    expect(d.quote?.intro).toMatch(/^Em .+, Loja Exemplo escreveu:$/);
    expect(d.quote?.text).toBe('Seu pedido saiu.');
    expect(d.inReplyTo).toBe('<m10@loja.com>');
  });

  it('encaminhar leva os anexos do e-mail original (baixados só na hora de enviar)', () => {
    const withFiles: MessageBody = {
      ...body,
      attachments: [
        { partId: '2', name: 'nota.pdf', contentType: 'application/pdf', size: 1200, inline: false },
        { partId: '3', name: 'logo.png', contentType: 'image/png', size: 80, inline: true },
      ],
    };
    const d = buildDraft('forward', header(), withFiles, account, { sig: DEFAULT_SIGNATURE, folder: 'INBOX' });
    expect(d.subject).toBe('Enc: Pedido 123');
    expect(d.to).toBe('');
    expect(d.quote?.kind).toBe('forward');
    expect(d.quote?.intro.startsWith('---------- Mensagem encaminhada ----------\nDe: Loja Exemplo')).toBe(true);
    expect(d.attachments).toEqual([
      { id: 'orig-2', name: 'nota.pdf', size: 1200, contentType: 'application/pdf', source: { folder: 'INBOX', uid: 10, partId: '2' } },
    ]);
    expect(buildDraft('forward', header(), withFiles, account).attachments).toEqual([]);
  });

  it('HTML: assinatura em cinza até a linha em branco; citação com barra', () => {
    const html = textToHtml('Oi\n\n-- \nAna\nComercial\n\n> citado');
    expect(html).toContain('<div>Oi</div>');
    expect(html).toContain('<div style="color:#64748b">--&nbsp;</div>');
    expect(html).toContain('<div style="color:#64748b">Comercial</div>');
    expect(html).toContain('border-left:3px solid #cbd5e1');
  });
});
