import Link from 'next/link';
import { brl, IDIOMAS, numeroImpresso, raridade, urlCarta } from '../lib/formato';
import type { CartaLista } from '../lib/tipos';
import { CartaImagem } from './CartaImagem';
import { Atualizado } from './Tempo';
import { Selo, Sparkline, Variacao } from './ui';

/** Linha compacta: imagem, nome, mini-gráfico, preço e variação. */
export function ListaCartas({ cartas, periodo = 'change_7' }: { cartas: CartaLista[]; periodo?: 'change_7' | 'change_30' }) {
  return (
    <ul className="panel divide-y divide-line overflow-hidden">
      {cartas.map(c => (
        <li key={c.id}>
          <Link href={urlCarta(c.id, c.variant_id)} prefetch={false} className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted">
            <CartaImagem base={c.image} nome="" className="w-9 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{c.name}</span>
              <span className="block truncate text-xs text-ink-3">{c.set_name} · {numeroImpresso(c.number, c.official)} · {IDIOMAS[c.language]}</span>
            </span>
            <span className="hidden sm:block"><Sparkline pontos={c.sparkline} /></span>
            <span className="shrink-0 text-right"><span className="block text-sm font-medium">{brl(c.price_brl)}</span><Variacao valor={c[periodo]} periodo={periodo === 'change_7' ? '7 d' : '30 d'} /></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Grade com a imagem como protagonista. `acao` recebe um botão extra por carta (ex.: adicionar à carteira). */
/** Na grade a carta já aparece grande: o zoom ao passar o mouse fica só para as miniaturas (listas, início). */
export function GradeCartas({ cartas, mostrarColecao = false, acao }: { cartas: CartaLista[]; mostrarColecao?: boolean; acao?: (c: CartaLista) => React.ReactNode }) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {cartas.map((c, i) => (
        <li key={c.id} className="min-w-0 [content-visibility:auto] [contain-intrinsic-size:auto_340px]">
          <Link href={urlCarta(c.id, c.variant_id)} prefetch={false} className="group block">
            <CartaImagem base={c.image} nome={c.name} prioridade={i < 5} zoom={false} />
            <span className="mt-2 block truncate text-sm font-medium group-hover:underline">{c.name}</span>
            <span className="block truncate text-xs text-ink-3">{mostrarColecao ? `${c.set_name} · ` : ''}{numeroImpresso(c.number, c.official)} · {IDIOMAS[c.language]}</span>
            <span className="block truncate text-xs text-ink-3">{raridade(c.rarity)}</span>
            <span className="mt-1.5 flex items-center justify-between gap-2"><span className="font-semibold">{brl(c.price_brl)}</span><Sparkline pontos={c.sparkline} largura={56} altura={20} /></span>
          </Link>
          <span className="mt-1 flex flex-wrap items-center justify-between gap-1">
            {c.level ? <Selo nivel={c.level} /> : <span />}
            <Variacao valor={c.change_7} periodo="7 d" />
          </span>
          <span className="mt-0.5 block truncate"><Atualizado fonte={c.source} valor={c.captured_at} /></span>
          {acao?.(c)}
        </li>
      ))}
    </ul>
  );
}
