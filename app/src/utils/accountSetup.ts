import type { MailAccount, Security } from '@/types/mail';
import { domainOf, findExtraProvider, type ExtraMailProvider } from '@/shared/extraMailProviders';

/**
 * Regras do assistente "Vamos conectar sua conta" (mesmos provedores, servidores e textos do
 * alloM@il Desktop). No celular a leitura é só por IMAP.
 */

export type MainProviderId = 'gmail' | 'outlook' | 'm365' | 'locaweb' | 'terra' | 'uol' | 'icloud' | 'yahoo' | 'aol';
export type ProviderId = MainProviderId | 'manual' | ExtraMailProvider['id'];

export interface ServerSpec {
  protocol: 'imap' | 'pop3' | 'smtp';
  host: string;
  port: number;
  security: Security;
}

/** Resultado da configuração automática (motor nativo). */
export interface DiscoveryResult {
  found: boolean;
  source?: 'provedor-conhecido' | 'base-publica' | 'dominio' | 'registro-mx' | 'teste-de-portas';
  providerId?: string;
  providerName?: string;
  incoming?: ServerSpec;
  outgoing?: ServerSpec;
  oauth?: 'google' | 'microsoft';
  appPassword?: boolean;
  /** O domínio só oferece POP3 (o celular lê por IMAP). */
  pop3Only?: boolean;
  trail: string[];
}

/** Uma etapa do teste da conta (entrada ou saída). */
export interface TestStep {
  ok: boolean;
  message: string;
  hint?: string;
  helpUrl?: string;
  helpLabel?: string;
  code?: string;
}

export interface AccountTestResult {
  incoming: TestStep;
  outgoing: TestStep;
}

export const DISCOVERY_SOURCE_LABEL: Record<string, string> = {
  'provedor-conhecido': 'provedor conhecido',
  'base-publica': 'base pública de provedores',
  dominio: 'configuração publicada pelo seu domínio',
  'registro-mx': 'registro de e-mail (MX) do seu domínio',
  'teste-de-portas': 'teste automático dos servidores do seu domínio',
};

interface ServerPreset {
  host: string;
  port: number;
  security: Security;
}

export interface MainProvider {
  id: MainProviderId;
  /** Nome na lista. */
  label: string;
  /** Título do formulário. */
  title: string;
  placeholder: string;
  /** Nome guardado na conta. */
  providerName: string;
  incoming: ServerPreset;
  outgoing: ServerPreset;
}

const srv = (host: string, port: number, security: Security): ServerPreset => ({ host, port, security });

/** A lista principal, na ordem do desktop. */
export const MAIN_PROVIDERS: MainProvider[] = [
  {
    id: 'gmail',
    label: 'Gmail',
    title: 'Conectar conta Gmail',
    placeholder: 'seuemail@gmail.com',
    providerName: 'Google (Gmail)',
    incoming: srv('imap.gmail.com', 993, 'ssl'),
    outgoing: srv('smtp.gmail.com', 465, 'ssl'),
  },
  {
    id: 'outlook',
    label: 'Outlook',
    title: 'Conectar conta Outlook',
    placeholder: 'seuemail@outlook.com',
    providerName: 'Microsoft (Outlook / Hotmail)',
    incoming: srv('outlook.office365.com', 993, 'ssl'),
    outgoing: srv('smtp.office365.com', 587, 'starttls'),
  },
  {
    id: 'm365',
    label: 'Microsoft 365',
    title: 'Conectar Microsoft 365',
    placeholder: 'voce@empresa.com',
    providerName: 'Microsoft 365',
    incoming: srv('outlook.office365.com', 993, 'ssl'),
    outgoing: srv('smtp.office365.com', 587, 'starttls'),
  },
  {
    id: 'locaweb',
    label: 'Locaweb',
    title: 'Conectar Locaweb',
    placeholder: 'voce@seudominio.com.br',
    providerName: 'Locaweb',
    incoming: srv('email-ssl.com.br', 993, 'ssl'),
    outgoing: srv('email-ssl.com.br', 465, 'ssl'),
  },
  {
    id: 'terra',
    label: 'Terra Mail',
    title: 'Conectar Terra Mail',
    placeholder: 'seuemail@terra.com.br',
    providerName: 'Terra',
    incoming: srv('imap.terra.com.br', 993, 'ssl'),
    outgoing: srv('smtp.terra.com.br', 587, 'starttls'),
  },
  {
    id: 'uol',
    label: 'UOL',
    title: 'Conectar UOL',
    placeholder: 'seuemail@uol.com.br',
    providerName: 'UOL',
    incoming: srv('imap.uol.com.br', 993, 'ssl'),
    outgoing: srv('smtps.uol.com.br', 587, 'starttls'),
  },
  {
    id: 'icloud',
    label: 'iCloud',
    title: 'Conectar conta iCloud',
    placeholder: 'seuemail@icloud.com',
    providerName: 'iCloud',
    incoming: srv('imap.mail.me.com', 993, 'ssl'),
    outgoing: srv('smtp.mail.me.com', 587, 'starttls'),
  },
  {
    id: 'yahoo',
    label: 'Yahoo',
    title: 'Conectar conta Yahoo',
    placeholder: 'seuemail@yahoo.com',
    providerName: 'Yahoo',
    incoming: srv('imap.mail.yahoo.com', 993, 'ssl'),
    outgoing: srv('smtp.mail.yahoo.com', 465, 'ssl'),
  },
  {
    id: 'aol',
    label: 'AOL Mail',
    title: 'Conectar conta AOL Mail',
    placeholder: 'seuemail@aol.com',
    providerName: 'AOL',
    incoming: srv('imap.aol.com', 993, 'ssl'),
    outgoing: srv('smtp.aol.com', 465, 'ssl'),
  },
];

