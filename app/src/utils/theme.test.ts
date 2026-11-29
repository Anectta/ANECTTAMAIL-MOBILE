import { describe, expect, it } from 'vitest';
import { fileType, isImage, isPdf, isViewable, totalSize } from './files';
import { resolveTheme } from './theme';

describe('tema', () => {
  it('automático acompanha o celular; escuro e claro ficam fixos', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });
});

describe('tipos de anexo', () => {
  it('reconhece PDF e imagens pelo tipo ou pela extensão', () => {
    expect(isPdf({ name: 'nota.pdf', contentType: 'application/octet-stream' })).toBe(true);
    expect(isImage({ name: 'foto.JPG', contentType: '' })).toBe(true);
    expect(fileType({ name: 'x.bin', contentType: 'application/zip' })).toBe('application/zip');
    expect(isViewable({ name: 'planilha.xlsx', contentType: 'application/vnd.ms-excel' })).toBe(false);
    expect(isImage({ name: 'foto.heic', contentType: 'image/heic' })).toBe(false);
  });

  it('soma o tamanho dos anexos', () => {
    expect(totalSize([{ size: 10 }, { size: 5 }, {}])).toBe(15);
  });
});
