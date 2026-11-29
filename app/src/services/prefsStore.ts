import { Preferences } from '@capacitor/preferences';
import { normalizeNotify, type NotifySettings } from '@/utils/notify';
import { normalizePrefs, type AppPrefs } from '@/utils/prefs';
import { normalizeSignature, type MobileSignature } from '@/utils/signature';

/** Preferências guardadas só neste aparelho (nada disso vai para o servidor). */
const KEYS = {
  PREFS: 'anectta_mobile_prefs_v1',
  TRUSTED_IMAGES: 'anectta_mobile_trusted_image_senders_v1',
  UNSUBSCRIBED: 'anectta_mobile_unsubscribed_v1',
  NOTIFY: 'anectta_mobile_notify_v1',
  UNIFIED: 'anectta_mobile_unified_view_v1',
};

/** Assinatura do celular de cada conta. */
export const signatureKey = (accountId: string) => `anectta_mobile_signature_v1_${accountId}`;

const MAX_TRUSTED = 500;

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const { value } = await Preferences.get({ key });
    return value ? (JSON.parse(value) as T) : null;
  } catch {
    return null;
  }
}

async function writeJson(key: string, value: unknown): Promise<void> {
  await Preferences.set({ key, value: JSON.stringify(value) });
}

export const prefsStore = {
  async loadPrefs(): Promise<AppPrefs> {
    return normalizePrefs(await readJson(KEYS.PREFS));
  },

  async savePrefs(prefs: AppPrefs): Promise<void> {
    await writeJson(KEYS.PREFS, prefs);
  },

  /** Sem nada salvo, vale o padrão: "Enviado do meu celular", ligada. */
  async loadSignature(accountId: string): Promise<MobileSignature> {
    return normalizeSignature(await readJson(signatureKey(accountId)));
  },

  async saveSignature(accountId: string, sig: MobileSignature): Promise<void> {
    await writeJson(signatureKey(accountId), sig);
  },

  /** Remetentes cujas imagens a pessoa mandou "sempre mostrar". */
  async loadTrustedSenders(): Promise<string[]> {
    const list = await readJson<unknown[]>(KEYS.TRUSTED_IMAGES);
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  },

  async saveTrustedSenders(list: string[]): Promise<void> {
    await writeJson(KEYS.TRUSTED_IMAGES, list.slice(-MAX_TRUSTED));
  },

  /** Remetentes de quem a pessoa já pediu o cancelamento da inscrição (e quando). */
  async loadUnsubscribed(): Promise<Record<string, number>> {
    const map = await readJson<Record<string, number>>(KEYS.UNSUBSCRIBED);
    return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
  },

  async saveUnsubscribed(map: Record<string, number>): Promise<void> {
    await writeJson(KEYS.UNSUBSCRIBED, map);
  },

  /** Avisos de e-mail novo: contas ligadas, importantes e horário de silêncio. */
  async loadNotify(): Promise<NotifySettings> {
    return normalizeNotify(await readJson(KEYS.NOTIFY));
  },

  async saveNotify(settings: NotifySettings): Promise<void> {
    await writeJson(KEYS.NOTIFY, settings);
  },

  /** O app abre na Caixa unificada (a última escolha da pessoa)? */
  async loadUnifiedView(): Promise<boolean> {
    return (await readJson<boolean>(KEYS.UNIFIED)) === true;
  },

  async saveUnifiedView(on: boolean): Promise<void> {
    await writeJson(KEYS.UNIFIED, on);
  },
};
