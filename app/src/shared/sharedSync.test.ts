import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Arquivos copiados do alloM@il Desktop: precisam continuar iguais aos de lá.
 * Só roda no computador que tem os dois projetos (no GitHub Actions o desktop não existe).
 * Caminhos locais são relativos a esta pasta (src/shared).
 */
const COPIES: Array<{ local: string; desktop: string }> = [
  { local: 'smartDarkEmail.ts', desktop: 'src/renderer/utils/smartDarkEmail.ts' },
  { local: 'smartDarkEmail.test.ts', desktop: 'src/renderer/utils/smartDarkEmail.test.ts' },
  { local: 'astro/textClean.ts', desktop: 'src/shared/astro/textClean.ts' },
  { local: 'text/htmlText.ts', desktop: 'src/shared/text/htmlText.ts' },
  { local: 'mailServerDefaults.ts', desktop: 'src/renderer/utils/mailServerDefaults.ts' },
  { local: 'extraMailProviders.ts', desktop: 'src/renderer/utils/extraMailProviders.ts' },
  { local: 'providerBadges.ts', desktop: 'src/renderer/utils/providerBadges.ts' },
  { local: '../components/BrandLogo.tsx', desktop: 'src/renderer/components/BrandLogo.tsx' },
];

/** Logo e ícone alloM@il (arquivos originais do cliente, byte a byte). */
const ASSETS: Array<{ local: string; desktop: string }> = [
  { local: '../assets/logo.png', desktop: 'src/renderer/assets/logo.png' },
  { local: '../assets/wordmark.png', desktop: 'src/renderer/assets/wordmark.png' },
  { local: '../assets/wordmark-dark.png', desktop: 'src/renderer/assets/wordmark-dark.png' },
];

const desktopRoot = fileURLToPath(new URL('../../../../ANECTTA MAIL/', import.meta.url));
const normalize = (s: string) => s.replace(/\r\n/g, '\n');
const localPath = (p: string) => fileURLToPath(new URL(p, import.meta.url));

describe.skipIf(!existsSync(desktopRoot + 'package.json'))('cópias do desktop', () => {
  for (const c of COPIES) {
    it(`${c.local} igual ao do desktop`, () => {
      const local = readFileSync(localPath(c.local), 'utf8');
      const desktop = readFileSync(desktopRoot + c.desktop, 'utf8');
      expect(normalize(local)).toBe(normalize(desktop));
    });
  }
  for (const a of ASSETS) {
    it(`${a.local} igual ao do desktop`, () => {
      expect(readFileSync(localPath(a.local)).equals(readFileSync(desktopRoot + a.desktop))).toBe(true);
    });
  }
});
