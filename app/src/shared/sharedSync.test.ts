import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Arquivos copiados do Anectta MAIL Desktop: precisam continuar iguais aos de lá.
 * Só roda no computador que tem os dois projetos (no GitHub Actions o desktop não existe).
 */
const COPIES: Array<{ local: string; desktop: string }> = [
  { local: 'smartDarkEmail.ts', desktop: 'src/renderer/utils/smartDarkEmail.ts' },
  { local: 'smartDarkEmail.test.ts', desktop: 'src/renderer/utils/smartDarkEmail.test.ts' },
  { local: 'astro/textClean.ts', desktop: 'src/shared/astro/textClean.ts' },
  { local: 'text/htmlText.ts', desktop: 'src/shared/text/htmlText.ts' },
];

const desktopRoot = fileURLToPath(new URL('../../../../ANECTTA MAIL/', import.meta.url));
const normalize = (s: string) => s.replace(/\r\n/g, '\n');

describe.skipIf(!existsSync(desktopRoot + 'package.json'))('cópias do desktop', () => {
  for (const c of COPIES) {
    it(`${c.local} igual ao do desktop`, () => {
      const local = readFileSync(fileURLToPath(new URL(c.local, import.meta.url)), 'utf8');
      const desktop = readFileSync(desktopRoot + c.desktop, 'utf8');
      expect(normalize(local)).toBe(normalize(desktop));
    });
  }
});
