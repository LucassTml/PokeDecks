import Link from 'next/link';
import { brl, FONTES, IDIOMAS, pct, urlCarta } from '../../lib/formato';
import type { Oportunidade } from '../../lib/tipos';
import { CartaImagem } from '../CartaImagem';
import { Tempo } from '../Tempo';
import { Selo, Sparkline } from '../ui';

export function ListaOportunidades({ itens, vazio }: { itens: Oportunidade[]; vazio: string }) {
  if (!itens.length) return <p className="sub panel p-4">{vazio}</p>;
  return (
    <ul className="panel divide-y divide-line overflow-hidden">
      {itens.map(o => (
        <li key={o.variant_id + o.opportunity}>
          <Link href={urlCarta(o.id, o.variant_id)} prefetch={false} className="flex items-center gap-3 px-3 py-3 hover:bg-muted">
            <CartaImagem base={o.image} nome="" className="w-11 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{o.name}</span>
              <span className="block truncate text-xs text-ink-3">{o.set_name} · {o.number} · {IDIOMAS[o.language]}</span>
              <span className="mt-1 block text-xs text-ink-2">{o.reason}</span>
              <span className="mt-1 flex flex-wrap items-center gap-2"><Selo nivel={o.level} score={o.score} /><span className="fine">{FONTES[o.opportunity_source] ?? o.opportunity_source} · <Tempo valor={o.captured_at} /></span></span>
            </span>
            <span className="hidden sm:block"><Sparkline pontos={o.sparkline} /></span>
            <span className="shrink-0 text-right"><span className="block text-sm font-semibold">{brl(o.opportunity_brl)}</span><span className="block text-xs text-ink-3 line-through">{brl(o.reference_brl)}</span><span className="block text-xs font-medium text-ink-2">{pct(-o.discount, 0)}</span></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