export const findMainProvider = (id?: string | null) => MAIN_PROVIDERS.find((p) => p.id === id);

/** Provedores com cartão no assistente (a descoberta abre o formulário deles). */
export const WIZARD_PROVIDER_IDS: string[] = [
  ...MAIN_PROVIDERS.map((p) => p.id),
  'bol',
  'zoho',
  'titan',
  'hostinger',
  'godaddy',
  'kinghost',
  'hostgator',
  'gmx',
];

/** Servidores editáveis no formulário (o usuário digita a porta como texto). */
export interface ServerFields {
  incomingHost: string;
  incomingPort: number | string;
  incomingSecurity: Security;
  outgoingHost: string;
  outgoingPort: number | string;
  outgoingSecurity: Security;
}

export const EMPTY_SERVERS: ServerFields = {
  incomingHost: '',
  incomingPort: '',
  incomingSecurity: 'ssl',
  outgoingHost: '',
  outgoingPort: '',
  outgoingSecurity: 'ssl',
};

/** O servidor depende do domínio do cliente (ex.: mail.suaempresa.com.br)? */
const dependsOnDomain = (fn: (d: string) => { host: string }) => fn('exemplo.test').host.endsWith('exemplo.test');

/** Servidores iniciais ao escolher um provedor ("manual" começa vazio, como no desktop). */
export function serversForProvider(id: ProviderId, email: string): ServerFields {
  const main = findMainProvider(id);
  if (main) {
    return {
      incomingHost: main.incoming.host,
      incomingPort: main.incoming.port,
      incomingSecurity: main.incoming.security,
      outgoingHost: main.outgoing.host,
      outgoingPort: main.outgoing.port,
      outgoingSecurity: main.outgoing.security,
    };
  }
  const ex = findExtraProvider(id);
  if (ex) {
    const d = domainOf(email);
    const inc = ex.incoming(d);
    const out = ex.outgoing(d);
    return {
      // Sem domínio digitado ainda: servidores que dependem do domínio ficam vazios até o e-mail
      incomingHost: !d && dependsOnDomain(ex.incoming) ? '' : inc.host,
      incomingPort: inc.port,
      incomingSecurity: inc.security,
      outgoingHost: !d && dependsOnDomain(ex.outgoing) ? '' : out.host,
      outgoingPort: out.port,
      outgoingSecurity: out.security,
    };
  }
  return { ...EMPTY_SERVERS };
}

/** Cartão aberto pela configuração automática e servidores a preencher (quando o provedor não tem cartão). */
export function applyDiscovery(res: DiscoveryResult): { provider: ProviderId; servers: Partial<ServerFields> } {
  const knownId = res.providerId && WIZARD_PROVIDER_IDS.includes(res.providerId) ? (res.providerId as ProviderId) : null;
  if (knownId) return { provider: knownId, servers: {} };
  const servers: Partial<ServerFields> = {};
  // O celular lê só por IMAP: um servidor POP3 não é preenchido
  if (res.incoming && res.incoming.protocol === 'imap') {
    servers.incomingHost = res.incoming.host;
    servers.incomingPort = res.incoming.port;
    servers.incomingSecurity = res.incoming.security;
  }
  if (res.outgoing) {
    servers.outgoingHost = res.outgoing.host;
    servers.outgoingPort = res.outgoing.port;
    servers.outgoingSecurity = res.outgoing.security;
  }
  return { provider: 'manual', servers };
}

