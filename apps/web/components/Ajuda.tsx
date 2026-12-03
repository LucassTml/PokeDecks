'use client';
import { useEffect, useId, useRef, useState } from 'react';

/** Ícone "?" com explicação curta. Abre com mouse, toque ou teclado e fecha com Esc. */
export function Ajuda({ texto, rotulo = 'O que é isto?' }: { texto: string; rotulo?: string }) {
  const [aberto, setAberto] = useState(false);
  const [lado, setLado] = useState('left-0');
  const caixa = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('pointerdown', fora);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);
  function abrir() {
    const x = caixa.current?.getBoundingClientRect().left ?? 0;
    setLado(x > window.innerWidth - 270 ? 'right-0' : 'left-0');
    setAberto(v => !v);
  }
  return (
    <span ref={caixa} className="relative inline-flex">
      <button type="button" onClick={abrir} aria-expanded={aberto} aria-controls={id} aria-label={rotulo}
        className="inline-flex size-6 items-center justify-center rounded-full text-xs font-medium text-ink-3 hover:bg-muted hover:text-ink">
        <span aria-hidden className="flex size-4 items-center justify-center rounded-full border border-current text-[10px] leading-none">?</span>
      </button>
      <span id={id} role="status" hidden={!aberto}
        className={`absolute top-7 z-40 w-64 rounded-lg border border-line bg-surface p-3 text-left text-xs font-normal leading-relaxed text-ink-2 shadow-sm ${lado}`}>{aberto && texto}</span>
    </span>
  );
}
