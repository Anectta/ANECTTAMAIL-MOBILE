import type { MailAccount, MailAddress, MessageBody, MessageHeader, OutgoingMessage } from '@/types/mail';
import { displayName, formatAddressList, formatFullDate } from './format';
import { escapeHtml, htmlToText, sanitizeForwardHtml } from './html';
import type { QuoteBlock } from './richText';
import { composeBody, SIGNATURE_SEPARATOR, type MobileSignature } from './signature';

export type ComposeMode = 'new' | 'reply' | 'replyAll' | 'forward';

/** Anexo de um e-mail que está sendo escrito. */
export interface DraftAttachment {
  id: string;
  name: string;
  size: number;
  contentType: string;
  /** Arquivo já na área privada do app (escolhido no celular). */
  path?: string;
  /** Anexo do e-mail original (encaminhar): é baixado na hora de enviar. */
  source?: { folder: string; uid: number; partId: string };
}

export interface ComposeDraft {
  mode: ComposeMode;
  /** Conta que envia (nas respostas, a que recebeu o e-mail). */
  accountId?: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  /** Texto inicial do editor: o que já foi escrito + a assinatura do celular. */
  body: string;
  /** Mensagem original (resposta ou encaminhamento), que vai no fim do e-mail. */
  quote?: QuoteBlock;
  attachments?: DraftAttachment[];
  inReplyTo?: string;
  references?: string;
  /** Linha do editor onde o cursor começa (fim do texto já digitado; 0 = primeira linha). */
  caretLine?: number;
}

/** E-mail novo, já com a assinatura do celular (se ligada) abaixo do espaço para escrever. */
export const emptyDraft = (sig?: MobileSignature | null): ComposeDraft => ({
  mode: 'new',
  to: '',
  cc: '',
  bcc: '',
  subject: '',
  body: composeBody('', sig),
  caretLine: 0,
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

const replyIntro = (header: MessageHeader) => `Em ${formatFullDate(header.date)}, ${displayName(header.from)} escreveu:`;

function quotedOriginal(header: MessageHeader, body: MessageBody | null): string {
  return `\n\n${replyIntro(header)}\n${quote(bodyText(body, header))}`;
}

function forwardIntro(header: MessageHeader): string {
  return [
    '---------- Mensagem encaminhada ----------',
    `De: ${formatAddressList([header.from])}`,
    `Data: ${formatFullDate(header.date)}`,
    `Assunto: ${header.subject}`,
    `Para: ${formatAddressList(header.to)}`,
  ].join('\n');
}

export interface DraftOptions {
  /** Assinatura do celular da conta. */
  sig?: MobileSignature | null;
  /** Texto já escrito (ex.: vindo da resposta rápida). */
  lead?: string;
  /** Pasta da mensagem original (para encaminhar os anexos dela). */
  folder?: string;
}

/** Monta resposta, responder a todos ou encaminhar a partir da mensagem aberta. */
export function buildDraft(
  mode: Exclude<ComposeMode, 'new'>,
  header: MessageHeader,
  body: MessageBody | null,
  account: MailAccount,
  opts: DraftOptions = {}
): ComposeDraft {
  const lead = opts.lead || '';
  const caretLine = lead ? lead.split('\n').length - 1 : 0;

  if (mode === 'forward') {
    const attachments: DraftAttachment[] = opts.folder
      ? (body?.attachments || [])
          .filter((a) => !a.inline)
          .map((a) => ({
            id: `orig-${a.partId}`,
            name: a.name,
            size: a.size,
            contentType: a.contentType,
            source: { folder: opts.folder as string, uid: header.uid, partId: a.partId },
          }))
      : [];
    return {
      mode,
      accountId: account.id,
      to: '',
      cc: '',
      bcc: '',
      subject: withPrefix(header.subject, 'Enc'),
      body: composeBody(lead, opts.sig),
      quote: {
        kind: 'forward',
        intro: forwardIntro(header),
        text: bodyText(body, header),
        html: body?.html?.trim() ? sanitizeForwardHtml(body.html) : undefined,
      },
      attachments,
      caretLine,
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
    accountId: account.id,
    to: formatAddressList([target]),
    cc,
    bcc: '',
    subject: withPrefix(header.subject, 'Re'),
    body: composeBody(lead, opts.sig),
    quote: { kind: 'reply', intro: replyIntro(header), text: bodyText(body, header) },
    inReplyTo: header.messageId || undefined,
    references: references || undefined,
    caretLine,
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
