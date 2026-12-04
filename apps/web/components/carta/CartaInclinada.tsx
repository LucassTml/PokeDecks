'use client';
import { useRef, type PointerEvent, type ReactNode } from 'react';

/** Inclina o conteúdo acompanhando o ponteiro (mouse ou dedo), como uma carta na mão. Sai sozinho ao tirar o ponteiro. */
export function CartaInclinada({ children }: { children: ReactNode }) {
  const caixa = useRef<HTMLDivElement>(null);
  function mover(e: PointerEvent<HTMLDivElement>) {
    const el = caixa.current;
    if (!el || e.pointerType === 'touch') return;
    const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty('--ry', `${(x - 0.5) * 16}deg`);
    el.style.setProperty('--rx', `${(0.5 - y) * 16}deg`);
    el.style.setProperty('--gx', `${x * 100}%`);
    el.style.setProperty('--gy', `${y * 100}%`);
    el.dataset.ativa = '';
  }
  function sair() {
    const el = caixa.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    delete el.dataset.ativa;
  }
  return <div ref={caixa} onPointerMove={mover} onPointerLeave={sair} className="carta-3d relative">{children}</div>;
}
