import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, normalizePrefs } from './prefs';
import { effectiveSwipe } from './swipe';

const ctx = { canArchive: true, inTrash: false, seen: false, flagged: false };

describe('gestos de deslizar', () => {
  it('arquivar e excluir tiram a mensagem da lista; lida e estrela não', () => {
    expect(effectiveSwipe('archive', ctx)).toEqual({ action: 'archive', label: 'Arquivar', removes: true });
    expect(effectiveSwipe('delete', ctx)).toEqual({ action: 'delete', label: 'Excluir', removes: true });
    expect(effectiveSwipe('read', ctx)).toEqual({ action: 'read', label: 'Lida', removes: false });
    expect(effectiveSwipe('flag', { ...ctx, flagged: true })?.label).toBe('Tirar estrela');
    expect(effectiveSwipe('none', ctx)).toBeNull();
  });

  it('sem pasta de arquivo, "Arquivar" vira "Marcar como lida"', () => {
    expect(effectiveSwipe('archive', { ...ctx, canArchive: false, seen: true })).toEqual({
      action: 'read',
      label: 'Não lida',
      removes: false,
    });
  });

  it('na Lixeira, excluir é definitivo', () => {
    expect(effectiveSwipe('delete', { ...ctx, inTrash: true })?.label).toBe('Excluir de vez');
  });

  it('preferências inválidas voltam ao padrão', () => {
    expect(normalizePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(DEFAULT_PREFS.theme).toBe('dark');
    expect(DEFAULT_PREFS.smartDarkEmails).toBe(true);
    expect(
      normalizePrefs({ swipeRight: 'explodir', swipeLeft: 'flag', imagesOnWifi: 'sim', theme: 'roxo', smartDarkEmails: false })
    ).toEqual({
      swipeRight: 'archive',
      swipeLeft: 'flag',
      imagesOnWifi: false,
      theme: 'dark',
      smartDarkEmails: false,
      conversations: true,
    });
    expect(normalizePrefs({ theme: 'system' }).theme).toBe('system');
    expect(normalizePrefs({ conversations: false }).conversations).toBe(false);
  });
});
