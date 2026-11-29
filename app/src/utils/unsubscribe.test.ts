import { describe, expect, it } from 'vitest';
import { parseListUnsubscribe } from './unsubscribe';

describe('cancelar inscrição (List-Unsubscribe)', () => {
  const both = '<mailto:sair@lista.com.br?subject=sair%20da%20lista>, <https://lista.com.br/sair/123>';

  it('prefere o cancelamento de um clique quando o remetente oferece', () => {
    expect(parseListUnsubscribe(both, 'List-Unsubscribe=One-Click')).toEqual({
      kind: 'one-click',
      url: 'https://lista.com.br/sair/123',
      host: 'lista.com.br',
    });
  });

  it('sem um clique, usa o e-mail de cancelamento (com assunto do remetente)', () => {
    expect(parseListUnsubscribe(both, '')).toEqual({
      kind: 'mailto',
      to: 'sair@lista.com.br',
      subject: 'sair da lista',
      body: 'unsubscribe',
      host: 'lista.com.br',
    });
  });

  it('só com página https, abre no navegador', () => {
    expect(parseListUnsubscribe('<https://news.exemplo.com/u?id=9>', null)).toEqual({
      kind: 'browser',
      url: 'https://news.exemplo.com/u?id=9',
      host: 'news.exemplo.com',
    });
  });

  it('ignora links sem criptografia e cabeçalhos inválidos', () => {
    expect(parseListUnsubscribe('<http://inseguro.com/sair>', 'List-Unsubscribe=One-Click')).toBeNull();
    expect(parseListUnsubscribe('<mailto:invalido>', null)).toBeNull();
    expect(parseListUnsubscribe('', null)).toBeNull();
    expect(parseListUnsubscribe(undefined, undefined)).toBeNull();
  });

  it('aceita cabeçalho quebrado em várias linhas', () => {
    const folded = '<mailto:sair@x.com>,\r\n <https://x.com/sair>';
    expect(parseListUnsubscribe(folded, 'List-Unsubscribe=One-Click')?.kind).toBe('one-click');
  });
});
