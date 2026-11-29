import { SWIPE_ACTIONS, type SwipeAction } from './swipe';
import type { ThemeChoice } from './theme';

/** Preferências do app (valem para todas as contas). */
export interface AppPrefs {
  /** Deslizar o dedo para a direita. */
  swipeRight: SwipeAction;
  /** Deslizar o dedo para a esquerda. */
  swipeLeft: SwipeAction;
  /** Mostrar imagens externas automaticamente quando estiver no Wi-Fi. */
  imagesOnWifi: boolean;
  /** Aparência: igual ao celular, escura ou clara. */
  theme: ThemeChoice;
  /** No tema escuro, e-mails simples aparecem na cor do tema (os elaborados continuam brancos). */
  smartDarkEmails: boolean;
  /** Agrupar as trocas de mensagens em conversas (uma linha por conversa na lista). */
  conversations: boolean;
}

export const DEFAULT_PREFS: AppPrefs = {
  swipeRight: 'archive',
  swipeLeft: 'delete',
  imagesOnWifi: false,
  theme: 'dark',
  smartDarkEmails: true,
  conversations: true,
};

const isSwipeAction = (v: unknown): v is SwipeAction => SWIPE_ACTIONS.includes(v as SwipeAction);
const isTheme = (v: unknown): v is ThemeChoice => v === 'system' || v === 'dark' || v === 'light';

export function normalizePrefs(raw: unknown): AppPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFS };
  const r = raw as Partial<AppPrefs>;
  return {
    swipeRight: isSwipeAction(r.swipeRight) ? r.swipeRight : DEFAULT_PREFS.swipeRight,
    swipeLeft: isSwipeAction(r.swipeLeft) ? r.swipeLeft : DEFAULT_PREFS.swipeLeft,
    imagesOnWifi: typeof r.imagesOnWifi === 'boolean' ? r.imagesOnWifi : DEFAULT_PREFS.imagesOnWifi,
    theme: isTheme(r.theme) ? r.theme : DEFAULT_PREFS.theme,
    smartDarkEmails: typeof r.smartDarkEmails === 'boolean' ? r.smartDarkEmails : DEFAULT_PREFS.smartDarkEmails,
    conversations: typeof r.conversations === 'boolean' ? r.conversations : DEFAULT_PREFS.conversations,
  };
}
