/**
 * Como cancelar a inscrição numa lista de e-mails, a partir dos cabeçalhos List-Unsubscribe
 * (RFC 2369) e List-Unsubscribe-Post (RFC 8058).
 */
export type UnsubscribeMethod =
  /** Cancelamento de um clique: um pedido seguro (https) ao remetente, sem abrir nada. */
  | { kind: 'one-click'; url: string; host: string }
  /** Um e-mail de cancelamento enviado pela própria conta. */
  | { kind: 'mailto'; to: string; subject: string; body: string; host: string }
  /** Página de cancelamento do remetente, aberta no navegador. */
  | { kind: 'browser'; url: string; host: string };

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

/** Domínio de um link https; null para links sem criptografia ou inválidos. */
function httpsHost(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseMailto(uri: string): { to: string; subject: string; body: string } | null {
  const rest = uri.replace(/^mailto:/i, '');
  const q = rest.indexOf('?');
  const addresses = q >= 0 ? rest.slice(0, q) : rest;
  const query = q >= 0 ? rest.slice(q + 1) : '';
  const to = safeDecode(addresses.split(',')[0] || '').trim();
  if (!EMAIL_RE.test(to)) return null;
  const params = new Map<string, string>();
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const key = (eq >= 0 ? pair.slice(0, eq) : pair).toLowerCase();
    params.set(key, safeDecode(eq >= 0 ? pair.slice(eq + 1) : ''));
  }
  return {
    to,
    subject: (params.get('subject') || 'unsubscribe').slice(0, 200),
    body: (params.get('body') || 'unsubscribe').slice(0, 1000),
  };
}

/**
 * Escolhe o melhor jeito de cancelar: um clique (https) → e-mail de cancelamento → página do
 * remetente. Links http, sem criptografia, são ignorados. Sem nenhum jeito seguro, null.
 */
export function parseListUnsubscribe(header?: string | null, post?: string | null): UnsubscribeMethod | null {
  const raw = (header || '').replace(/\r?\n[ \t]*/g, ' ');
  const entries = Array.from(raw.matchAll(/<\s*([^>]+?)\s*>/g)).map((m) => m[1].trim());
  const httpsUrl = entries.find((u) => httpsHost(u) !== null);
  const oneClick = /^\s*list-unsubscribe\s*=\s*one-click\s*$/i.test(post || '');
  if (httpsUrl && oneClick) return { kind: 'one-click', url: httpsUrl, host: httpsHost(httpsUrl) as string };
  for (const entry of entries) {
    if (!/^mailto:/i.test(entry)) continue;
    const m = parseMailto(entry);
    if (m) return { kind: 'mailto', ...m, host: m.to.split('@')[1].toLowerCase() };
  }
  if (httpsUrl) return { kind: 'browser', url: httpsUrl, host: httpsHost(httpsUrl) as string };
  return null;
}
