import { useEffect, useRef } from 'react';

/** Pilha do botão Voltar: o que foi aberto por último fecha primeiro (menu, seleção, busca...). */
const stack: Array<{ run: () => void }> = [];

/** Enquanto `active`, o botão Voltar do Android chama `handler` em vez da ação padrão. */
export function useBackHandler(active: boolean, handler: () => void): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return;
    const entry = { run: () => ref.current() };
    stack.push(entry);
    return () => {
      const i = stack.lastIndexOf(entry);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [active]);
}

/** Chamado pelo botão Voltar: true se algo aberto foi fechado. */
export function runBackHandler(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top.run();
  return true;
}
