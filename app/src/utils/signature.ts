/** Assinatura do celular: uma por conta, curta, só texto e separada da assinatura do desktop. */
export interface MobileSignature {
  enabled: boolean;
  text: string;
}

export const DEFAULT_SIGNATURE_TEXT = 'Enviado do meu celular';
export const DEFAULT_SIGNATURE: MobileSignature = { enabled: true, text: DEFAULT_SIGNATURE_TEXT };

/** Separador padrão de assinatura ("traço, traço, espaço"), que os apps de e-mail reconhecem. */
export const SIGNATURE_SEPARATOR = '-- ';

const MAX_SIGNATURE_LENGTH = 600;

/** Assinatura salva → formato válido. Sem nada salvo, vale o padrão ("Enviado do meu celular"). */
export function normalizeSignature(raw: unknown): MobileSignature {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SIGNATURE };
  const r = raw as Partial<MobileSignature>;
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
    text:
      typeof r.text === 'string'
        ? r.text.replace(/\r\n?/g, '\n').slice(0, MAX_SIGNATURE_LENGTH)
        : DEFAULT_SIGNATURE_TEXT,
  };
}

/** "-- " + texto da assinatura, ou vazio quando ela está desligada ou sem texto. */
export function signatureBlock(sig: MobileSignature | null | undefined): string {
  if (!sig || !sig.enabled) return '';
  const text = sig.text.replace(/\r\n?/g, '\n').trim();
  return text ? `${SIGNATURE_SEPARATOR}\n${text}` : '';
}

/**
 * Corpo do e-mail: o que a pessoa escreveu, depois a assinatura e, por último, a mensagem
 * citada ou encaminhada (a mesma ordem dos apps de celular).
 */
export function composeBody(lead: string, sig: MobileSignature | null | undefined, tail = ''): string {
  const block = signatureBlock(sig);
  return `${lead}${block ? `\n\n${block}` : ''}${tail}`;
}
