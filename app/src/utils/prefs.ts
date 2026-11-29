import { SWIPE_ACTIONS, type SwipeAction } from './swipe';

/** Preferências do app (valem para todas as contas). */
export interface AppPrefs {
  /** Deslizar o dedo para a direita. */
  swipeRight: SwipeAction;
  /** Deslizar o dedo para a esquerda. */
  swipeLeft: SwipeAction;
  /** Mostrar imagens externas automaticamente quando estiver no Wi-Fi. */
  imagesOnWifi: boolean;
}

export const DEFAULT_PREFS: AppPrefs = { swipeRight: 'archive', swipeLeft: 'delete', imagesOnWifi: false };

const isSwipeAction = (v: unknown): v is SwipeAction => SWIPE_ACTIONS.includes(v as SwipeAction);

export function normalizePrefs(raw: unknown): AppPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFS };
  const r = raw as Partial<AppPrefs>;
  return {
    swipeRight: isSwipeAction(r.swipeRight) ? r.swipeRight : DEFAULT_PREFS.swipeRight,
    swipeLeft: isSwipeAction(r.swipeLeft) ? r.swipeLeft : DEFAULT_PREFS.swipeLeft,
    imagesOnWifi: typeof r.imagesOnWifi === 'boolean' ? r.imagesOnWifi : DEFAULT_PREFS.imagesOnWifi,
  };
}
