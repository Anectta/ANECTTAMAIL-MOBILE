import type { MailAccount } from '@/types/mail';

/** Preferências dos avisos de e-mail novo (guardadas no aparelho). */
export interface NotifySettings {
  /** Contas com aviso ligado (ids). */
  enabledAccounts: string[];
  /** Avisar só de remetentes importantes. */
  onlyImportant: boolean;
  /** Remetentes importantes: e-mails ("ana@x.com") ou domínios inteiros ("@empresa.com.br"). */
  important: string[];
  /** Horário de silêncio: os avisos chegam sem som nem vibração. */
  quietEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  /** A pessoa já respondeu ao convite para ligar os avisos (não pergunta de novo). */
  prompted: boolean;
}

export const DEFAULT_NOTIFY: NotifySettings = {
  enabledAccounts: [],
  onlyImportant: false,
  important: [],
  quietEnabled: false,
  quietStart: '22:00',
  quietEnd: '07:00',
  prompted: false,
};

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Um remetente importante válido (e-mail ou "@domínio"), em minúsculas; senão null. */
export function normalizeImportant(entry: string): string | null {
  const v = entry.trim().toLowerCase();
  if (/^@[^\s@]+\.[^\s@]+$/.test(v)) return v;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return v;
  return null;
}

/** Texto digitado (um por linha, ou separados por vírgula) → lista sem repetição. */
export function parseImportantList(text: string): string[] {
  const out: string[] = [];
  for (const piece of text.split(/[\n,;]+/)) {
    const v = normalizeImportant(piece);
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

export function isImportantSender(email: string, list: string[]): boolean {
  const e = email.trim().toLowerCase();
  if (!e) return false;
  const at = e.lastIndexOf('@');
  return list.includes(e) || (at >= 0 && list.includes(e.slice(at)));
}

/** Liga/desliga "importante" para um remetente (o e-mail exato). */
export function toggleImportant(list: string[], email: string, on: boolean): string[] {
  const e = normalizeImportant(email);
  if (!e) return list;
  const rest = list.filter((x) => x !== e);
  return on ? [...rest, e] : rest;
}

export function normalizeNotify(raw: unknown): NotifySettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_NOTIFY };
  const r = raw as Partial<NotifySettings>;
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return {
    enabledAccounts: strings(r.enabledAccounts),
    onlyImportant: typeof r.onlyImportant === 'boolean' ? r.onlyImportant : false,
    important: strings(r.important)
      .map(normalizeImportant)
      .filter((x): x is string => Boolean(x)),
    quietEnabled: typeof r.quietEnabled === 'boolean' ? r.quietEnabled : false,
    quietStart: typeof r.quietStart === 'string' && TIME_RE.test(r.quietStart) ? r.quietStart : DEFAULT_NOTIFY.quietStart,
    quietEnd: typeof r.quietEnd === 'string' && TIME_RE.test(r.quietEnd) ? r.quietEnd : DEFAULT_NOTIFY.quietEnd,
    prompted: typeof r.prompted === 'boolean' ? r.prompted : false,
  };
}

/** O que o serviço de avisos (nativo) recebe: as contas sem senha e as regras. */
export interface NotifyConfig {
  accounts: Array<{
    id: string;
    email: string;
    displayName: string;
    username: string;
    imapHost: string;
    imapPort: number;
    imapSecurity: string;
    smtpHost: string;
    smtpPort: number;
    smtpSecurity: string;
    enabled: boolean;
    hasArchive: boolean;
    signature: string;
  }>;
  onlyImportant: boolean;
  important: string[];
  quietEnabled: boolean;
  quietStart: string;
  quietEnd: string;
}

/** Por conta: tem pasta de arquivo? e o texto da assinatura do celular (vazio se desligada). */
export type NotifyAccountExtras = Record<string, { hasArchive: boolean; signature: string }>;

export function buildNotifyConfig(accounts: MailAccount[], settings: NotifySettings, extras: NotifyAccountExtras): NotifyConfig {
  return {
    accounts: accounts.map((a) => ({
      id: a.id,
      email: a.email,
      displayName: a.displayName || '',
      username: a.username || '',
      imapHost: a.imapHost,
      imapPort: a.imapPort,
      imapSecurity: a.imapSecurity,
      smtpHost: a.smtpHost,
      smtpPort: a.smtpPort,
      smtpSecurity: a.smtpSecurity,
      enabled: settings.enabledAccounts.includes(a.id),
      hasArchive: extras[a.id]?.hasArchive ?? true,
      signature: extras[a.id]?.signature ?? '',
    })),
    onlyImportant: settings.onlyImportant,
    important: settings.important,
    quietEnabled: settings.quietEnabled,
    quietStart: settings.quietStart,
    quietEnd: settings.quietEnd,
  };
}

/** "há 5 min", "às 14:32" — quando foi a última verificação. */
export function describeLastCheck(ms: number, now = Date.now()): string {
  if (!ms) return 'ainda não verificou';
  const diff = Math.max(0, now - ms);
  const min = Math.round(diff / 60_000);
  if (min < 1) return 'agora há pouco';
  if (min < 60) return `há ${min} min`;
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `às ${hh}:${mm}`;
}
