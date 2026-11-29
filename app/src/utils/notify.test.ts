import { describe, expect, it } from 'vitest';
import type { MailAccount } from '@/types/mail';
import {
  DEFAULT_NOTIFY,
  buildNotifyConfig,
  describeLastCheck,
  isImportantSender,
  normalizeNotify,
  parseImportantList,
  toggleImportant,
} from './notify';

const acc = (id: string, email: string): MailAccount => ({
  id,
  email,
  displayName: 'Eu',
  imapHost: 'imap.x.com',
  imapPort: 993,
  imapSecurity: 'ssl',
  smtpHost: 'smtp.x.com',
  smtpPort: 465,
  smtpSecurity: 'starttls',
});

describe('avisos de e-mail novo', () => {
  it('lista de importantes: e-mails e domínios, sem repetir nem lixo', () => {
    expect(parseImportantList('Chefe@Empresa.com.br\n@cliente.com.br, chefe@empresa.com.br;texto solto')).toEqual([
      'chefe@empresa.com.br',
      '@cliente.com.br',
    ]);
    expect(isImportantSender('joao@CLIENTE.com.br', ['@cliente.com.br'])).toBe(true);
    expect(isImportantSender('ana@x.com', ['@cliente.com.br'])).toBe(false);
    expect(toggleImportant(['a@x.com'], 'B@x.com', true)).toEqual(['a@x.com', 'b@x.com']);
    expect(toggleImportant(['a@x.com', 'b@x.com'], 'a@x.com', false)).toEqual(['b@x.com']);
  });

  it('preferências inválidas voltam ao padrão (avisos desligados)', () => {
    expect(normalizeNotify(null)).toEqual(DEFAULT_NOTIFY);
    expect(normalizeNotify({ enabledAccounts: ['a1', 3], quietStart: '25:00', important: ['X@Y.com', 'lixo'] })).toMatchObject({
      enabledAccounts: ['a1'],
      quietStart: '22:00',
      important: ['x@y.com'],
    });
  });

  it('configuração do serviço: contas sem senha, ligadas por conta', () => {
    const cfg = buildNotifyConfig(
      [acc('a1', 'eu@x.com'), acc('a2', 'outro@y.com')],
      { ...DEFAULT_NOTIFY, enabledAccounts: ['a2'], quietEnabled: true },
      { a2: { hasArchive: false, signature: 'Enviado do meu celular' } }
    );
    expect(cfg.accounts.map((a) => [a.id, a.enabled, a.hasArchive, a.signature])).toEqual([
      ['a1', false, true, ''],
      ['a2', true, false, 'Enviado do meu celular'],
    ]);
    expect(cfg.accounts[0]).not.toHaveProperty('password');
    expect(cfg.quietEnabled).toBe(true);
  });

  it('última verificação em palavras', () => {
    const now = new Date(2026, 10, 28, 15, 0).getTime();
    expect(describeLastCheck(0, now)).toBe('ainda não verificou');
    expect(describeLastCheck(now - 20_000, now)).toBe('agora há pouco');
    expect(describeLastCheck(now - 12 * 60_000, now)).toBe('há 12 min');
    expect(describeLastCheck(new Date(2026, 10, 28, 9, 5).getTime(), now)).toBe('às 09:05');
  });
});
