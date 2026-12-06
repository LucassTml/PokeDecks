'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ImageOff } from 'lucide-react';
import { imagem } from '../lib/formato';

/** Proporção fixa de carta (63×88 mm): a página não pula enquanto a imagem carrega.
 * Nas listas (`zoom`, padrão da imagem pequena), parar o mouse sobre a carta abre a versão grande ao lado. */
export function CartaImagem({ base, nome, tamanho = 'low', className = '', prioridade = false, zoom = tamanho === 'low' }:
  { base: string | null; nome: string; tamanho?: 'low' | 'high'; className?: string; prioridade?: boolean; zoom?: boolean }) {
  const [falhou, setFalhou] = useState(false);
  const src = imagem(base, tamanho);
  const caixa = useRef<HTMLSpanElement>(null);
  const [ampliada, setAmpliada] = useState<DOMRect | null>(null);
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  const podeAmpliar = zoom && Boolean(src) && !falhou;

  const entrar = () => {
    if (!podeAmpliar || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const grande = imagem(base, 'high');
    if (grande) new Image().src = grande;      // começa a baixar enquanto o mouse ainda está decidindo
    clearTimeout(espera.current);
    espera.current = setTimeout(() => caixa.current && setAmpliada(caixa.current.getBoundingClientRect()), 280);
  };
  const sair = () => { clearTimeout(espera.current); setAmpliada(null); };
  useEffect(() => {
    if (!ampliada) return;
    window.addEventListener('scroll', sair, { passive: true, once: true });
    return () => window.removeEventListener('scroll', sair);
  }, [ampliada]);
  useEffect(() => () => clearTimeout(espera.current), []);

  return (
    <span ref={caixa} onPointerEnter={entrar} onPointerLeave={sair} className={`carta-viva relative block aspect-[63/88] overflow-hidden rounded-[4.5%] bg-muted ${className}`}>
      {src && !falhou ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={nome} loading={prioridade ? 'eager' : 'lazy'} decoding="async" fetchPriority={prioridade ? 'high' : 'auto'}
          onError={() => setFalhou(true)} className="h-full w-full object-cover" />
      ) : (
        <span role="img" aria-label={`Imagem indisponível de ${nome}`} className="flex h-full w-full flex-col items-center justify-center gap-1 p-1 text-center text-[10px] leading-tight text-ink-3">
          <ImageOff size={18} aria-hidden /><span className="line-clamp-3">{nome}</span>
        </span>
      )}
      {ampliada && createPortal(<Ampliada base={base} pequena={src!} junto={ampliada} />, document.body)}
    </span>
  );
}

/** Carta grande ao lado da miniatura (à direita; à esquerda se não couber), dentro da tela. Só enfeite: o mouse a atravessa. */
function Ampliada({ base, pequena, junto }: { base: string | null; pequena: string; junto: DOMRect }) {
  const largura = Math.min(340, Math.max(240, junto.width * 2.2), window.innerWidth * 0.42);
  const altura = largura * 88 / 63;
  const folga = 16;
  const cabeDireita = junto.right + folga + largura < window.innerWidth - 8;
  const esquerda = cabeDireita ? junto.right + folga : Math.max(8, junto.left - folga - largura);
  const topo = Math.min(Math.max(8, junto.top + junto.height / 2 - altura / 2), window.innerHeight - altura - 8);
  const [carregou, setCarregou] = useState(false);
  return (
    <span aria-hidden className="carta-ampliada pointer-events-none fixed z-50 block overflow-hidden rounded-[4.5%] bg-muted shadow-2xl ring-1 ring-black/10"
      style={{ left: esquerda, top: topo, width: largura, height: altura, transformOrigin: cabeDireita ? 'left center' : 'right center' }}>
      {/* A miniatura aparece na hora; a grande entra por cima quando chega. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={pequena} alt="" className="absolute inset-0 h-full w-full object-cover blur-[1px]" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={imagem(base, 'high') ?? pequena} alt="" onLoad={() => setCarregou(true)}
        className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${carregou ? 'opacity-100' : 'opacity-0'}`} />
    </span>
  );
}
