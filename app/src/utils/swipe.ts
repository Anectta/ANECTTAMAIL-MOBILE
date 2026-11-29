/** Ação de um gesto de deslizar na lista. */
export type SwipeAction = 'archive' | 'delete' | 'read' | 'flag' | 'none';

/** "right" = dedo para a direita; "left" = dedo para a esquerda. */
export type SwipeSide = 'right' | 'left';

export const SWIPE_ACTIONS: ReadonlyArray<SwipeAction> = ['archive', 'delete', 'read', 'flag', 'none'];

export const SWIPE_OPTIONS: ReadonlyArray<{ id: SwipeAction; label: string }> = [
  { id: 'archive', label: 'Arquivar' },
  { id: 'delete', label: 'Excluir' },
  { id: 'read', label: 'Marcar como lida / não lida' },
  { id: 'flag', label: 'Estrela' },
  { id: 'none', label: 'Nada' },
];

export interface SwipeContext {
  /** A conta tem pasta de arquivo e a pasta aberta não é ela. */
  canArchive: boolean;
  inTrash: boolean;
  seen: boolean;
  flagged: boolean;
}

export interface EffectiveSwipe {
  action: Exclude<SwipeAction, 'none'>;
  label: string;
  /** A mensagem sai da lista (arquivar/excluir) ou continua nela (lida/estrela). */
  removes: boolean;
}

/**
 * O que o gesto faz nesta mensagem. Sem pasta de arquivo (comum em provedores brasileiros),
 * "Arquivar" vira "Marcar como lida", e o ícone mostra isso antes de soltar o dedo.
 */
export function effectiveSwipe(action: SwipeAction, ctx: SwipeContext): EffectiveSwipe | null {
  const a = action === 'archive' && !ctx.canArchive ? 'read' : action;
  switch (a) {
    case 'archive':
      return { action: 'archive', label: 'Arquivar', removes: true };
    case 'delete':
      return { action: 'delete', label: ctx.inTrash ? 'Excluir de vez' : 'Excluir', removes: true };
    case 'read':
      return { action: 'read', label: ctx.seen ? 'Não lida' : 'Lida', removes: false };
    case 'flag':
      return { action: 'flag', label: ctx.flagged ? 'Tirar estrela' : 'Estrela', removes: false };
    default:
      return null;
  }
}
