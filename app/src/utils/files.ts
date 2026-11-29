import { Capacitor } from '@capacitor/core';

/** Soma máxima dos anexos de um e-mail (limite da maioria dos provedores). */
export const MAX_OUTGOING_BYTES = 25 * 1024 * 1024;
/** Acima disso, fora do Wi-Fi, o app pergunta antes de baixar um anexo. */
export const LARGE_DOWNLOAD_BYTES = 10 * 1024 * 1024;

interface FileLike {
  name: string;
  contentType?: string;
}

const EXT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  bmp: 'image/bmp',
};

/** Tipo do arquivo: o informado pelo e-mail ou, se vier genérico, pela extensão do nome. */
export function fileType(f: FileLike): string {
  const declared = (f.contentType || '').toLowerCase();
  if (declared && declared !== 'application/octet-stream') return declared;
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  return EXT_TYPES[ext] || declared || 'application/octet-stream';
}

export const isPdf = (f: FileLike) => fileType(f) === 'application/pdf';

/** Imagens que o app mostra direto (HEIC nem todo celular abre: vai para "Abrir com"). */
export const isImage = (f: FileLike) => {
  const t = fileType(f);
  return t.startsWith('image/') && t !== 'image/heic' && t !== 'image/heif' && t !== 'image/tiff';
};

/** O app abre por dentro (PDF e imagens); o resto vai para "Abrir com". */
export const isViewable = (f: FileLike) => isPdf(f) || isImage(f);

/** Endereço para a tela mostrar um arquivo da área privada do app (sem copiar o conteúdo). */
export function fileSrc(path: string): string {
  if (/^(data:|blob:|https?:)/i.test(path)) return path;
  return Capacitor.convertFileSrc(path);
}

export function totalSize(list: Array<{ size?: number }>): number {
  return list.reduce((sum, f) => sum + Math.max(0, f.size || 0), 0);
}
