import { useEffect, useRef } from 'react';

/**
 * Pilha do botão Voltar: o que foi aberto por último fecha primeiro.
 * "priority" = camadas por cima de tudo (editor, visualizador de anexos e suas folhas de
 * opções); elas fecham antes da leitura e da lista.
 */
const stack: Array<{ run: () => void; priority: boolean }> = [];

/** Enquanto `active`, o botão Voltar do Android chama `handler` em vez da ação padrão. */
export function useBackHandler(active: boolean, handler: () => void, options: { priority?: boolean } = {}): void {
  const ref = useRef(handler);
  ref.current = handler;
  const priority = Boolean(options.priority);
  useEffect(() => {
    if (!active) return;
    const entry = { run: () => ref.current(), priority };
    stack.push(entry);
    return () => {
      const i = stack.lastIndexOf(entry);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [active, priority]);
}

/** Chamado pelo botão Voltar: true se algo aberto foi fechado. */
export function runBackHandler(priorityOnly = false): boolean {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (priorityOnly && !stack[i].priority) continue;
    stack[i].run();
    return true;
  }
  return false;
}
