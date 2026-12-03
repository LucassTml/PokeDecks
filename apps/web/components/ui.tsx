import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { AlertTriangle, CircleCheck, OctagonX, TrendingDown, TrendingUp } from 'lucide-react';
import { pct } from '../lib/formato';
import type { Nivel } from '../lib/tipos';
import { Ajuda } from './Ajuda';

export const botao = cva(
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors disabled:opacity-60 sm:min-h-10',
  { variants: { tipo: {
    primario: 'bg-accent text-accent-ink hover:opacity-90',
    secundario: 'border border-line-strong bg-surface text-ink hover:bg-muted',
    discreto: 'text-ink-2 hover:bg-muted hover:text-ink',
    perigo: 'border border-bad text-bad hover:bg-bad-soft',
  } }, defaultVariants: { tipo: 'primario' } });

export function Botao({ tipo, className, type = 'button', ...resto }: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof botao>) {
  return <button type={type} className={botao({ tipo, className })} {...resto} />;
}

const SELO: Record<Nivel, { icone: typeof CircleCheck; classe: string }> = {
  'Confiável': { icone: CircleCheck, classe: 'bg-ok-soft text-ok' },
  'Atenção': { icone: AlertTriangle, classe: 'bg-warn-soft text-warn' },
  'Não confiável': { icone: OctagonX, classe: 'bg-bad-soft text-bad' },
};
export function Selo({ nivel, score, parcial }: { nivel: Nivel | null; score?: number | null; parcial?: boolean | null }) {
  if (!nivel) return <span className="fine">Sem avaliação</span>;
  const { icone: Icone, classe } = SELO[nivel];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium ${classe}`}>
      <Icone size={13} aria-hidden />{nivel}{score != null && ` · ${score}`}{parcial && score != null && ' · parcial'}
    </span>
  );
}

export function Variacao({ valor, periodo, casas = 1 }: { valor: number | null | undefined; periodo?: string; casas?: number }) {
  if (valor == null) return <span className="text-xs text-ink-3">–{periodo && ` ${periodo}`}</span>;
  const classe = valor > 0 ? 'text-up' : valor < 0 ? 'text-down' : 'text-ink-2';
  const Icone = valor > 0 ? TrendingUp : valor < 0 ? TrendingDown : null;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium ${classe}`}>
      {Icone && <Icone size={13} aria-hidden />}{pct(valor, casas)}{periodo && <span className="font-normal text-ink-3">{periodo}</span>}
    </span>
  );
}

/** Mini-gráfico dos últimos 30 dias. Sem dois pontos não há tendência a mostrar. */
export function Sparkline({ pontos, largura = 72, altura = 24 }: { pontos: number[] | null | undefined; largura?: number; altura?: number }) {
  if (!pontos || pontos.length < 2) return <span className="inline-block text-xs text-ink-3" style={{ width: largura }} title="Histórico de 30 dias insuficiente">–</span>;
  const min = Math.min(...pontos), max = Math.max(...pontos), faixa = max - min || 1;
  const traco = pontos.map((p, i) => `${((i / (pontos.length - 1)) * (largura - 4) + 2).toFixed(1)},${(altura - 3 - ((p - min) / faixa) * (altura - 6)).toFixed(1)}`).join(' ');
  const subiu = pontos[pontos.length - 1] >= pontos[0];
  return (
    <svg width={largura} height={altura} viewBox={`0 0 ${largura} ${altura}`} role="img" aria-label={`Últimos 30 dias: ${subiu ? 'alta' : 'queda'}`} className="shrink-0">
      <polyline points={traco} fill="none" stroke={subiu ? 'var(--up)' : 'var(--down)'} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function Titulo({ children, ajuda, acao, nivel = 2, id }: { children: ReactNode; ajuda?: string; acao?: ReactNode; nivel?: 1 | 2; id?: string }) {
  const Tag = nivel === 1 ? 'h1' : 'h2';
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1.5"><Tag id={id} className={nivel === 1 ? 'h1' : 'h2'}>{children}</Tag>{ajuda && <Ajuda texto={ajuda} />}</div>
      {acao}
    </div>
  );
}

export function Vazio({ titulo, texto, children }: { titulo: string; texto?: string; children?: ReactNode }) {
  return (
    <div className="panel flex flex-col items-center gap-2 px-6 py-10 text-center">
      <p className="font-medium">{titulo}</p>
      {texto && <p className="sub max-w-md">{texto}</p>}
      {children && <div className="mt-2 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

export function Metrica({ rotulo, ajuda, children, detalhe }: { rotulo: string; ajuda?: string; children: ReactNode; detalhe?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="flex min-h-6 items-center gap-1 text-xs text-ink-2">{rotulo}{ajuda && <Ajuda texto={ajuda} />}</div>
      <div className="mt-1 text-lg font-semibold tracking-tight">{children}</div>
      {detalhe && <div className="mt-0.5 text-xs text-ink-3">{detalhe}</div>}
    </div>
  );
}

export const Osso = ({ className = '' }: { className?: string }) => <div className={`osso ${className}`} aria-hidden />;
