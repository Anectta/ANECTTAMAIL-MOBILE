// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { sanitizeComposeHtml, sanitizeForwardHtml } from './html';
import { buildOutgoingBody, composeHtmlToText, normalizeLink, quoteToHtml, quoteToText } from './richText';

describe('texto do editor → texto simples', () => {
  it('cada linha do editor vira uma linha; linha vazia continua vazia', () => {
    expect(composeHtmlToText('Oi Ana,<div><br></div><div>Tudo certo?</div>')).toBe('Oi Ana,\n\nTudo certo?');
  });

  it('assinatura: o "-- " com espaço é mantido', () => {
    const html = '<div>Ok</div><div><br></div><div style="color:#64748b">--&nbsp;</div><div style="color:#64748b">Enviado do meu celular</div>';
    expect(composeHtmlToText(html)).toBe('Ok\n\n-- \nEnviado do meu celular');
  });

  it('listas, negrito e links', () => {
    const html = '<div><b>Pauta</b>:</div><ul><li>Preço</li><li>Prazo</li></ul><ol><li>Um</li><li>Dois</li></ol>' +
      '<div>Veja <a href="https://exemplo.com.br/a">o site</a> e <a href="https://x.com">https://x.com</a></div>';
    expect(composeHtmlToText(html)).toBe('Pauta:\n- Preço\n- Prazo\n1. Um\n2. Dois\nVeja o site (https://exemplo.com.br/a) e https://x.com');
  });
});

describe('links', () => {
  it('completa endereços e recusa esquemas perigosos', () => {
    expect(normalizeLink('exemplo.com.br')).toBe('https://exemplo.com.br');
    expect(normalizeLink('https://a.com/x?y=1')).toBe('https://a.com/x?y=1');
    expect(normalizeLink('ana@empresa.com')).toBe('mailto:ana@empresa.com');
    expect(normalizeLink('javascript:alert(1)')).toBeNull();
    expect(normalizeLink('file:///etc/passwd')).toBeNull();
    expect(normalizeLink('texto qualquer')).toBeNull();
    expect(normalizeLink('')).toBeNull();
  });
});

describe('HTML seguro', () => {
  it('editor: só formatação simples e links http/mailto', () => {
    const out = sanitizeComposeHtml(
      '<div onclick="x()">Oi <b>Ana</b><script>alert(1)</script><img src="https://t.com/p.gif"></div>' +
        '<a href="javascript:alert(1)">mau</a><a href="https://ok.com">bom</a>'
    );
    expect(out).toContain('<b>Ana</b>');
    expect(out).toContain('<a href="https://ok.com">bom</a>');
    expect(out).not.toMatch(/onclick|script|<img|javascript:/i);
  });

  it('encaminhar: tira scripts e pixels de rastreamento, mantém a formatação', () => {
    const out = sanitizeForwardHtml(
      '<style>p{color:red}</style><p style="color:#333">Fatura</p><script>x()</script>' +
        '<img src="https://t.com/p.gif" width="1" height="1"><img src="https://t.com/logo.png" width="120">'
    );
    expect(out).toContain('<p style="color:#333">Fatura</p>');
    expect(out).toContain('logo.png');
    expect(out).not.toMatch(/<script|<style|p\.gif/);
  });
});

describe('mensagem original no fim do e-mail', () => {
  const reply = { kind: 'reply' as const, intro: 'Em sex., Ana escreveu:', text: 'Linha 1\nLinha <2>' };

  it('resposta: citada com ">" no texto e com barra no HTML', () => {
    expect(quoteToText(reply)).toBe('\n\nEm sex., Ana escreveu:\n> Linha 1\n> Linha <2>');
    expect(quoteToHtml(reply)).toContain('<blockquote');
    expect(quoteToHtml(reply)).toContain('Linha &lt;2&gt;');
  });

  it('encaminhar mantém o HTML original quando existe', () => {
    const fwd = { kind: 'forward' as const, intro: '---------- Mensagem encaminhada ----------\nDe: Ana', text: 'texto', html: '<p>rico</p>' };
    expect(quoteToText(fwd)).toBe('\n\n---------- Mensagem encaminhada ----------\nDe: Ana\n\ntexto');
    expect(quoteToHtml(fwd)).toContain('<p>rico</p>');
  });

  it('junta o editor e a mensagem original', () => {
    const { text, html } = buildOutgoingBody('<div>Oi</div>', 'Oi', reply);
    expect(text.startsWith('Oi\n\nEm sex.')).toBe(true);
    expect(html).toContain('<div>Oi</div>');
    expect(html).toContain('<blockquote');
    expect(buildOutgoingBody('<div>Oi</div>', 'Oi', null).text).toBe('Oi');
  });
});
