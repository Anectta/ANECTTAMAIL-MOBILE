/** Aparência do app: igual ao celular, escura ou clara. */
export type ThemeChoice = 'system' | 'dark' | 'light';
export type ResolvedTheme = 'dark' | 'light';

/** As mesmas paletas do Anectta MAIL Desktop (só as cores). */
export const THEME_IDS: Record<ResolvedTheme, string> = {
  dark: 'executive-midnight',
  light: 'slate-teal',
};

export const THEME_OPTIONS: ReadonlyArray<{ id: ThemeChoice; label: string; hint: string }> = [
  { id: 'system', label: 'Automático', hint: 'Igual ao celular' },
  { id: 'dark', label: 'Escuro', hint: 'Marinho Profundo + Azul' },
  { id: 'light', label: 'Claro', hint: 'Ardósia + Azul-petróleo' },
];

/** Cor da barra de status do Android em cada tema (a mesma do topo das telas). */
export const STATUS_BAR_COLOR: Record<ResolvedTheme, string> = {
  dark: '#060a12',
  light: '#F1F5F9',
};

/** Fundo do e-mail no modo escuro inteligente (mesmo tom dos cartões do tema escuro). */
export const DARK_EMAIL_BG = '#0d1527';

/** Guardado também no navegador do app para o tema certo aparecer antes de tudo carregar. */
export const THEME_STORAGE_KEY = 'anectta_mobile_theme';

/** Tema guardado no aparelho, lido na hora (para abrir já com as cores certas). */
export function readStoredTheme(fallback: ThemeChoice): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    return v === 'system' || v === 'dark' || v === 'light' ? v : fallback;
  } catch {
    return fallback;
  }
}

export function resolveTheme(choice: ThemeChoice, systemDark: boolean): ResolvedTheme {
  if (choice === 'system') return systemDark ? 'dark' : 'light';
  return choice;
}
