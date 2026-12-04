'use client';
import { useState } from 'react';
import { ImageOff } from 'lucide-react';
import { imagem } from '../lib/formato';

/** Proporção fixa de carta (63×88 mm): a página não pula enquanto a imagem carrega. */
export function CartaImagem({ base, nome, tamanho = 'low', className = '', prioridade = false }:
  { base: string | null; nome: string; tamanho?: 'low' | 'high'; className?: string; prioridade?: boolean }) {
  const [falhou, setFalhou] = useState(false);
  const src = imagem(base, tamanho);
  return (
    <span className={`carta-viva relative block aspect-[63/88] overflow-hidden rounded-[4.5%] bg-muted ${className}`}>
      {src && !falhou ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={nome} loading={prioridade ? 'eager' : 'lazy'} decoding="async" fetchPriority={prioridade ? 'high' : 'auto'}
          onError={() => setFalhou(true)} className="h-full w-full object-cover" />
      ) : (
        <span role="img" aria-label={`Imagem indisponível de ${nome}`} className="flex h-full w-full flex-col items-center justify-center gap-1 p-1 text-center text-[10px] leading-tight text-ink-3">
          <ImageOff size={18} aria-hidden /><span className="line-clamp-3">{nome}</span>
        </span>
      )}
    </span>
  );
}
