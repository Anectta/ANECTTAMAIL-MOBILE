import { Haptics, ImpactStyle } from '@capacitor/haptics';

/** Vibração curta de confirmação (gesto armado, seleção). Sem vibração disponível, não faz nada. */
export function vibrate(kind: 'light' | 'medium' = 'light'): void {
  void Haptics.impact({ style: kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => undefined);
}
