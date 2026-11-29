import { describe, expect, it } from 'vitest';
import {
  applyDiscovery,
  buildAccount,
  detectProviderType,
  providerForAccount,
  serversForProvider,
  usesAppPassword,
  type DiscoveryResult,
} from './accountSetup';

describe('assistente de conta', () => {
  it('cada provedor da lista abre com os servidores do desktop', () => {
    expect(serversForProvider('gmail', '')).toEqual({
      incomingHost: 'imap.gmail.com',
      incomingPort: 993,
      incomingSecurity: 'ssl',
      outgoingHost: 'smtp.gmail.com',
      outgoingPort: 465,
      outgoingSecurity: 'ssl',
    });
    expect(serversForProvider('uol', '')).toMatchObject({ outgoingHost: 'smtps.uol.com.br', outgoingPort: 587, outgoingSecurity: 'starttls' });
    expect(serversForProvider('locaweb', '')).toMatchObject({ incomingHost: 'email-ssl.com.br', outgoingHost: 'email-ssl.com.br' });
    // Configurar manualmente: tudo em branco
    expect(serversForProvider('manual', 'voce@empresa.com.br')).toMatchObject({ incomingHost: '', incomingPort: '', outgoingHost: '' });
  });

  it('hospedagens de "Mais provedores" usam o domínio do e-mail', () => {
    expect(serversForProvider('hostgator', '')).toMatchObject({ incomingHost: '', outgoingHost: '' });
    expect(serversForProvider('hostgator', 'voce@suaempresa.com.br')).toMatchObject({
      incomingHost: 'mail.suaempresa.com.br',
      incomingPort: 993,
      outgoingHost: 'mail.suaempresa.com.br',
      outgoingPort: 465,
    });
    expect(serversForProvider('titan', '')).toMatchObject({ incomingHost: 'imap.titan.email' });
  });

  it('configuração automática abre o cartão do provedor ou preenche a configuração manual', () => {
    const google: DiscoveryResult = { found: true, source: 'registro-mx', providerId: 'gmail', trail: [] };
    expect(applyDiscovery(google)).toEqual({ provider: 'gmail', servers: {} });

    const dominio: DiscoveryResult = {
      found: true,
      source: 'teste-de-portas',
      providerName: 'empresa.com.br',
      incoming: { protocol: 'imap', host: 'mail.empresa.com.br', port: 993, security: 'ssl' },
      outgoing: { protocol: 'smtp', host: 'smtp.empresa.com.br', port: 587, security: 'starttls' },
      trail: [],
    };
    expect(applyDiscovery(dominio)).toEqual({
      provider: 'manual',
      servers: {
        incomingHost: 'mail.empresa.com.br',
        incomingPort: 993,
        incomingSecurity: 'ssl',
        outgoingHost: 'smtp.empresa.com.br',
        outgoingPort: 587,
        outgoingSecurity: 'starttls',
      },
    });

    // POP3 não serve no celular: só a saída é preenchida
    const pop: DiscoveryResult = {
      found: false,
      incoming: { protocol: 'pop3', host: 'pop.empresa.com.br', port: 995, security: 'ssl' },
      outgoing: { protocol: 'smtp', host: 'smtp.empresa.com.br', port: 465, security: 'ssl' },
      trail: [],
    };
    expect(applyDiscovery(pop).servers).toEqual({ outgoingHost: 'smtp.empresa.com.br', outgoingPort: 465, outgoingSecurity: 'ssl' });
  });

  it('reconhece quem exige senha de aplicativo e a Microsoft', () => {
    expect(detectProviderType('fulano@gmail.com')).toBe('gmail');
    expect(detectProviderType('voce@empresa.com.br', 'imap.gmail.com')).toBe('gmail');
    expect(detectProviderType('fulano@hotmail.com.br')).toBe('microsoft');
    expect(detectProviderType('voce@empresa.com.br', '', 'm365')).toBe('microsoft');
    expect(detectProviderType('fulano@me.com')).toBe('icloud');
    expect(detectProviderType('fulano@yahoo.com.br')).toBe('yahoo');
    expect(detectProviderType('paola@empresa.com.br', 'mail.empresa.com.br')).toBe('custom');
    expect(usesAppPassword('aol')).toBe(true);
    expect(usesAppPassword('microsoft')).toBe(false);
  });

  it('monta a conta com portas padrão quando ficam em branco', () => {
    const acc = buildAccount({
      id: 'acc_1',
      provider: 'manual',
      email: ' voce@empresa.com.br ',
      displayName: '',
      username: '  ',
      servers: {
        incomingHost: ' mail.empresa.com.br ',
        incomingPort: '',
        incomingSecurity: 'ssl',
        outgoingHost: 'smtp.empresa.com.br',
        outgoingPort: '',
        outgoingSecurity: 'starttls',
      },
      providerName: 'empresa.com.br',
    });
    expect(acc).toEqual({
      id: 'acc_1',
      email: 'voce@empresa.com.br',
      displayName: 'voce',
      imapHost: 'mail.empresa.com.br',
      imapPort: 993,
      imapSecurity: 'ssl',
      smtpHost: 'smtp.empresa.com.br',
      smtpPort: 587,
      smtpSecurity: 'starttls',
      providerName: 'empresa.com.br',
      needsAppPassword: false,
    });
    const gmail = buildAccount({
      id: 'acc_2',
      provider: 'gmail',
      email: 'fulano@gmail.com',
      displayName: 'Fulano',
      username: 'login-diferente',
      servers: serversForProvider('gmail', ''),
    });
    expect(gmail).toMatchObject({ providerName: 'Google (Gmail)', needsAppPassword: true, username: 'login-diferente' });
  });

  it('ao atualizar uma conta salva, abre o cartão certo', () => {
    expect(providerForAccount({ email: 'f@gmail.com', imapHost: 'imap.gmail.com' })).toBe('gmail');
    expect(providerForAccount({ email: 'f@hotmail.com', imapHost: 'outlook.office365.com' })).toBe('outlook');
    expect(providerForAccount({ email: 'f@empresa.com.br', imapHost: 'outlook.office365.com' })).toBe('m365');
    expect(providerForAccount({ email: 'f@empresa.com.br', imapHost: 'mail.empresa.com.br' })).toBe('manual');
  });
});
