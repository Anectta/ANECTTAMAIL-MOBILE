import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  STATUS_BAR_COLOR,
  THEME_IDS,
  THEME_STORAGE_KEY,
  resolveTheme,
  type ResolvedTheme,
  type ThemeChoice,
} from '@/utils/theme';

const query = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null);

/** Aplica o tema escolhido (cores, barra de status) e acompanha o modo escuro do celular. */
export function useTheme(choice: ThemeChoice): ResolvedTheme {
  const [systemDark, setSystemDark] = useState(() => query()?.matches ?? true);

  useEffect(() => {
    const mq = query();
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolved = resolveTheme(choice, systemDark);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = THEME_IDS[resolved];
    root.classList.toggle('dark', resolved === 'dark');
    root.style.colorScheme = resolved;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', STATUS_BAR_COLOR[resolved]);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, choice);
    } catch {
      // sem armazenamento local: o tema é aplicado assim mesmo
    }
    if (Capacitor.isNativePlatform()) {
      void StatusBar.setStyle({ style: resolved === 'dark' ? Style.Dark : Style.Light }).catch(() => undefined);
      void StatusBar.setBackgroundColor({ color: STATUS_BAR_COLOR[resolved] }).catch(() => undefined);
    }
  }, [resolved, choice]);

  return resolved;
}
