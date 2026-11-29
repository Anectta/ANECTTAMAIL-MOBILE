import type { MailAccount, MailAddress, MessageBody, MessageHeader, OutgoingMessage } from '@/types/mail';
import { displayName, formatAddressList, formatFullDate } from './format';
import { escapeHtml, htmlToText } from './html';
import { composeBody, SIGNATURE_SEPARATOR, type MobileSignature } from './signature';

export type ComposeMode = 'new' | 'reply' | 'replyAll' | 'forward';

export interface ComposeDraft {
  mode: ComposeMode;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  inReplyTo?: string;
  references?: string;
  /** Onde o cursor começa no corpo (fim do texto já digitado; 0 = antes da assinatura). */
  caret?: number;
}

/** E-mail novo, já com a assinatura do celular (se ligada) abaixo do espaço para escrever. */
export const emptyDraft = (sig?: MobileSignature | null): ComposeDraft => ({
  mode: 'new',
  to: '',
  cc: '',
  bcc: '',
  subject: '',
  body: composeBody('', sig),
});

function withPrefix(subject: string, prefix: 'Re' | 'Enc'): string {
  const clean = subject.trim();
  const re = prefix === 'Re' ? /^(re|res|resp)\s*:/i : /^(enc|fw|fwd)\s*:/i;
  return re.test(clean) ? clean : `${prefix}: ${clean || '(sem assunto)'}`;
}

function bodyText(body: MessageBody | null, header: MessageHeader): string {
  if (body?.text?.trim()) return body.text.trim();
  if (body?.html?.trim()) return htmlToText(body.html);
  return header.snippet || '';
}

const quote = (text: string) =>
  text
    .split('\n')
    .map((l) => `> ${l}`)
    .join('\n');

/** Para quem vai a resposta: o endereço de resposta (Reply-To) pedido pelo remetente, ou ele mesmo. */
export function replyTarget(header: MessageHeader): MailAddress {
  return (header.replyTo || []).find((a) => a.email?.trim()) || header.from;
}

/** A resposta vai para um endereço diferente de quem enviou (vale mostrar para a pessoa). */
export function replyGoesElsewhere(header: MessageHeader): boolean {
  const target = replyTarget(header).email.trim().toLowerCase();
  return Boolean(target) && target !== header.from.email.trim().toLowerCase();
}

function threadReferences(header: MessageHeader): string {
  return [header.references, header.messageId].filter(Boolean).join(' ').trim();
}

function quotedOriginal(header: MessageHeader, body: MessageBody | null): string {
  return `\n\nEm ${formatFullDate(header.date)}, ${displayName(header.from)} escreveu:\n${quote(bodyText(body, header))}`;
}

function forwardedOriginal(header: MessageHeader, body: MessageBody | null): string {
  return [
    '',
    '',
    '---------- Mensagem encaminhada ----------',
    `De: ${formatAddressList([header.from])}`,
    `Data: ${formatFullDate(header.date)}`,
    `Assunto: ${header.subject}`,
    `Para: ${formatAddressList(header.to)}`,
    '',
    bodyText(body, header),
  ].join('\n');
}

/**
 * Monta resposta, responder a todos ou encaminhar a partir da mensagem aberta.
 * `lead` é um texto já escrito (ex.: vindo da resposta rápida).
 */
export function buildDraft(
  mode: Exclude<ComposeMode, 'new'>,
  header: MessageHeader,
  body: MessageBody | null,
  account: MailAccount,
  sig?: MobileSignature | null,
  lead = ''
): ComposeDraft {
  if (mode === 'forward') {
    return {
      mode,
      to: '',
      cc: '',
      bcc: '',
      subject: withPrefix(header.subject, 'Enc'),
      body: composeBody(lead, sig, forwardedOriginal(header, body)),
      caret: lead.length,
    };
  }

  const me = account.email.toLowerCase();
  const target = replyTarget(header);
  let cc = '';
  if (mode === 'replyAll') {
    const others = [...header.to, ...header.cc].filter(
      (a) => a.email && a.email.toLowerCase() !== me && a.email.toLowerCase() !== target.email.toLowerCase()
    );
    cc = formatAddressList(others);
  }
  const references = threadReferences(header);
  return {
    mode,
    to: formatAddressList([target]),
    cc,
    bcc: '',
    subject: withPrefix(header.subject, 'Re'),
    body: composeBody(lead, sig, quotedOriginal(header, body)),
    inReplyTo: header.messageId || undefined,
    references: references || undefined,
    caret: lead.length,
  };
}

/** Resposta rápida (campo no rodapé da leitura): texto + assinatura + mensagem citada. */
export function buildQuickReply(
  header: MessageHeader,
  body: MessageBody | null,
  text: string,
  sig?: MobileSignature | null
): OutgoingMessage {
  const full = composeBody(text.trim(), sig, quotedOriginal(header, body));
  const references = threadReferences(header);
  return {
    to: [replyTarget(header).email.trim()],
    subject: withPrefix(header.subject, 'Re'),
    text: full,
    html: textToHtml(full),
    inReplyTo: header.messageId || undefined,
    references: references || undefined,
  };
}

/** Texto simples → HTML leve: parágrafos, citações (">") e a assinatura em cinza. */
export function textToHtml(text: string): string {
  let inSignature = false;
  return text
    .split('\n')
    .map((line) => {
      if (line === SIGNATURE_SEPARATOR) {
        inSignature = true;
        return '<div style="color:#64748b">--&nbsp;</div>';
      }
      // A assinatura termina na primeira linha em branco (depois dela vem a mensagem citada)
      if (inSignature && !line.trim()) inSignature = false;
      if (line.startsWith('>')) {
        return `<div style="border-left:3px solid #cbd5e1;padding-left:8px;color:#475569">${
          escapeHtml(line.replace(/^>\s?/, '')) || '&nbsp;'
        }</div>`;
      }
      const content = escapeHtml(line) || '<br>';
      return inSignature ? `<div style="color:#64748b">${content}</div>` : `<div>${content}</div>`;
    })
    .join('');
}
