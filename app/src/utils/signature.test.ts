import { describe, expect, it } from 'vitest';
import { DEFAULT_SIGNATURE, composeBody, normalizeSignature, signatureBlock } from './signature';

describe('assinatura do celular', () => {
  it('sem nada salvo, vale "Enviado do meu celular" ligada', () => {
    expect(normalizeSignature(null)).toEqual({ enabled: true, text: 'Enviado do meu celular' });
    expect(normalizeSignature({ enabled: false })).toEqual({ enabled: false, text: 'Enviado do meu celular' });
    expect(normalizeSignature({ enabled: true, text: 'Ana\r\nComercial' }).text).toBe('Ana\nComercial');
  });

  it('usa o separador padrão "-- " e some quando desligada ou vazia', () => {
    expect(signatureBlock(DEFAULT_SIGNATURE)).toBe('-- \nEnviado do meu celular');
    expect(signatureBlock({ enabled: false, text: 'x' })).toBe('');
    expect(signatureBlock({ enabled: true, text: '   ' })).toBe('');
    expect(signatureBlock(null)).toBe('');
  });

  it('fica entre o texto e a mensagem citada', () => {
    expect(composeBody('', DEFAULT_SIGNATURE)).toBe('\n\n-- \nEnviado do meu celular');
    expect(composeBody('Combinado!', DEFAULT_SIGNATURE, '\n\nEm ontem, Ana escreveu:\n> Oi')).toBe(
      'Combinado!\n\n-- \nEnviado do meu celular\n\nEm ontem, Ana escreveu:\n> Oi'
    );
    expect(composeBody('Ok', { enabled: false, text: 'x' }, '\n\n> Oi')).toBe('Ok\n\n> Oi');
  });
});
