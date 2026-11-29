import React, { useEffect, useRef } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { SwipeSide } from '@/utils/swipe';
import { vibrate } from '@/utils/haptics';

export interface SwipeVisual {
  label: string;
  icon: LucideIcon;
  /** Classe de fundo (ex.: "bg-rose-600"). */
  bg: string;
}

interface Props {
  /** Ação revelada ao arrastar o dedo para a direita. */
  right?: SwipeVisual | null;
  /** Ação revelada ao arrastar o dedo para a esquerda. */
  left?: SwipeVisual | null;
  removesRight?: boolean;
  removesLeft?: boolean;
  /** Sem gesto de deslizar (ex.: durante a seleção). Toque e toque longo continuam. */
  disabled?: boolean;
  selected?: boolean;
  onSwipe: (side: SwipeSide) => void;
  onLongPress: () => void;
  onTap: () => void;
  children: React.ReactNode;
}

/** Distância (fração da largura) para a ação valer ao soltar o dedo. */
const THRESHOLD = 0.35;
const LONG_PRESS_MS = 450;
/** Movimento mínimo para decidir entre rolar a lista e deslizar o item. */
const SLOP = 8;
/** Faixa das bordas da tela reservada ao gesto "voltar" do Android. */
const EDGE = 24;

type Mode = 'idle' | 'pending' | 'swipe' | 'scroll';

/**
 * Item da lista com deslizar para os lados (ações configuráveis) e toque longo (seleção).
 * O movimento é aplicado direto no elemento (sem re-renderizar a lista a cada quadro).
 */
export const SwipeRow: React.FC<Props> = (p) => {
  const fgRef = useRef<HTMLDivElement>(null);
  const bgRightRef = useRef<HTMLDivElement>(null);
  const bgLeftRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(p);
  propsRef.current = p;
  const mounted = useRef(true);
  const g = useRef({
    pointerId: -1,
    x0: 0,
    y0: 0,
    dx: 0,
    width: 1,
    edge: false,
    armed: false,
    mode: 'idle' as Mode,
    suppressClick: false,
    longTimer: 0 as ReturnType<typeof setTimeout> | 0,
  });

  useEffect(
    () => () => {
      mounted.current = false;
      if (g.current.longTimer) clearTimeout(g.current.longTimer);
    },
    []
  );

  const setX = (x: number, animate: boolean) => {
    const el = fgRef.current;
    if (!el) return;
    el.style.transition = animate ? 'transform 180ms ease-out' : 'none';
    el.style.transform = x ? `translate3d(${x}px,0,0)` : '';
    if (bgRightRef.current) bgRightRef.current.style.opacity = x > 0 ? '1' : '0';
    if (bgLeftRef.current) bgLeftRef.current.style.opacity = x < 0 ? '1' : '0';
  };

  const setArmed = (armed: boolean) => {
    g.current.armed = armed;
    const flag = armed ? '1' : '0';
    if (bgRightRef.current) bgRightRef.current.dataset.armed = flag;
    if (bgLeftRef.current) bgLeftRef.current.dataset.armed = flag;
  };

  const clearLong = () => {
    if (g.current.longTimer) clearTimeout(g.current.longTimer);
    g.current.longTimer = 0;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const s = g.current;
    s.pointerId = e.pointerId;
    s.x0 = e.clientX;
    s.y0 = e.clientY;
    s.dx = 0;
    s.mode = 'pending';
    s.suppressClick = false;
    s.width = fgRef.current?.offsetWidth || window.innerWidth;
    s.edge = e.clientX < EDGE || e.clientX > window.innerWidth - EDGE;
    setArmed(false);
    clearLong();
    s.longTimer = setTimeout(() => {
      if (s.mode !== 'pending') return;
      s.mode = 'idle';
      s.suppressClick = true;
      vibrate('medium');
      propsRef.current.onLongPress();
    }, LONG_PRESS_MS);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (e.pointerId !== s.pointerId) return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (s.mode === 'pending') {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      clearLong();
      const P = propsRef.current;
      const horizontal = Math.abs(dx) > Math.abs(dy) * 1.2;
      const hasAction = dx > 0 ? Boolean(P.right) : Boolean(P.left);
      if (P.disabled || s.edge || !horizontal || !hasAction) {
        s.mode = 'scroll';
        return;
      }
      s.mode = 'swipe';
      try {
        fgRef.current?.setPointerCapture(e.pointerId);
      } catch {
        // sem captura, o gesto continua enquanto o dedo estiver sobre o item
      }
    }
    if (s.mode !== 'swipe') return;
    const P = propsRef.current;
    let x = dx;
    if (x > 0 && !P.right) x = 0;
    if (x < 0 && !P.left) x = 0;
    s.dx = x;
    setX(x, false);
    const armed = Math.abs(x) > s.width * THRESHOLD;
    if (armed !== s.armed) {
      setArmed(armed);
      if (armed) vibrate('light');
    }
  };

  const finish = (e: React.PointerEvent, cancelled: boolean) => {
    const s = g.current;
    if (e.pointerId !== s.pointerId) return;
    clearLong();
    if (s.mode === 'swipe') {
      s.suppressClick = true;
      const side: SwipeSide = s.dx > 0 ? 'right' : 'left';
      if (!cancelled && s.armed) {
        const removes = side === 'right' ? propsRef.current.removesRight : propsRef.current.removesLeft;
        setX(side === 'right' ? s.width : -s.width, true);
        setTimeout(() => {
          propsRef.current.onSwipe(side);
          if (!removes) setX(0, true);
          // Garantia: se o item não saiu da lista (ex.: erro), ele volta ao lugar.
          setTimeout(() => mounted.current && setX(0, true), 700);
        }, 170);
      } else {
        setX(0, true);
      }
    }
    s.mode = 'idle';
    s.pointerId = -1;
    setArmed(false);
  };

  const onClick = (e: React.MouseEvent) => {
    if (g.current.suppressClick) {
      g.current.suppressClick = false;
      e.preventDefault();
      return;
    }
    propsRef.current.onTap();
  };

  const RightIcon = p.right?.icon;
  const LeftIcon = p.left?.icon;

  return (
    <div className="relative overflow-hidden">
      {p.right && RightIcon && (
        <div
          ref={bgRightRef}
          aria-hidden
          style={{ opacity: 0 }}
          className={`swipe-bg absolute inset-0 flex items-center gap-2 pl-6 text-white text-sm font-semibold ${p.right.bg}`}
        >
          <RightIcon className="swipe-icon w-5 h-5" />
          <span>{p.right.label}</span>
        </div>
      )}
      {p.left && LeftIcon && (
        <div
          ref={bgLeftRef}
          aria-hidden
          style={{ opacity: 0 }}
          className={`swipe-bg absolute inset-0 flex items-center justify-end gap-2 pr-6 text-white text-sm font-semibold ${p.left.bg}`}
        >
          <span>{p.left.label}</span>
          <LeftIcon className="swipe-icon w-5 h-5" />
        </div>
      )}
      <div
        ref={fgRef}
        role="button"
        tabIndex={0}
        aria-pressed={p.selected || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => finish(e, false)}
        onPointerCancel={(e) => finish(e, true)}
        onClick={onClick}
        onKeyDown={(e) => e.key === 'Enter' && propsRef.current.onTap()}
        onContextMenu={(e) => e.preventDefault()}
        className={`swipe-row relative ${p.selected ? 'bg-selected' : 'bg-bg-app active:bg-bg-hover'}`}
      >
        {p.children}
      </div>
    </div>
  );
};
