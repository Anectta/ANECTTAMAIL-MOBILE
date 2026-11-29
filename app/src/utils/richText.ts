import { escapeHtml } from './html';

/** Mensagem original que vai no fim de uma resposta ou encaminhamento (fora do editor). */
export interface QuoteBlock {
  kind: 'reply' | 'forward';
  /** "Em <data>, <nome> escreveu:" ou o cabeçalho de "Mensagem encaminhada". */
  intro: string;
  /** Texto da mensagem original. */
  text: string;
  /** HTML seguro da mensagem original (o encaminhamento mantém a formatação). */
  html?: string;
}

const BLOCKS = new Set(['DIV', 'P', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'TR', 'PRE']);

/**
 * HTML do editor → texto simples (a versão sem formatação que vai junto no e-mail):
 * cada bloco vira uma linha, listas viram "- item" / "1. item" e links mostram o endereço.
 */
export function composeHtmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  let out = '';
  const newline = () => {
    if (out && !out.endsWith('\n')) out += '\n';
  };
  const walk = (node: Node, list: { ordered: boolean; n: number } | null) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += (node.nodeValue || '').replace(/ /g, ' ');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName;
    if (tag === 'BR') {
      out += '\n';
      return;
    }
    if (tag === 'UL' || tag === 'OL') {
      newline();
      const ctx = { ordered: tag === 'OL', n: 0 };
      el.childNodes.forEach((c) => walk(c, ctx));
      newline();
      return;
    }
    if (tag === 'LI') {
      newline();
      if (list) {
        list.n += 1;
        out += list.ordered ? `${list.n}. ` : '- ';
      }
      el.childNodes.forEach((c) => walk(c, null));
      newline();
      return;
    }
    const block = BLOCKS.has(tag);
    if (block) newline();
    el.childNodes.forEach((c) => walk(c, list));
    if (tag === 'A') {
      const href = (el.getAttribute('href') || '').trim();
      const text = (el.textContent || '').trim();
      if (href && text && href !== text && !/^mailto:/i.test(href)) out += ` (${href})`;
    }
    if (block) newline();
  };
  doc.body.childNodes.forEach((c) => walk(c, null));
  return out.replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
}

/**
 * Endereço digitado para um link → link seguro (https/mailto), ou null se não der para usar.
 * "exemplo.com.br" vira "https://exemplo.com.br"; "ana@x.com" vira "mailto:ana@x.com".
 */
export function normalizeLink(typed: string | null | undefined): string | null {
  const v = (typed || '').trim();
  if (!v || /\s/.test(v)) return null;
  if (/^(https?:\/\/|mailto:)/i.test(v)) return v;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null; // outros esquemas (javascript:, file:...)
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return `mailto:${v}`;
  if (/^[^\s/]+\.[a-z]{2,}(?:[/?#].*)?$/i.test(v)) return `https://${v}`;
  return null;
}

const linesToHtml = (text: string) =>
  text
    .split('\n')
    .map((l) => escapeHtml(l))
    .join('<br>');

const quoteLines = (text: string) =>
  text
    .split('\n')
    .map((l) => `> ${l}`)
    .join('\n');

export function quoteToText(q: QuoteBlock): string {
  return q.kind === 'reply' ? `\n\n${q.intro}\n${quoteLines(q.text)}` : `\n\n${q.intro}\n\n${q.text}`;
}

export function quoteToHtml(q: QuoteBlock): string {
  if (q.kind === 'reply') {
    return (
      `<div><br></div><div>${escapeHtml(q.intro)}</div>` +
      `<blockquote style="margin:0 0 0 0.8ex;border-left:2px solid #cbd5e1;padding-left:1ex;color:#475569">${linesToHtml(q.text)}</blockquote>`
    );
  }
  return `<div><br></div><div style="color:#475569">${linesToHtml(q.intro)}</div><br>${q.html ?? linesToHtml(q.text)}`;
}

/** Corpo final do e-mail: o que foi escrito no editor + a mensagem original, em texto e em HTML. */
export function buildOutgoingBody(editorHtml: string, editorText: string, quote: QuoteBlock | null): { text: string; html: string } {
  return {
    text: `${editorText}${quote ? quoteToText(quote) : ''}`,
    html:
      `<div style="font-family:-apple-system,Roboto,'Segoe UI',sans-serif;font-size:15px;line-height:1.5">` +
      `${editorHtml}${quote ? quoteToHtml(quote) : ''}</div>`,
  };
}
