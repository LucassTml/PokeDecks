'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Dialogo({ titulo, fechar, children, largo = false }: { titulo: string; fechar: () => void; children: ReactNode; largo?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = ref.current;
    if (modal && !modal.open) modal.showModal();
    return () => modal?.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={titulo} onCancel={e => { e.preventDefault(); fechar(); }}
      onMouseDown={e => { if (e.target === ref.current) fechar(); }}
      className={`w-[calc(100%-2rem)] ${largo ? 'max-w-2xl' : 'max-w-md'} max-h-[90dvh] overflow-y-auto rounded-xl border border-line bg-surface p-0`}>
      <div className="p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="h2">{titulo}</h2>
          <button type="button" aria-label="Fechar" onClick={fechar} className="inline-flex size-10 items-center justify-center rounded-lg text-ink-2 hover:bg-muted"><X size={18} aria-hidden /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