/** Tipo de provedor (mesma regra do aviso de senha do desktop). */
export type DetectedProviderType = 'gmail' | 'yahoo' | 'icloud' | 'aol' | 'microsoft' | 'custom';

export function detectProviderType(email?: string, host?: string, providerId?: string): DetectedProviderType {
  const e = (email || '').trim().toLowerCase();
  const h = (host || '').trim().toLowerCase();
  const p = (providerId || '').trim().toLowerCase();

  // 1. Microsoft (Outlook, Hotmail, Live, MSN, m365)
  if (
    p === 'outlook' ||
    p === 'm365' ||
    p === 'hotmail' ||
    e.endsWith('@outlook.com') ||
    e.includes('@outlook.') ||
    e.endsWith('@hotmail.com') ||
    e.includes('@hotmail.') ||
    e.endsWith('@live.com') ||
    e.includes('@live.') ||
    e.endsWith('@msn.com') ||
    h.includes('outlook.office365.com') ||
    h.includes('outlook.com') ||
    h.includes('hotmail.com')
  ) {
    return 'microsoft';
  }
  // 2. Gmail / Google
  if (p === 'gmail' || e.endsWith('@gmail.com') || e.endsWith('@googlemail.com') || h.includes('gmail.com') || h.includes('googlemail.com')) {
    return 'gmail';
  }
  // 3. Yahoo Mail
  if (p === 'yahoo' || e.includes('@yahoo.') || e.endsWith('@ymail.com') || h.includes('yahoo.com')) return 'yahoo';
  // 4. iCloud Mail (Apple)
  if (
    p === 'icloud' ||
    e.endsWith('@icloud.com') ||
    e.endsWith('@me.com') ||
    e.endsWith('@mac.com') ||
    h.includes('mail.me.com') ||
    h.includes('icloud.com')
  ) {
    return 'icloud';
  }
  // 5. AOL Mail
  if (p === 'aol' || e.endsWith('@aol.com') || e.endsWith('@aim.com') || h.includes('aol.com')) return 'aol';
  // 6. Domínios próprios / corporativos
  return 'custom';
}

/** Provedores que só aceitam senha de aplicativo em programas de e-mail. */
export const usesAppPassword = (t: DetectedProviderType) => t === 'gmail' || t === 'yahoo' || t === 'icloud' || t === 'aol';

/** Cartão do provedor de uma conta já salva (para atualizar senha ou servidores). */
export function providerForAccount(a: Pick<MailAccount, 'email' | 'imapHost'>): ProviderId {
  const host = (a.imapHost || '').trim().toLowerCase();
  const domain = domainOf(a.email || '');
  const byHost = MAIN_PROVIDERS.filter((p) => p.incoming.host === host);
  if (byHost.length === 1) return byHost[0].id;
  // outlook.office365.com: Outlook pessoal ou Microsoft 365, pelo domínio
  if (byHost.length > 1) {
    return /^(outlook|hotmail|live|msn)\./.test(domain) ? 'outlook' : 'm365';
  }
  return 'manual';
}

/** Conta pronta para salvar (a senha vai só para o cofre do aparelho). */
export function buildAccount(p: {
  id: string;
  provider: ProviderId;
  email: string;
  displayName: string;
  username?: string;
  servers: ServerFields;
  providerName?: string;
}): MailAccount {
  const email = p.email.trim();
  const main = findMainProvider(p.provider);
  const extra = findExtraProvider(p.provider);
  const portOr = (v: number | string, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : fallback;
  };
  const type = detectProviderType(email, p.servers.incomingHost, p.provider);
  const domain = domainOf(email);
  return {
    id: p.id,
    email,
    displayName: p.displayName.trim() || email.split('@')[0] || 'Usuário',
    ...(p.username && p.username.trim() ? { username: p.username.trim() } : {}),
    imapHost: p.servers.incomingHost.trim(),
    imapPort: portOr(p.servers.incomingPort, p.servers.incomingSecurity === 'ssl' ? 993 : 143),
    imapSecurity: p.servers.incomingSecurity,
    smtpHost: p.servers.outgoingHost.trim(),
    smtpPort: portOr(p.servers.outgoingPort, p.servers.outgoingSecurity === 'ssl' ? 465 : p.servers.outgoingSecurity === 'starttls' ? 587 : 25),
    smtpSecurity: p.servers.outgoingSecurity,
    providerName: main?.providerName || extra?.name || p.providerName || (domain ? `Domínio ${domain}` : 'Servidor próprio'),
    needsAppPassword: usesAppPassword(type),
  };
}

/** Endereço de e-mail com formato válido. */
export const isValidEmail = (s: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.trim());
