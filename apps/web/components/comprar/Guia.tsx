import Link from 'next/link';
import { Clock, Hourglass, Minus, Tag, TrendingDown } from 'lucide-react';
import { brl, decimal, IDIOMAS, numeroImpresso, raridade, urlCarta } from '../../lib/formato';
import type { GuiaCompra } from '../../lib/tipos';
import { CartaImagem } from '../CartaImagem';
import { Tempo } from '../Tempo';
import { Selo } from '../ui';

export const REFERENCIAS: Record<string, string> = {
  vendas_3m: 'média vendida na Liga em 3 meses',
  justo_vendas: 'preço justo, calculado das vendas',
  mediana_30: 'mediana do menor preço da Liga em 30 dias',
};
const ATUAL: Record<string, string> = { nm: 'menor quase nova', geral: 'menor de qualquer estado' };
// Verde e vermelho ficam para alta, baixa e selo: aqui a situação usa a cor de destaque e o neutro, sempre com texto.
const SITUACAO: Record<GuiaCompra['status'], { texto: string; icone: typeof Tag; classe: string }> = {
  bom: { texto: 'Preço bom agora', icone: Tag, classe: 'border-accent bg-accent-soft text-accent' },
  perto: { texto: 'Perto do preço bom', icone: TrendingDown, classe: 'border-line-strong text-ink' },
  acima: { texto: 'Acima do preço bom', icone: Minus, classe: 'border-line text-ink-2' },
  sem_referencia: { texto: 'Sem referência brasileira', icone: Clock, classe: 'border-line text-ink-3' },
  sem_preco: { texto: 'Sem preço na Liga', icone: Clock, classe: 'border-line text-ink-3' },
};
export const ORDEM: GuiaCompra['status'][] = ['bom', 'perto', 'acima', 'sem_referencia', 'sem_preco'];
const pctInteiro = (n: number) => `${decimal(Math.abs(n) * 100, 0)}%`;

export function Situacao({ status }: { status: GuiaCompra['status'] }) {
  const s = SITUACAO[status];
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${s.classe}`}><s.icone size={13} aria-hidden />{s.texto}</span>;
}

/** Uma frase que diz o que fazer, com o número que a sustenta. */
export function explicar(g: GuiaCompra): string {
  if (g.status === 'sem_preco') return 'Ainda sem leitura da Liga para esta carta.';
  if (g.status === 'sem_referencia') return 'A Liga ainda não publicou vendas desta carta e há menos de 3 dias de leituras. O PokeDecks lê a página dela e completa sozinho.';
  const falta = g.current_brl! / g.good_brl! - 1;
  if (g.status === 'bom') return `Até ${brl(g.good_brl)} é preço bom, e hoje está ${falta < 0 ? `${pctInteiro(falta)} abaixo disso` : 'nesse valor'}.`;
  return `Preço bom: até ${brl(g.good_brl)}. Falta cair ${pctInteiro(1 - g.good_brl! / g.current_brl!)}.`;
}

export function lancamento(g: GuiaCompra): string | null {
  if (g.launch_day == null || g.expected_change == null) return null;
  const tipo = g.rarity ? `cartas ${raridade(g.rarity)}` : 'as cartas desta raridade';
  return g.wait
    ? `Coleção lançada há ${g.launch_day} dias: ${tipo} costumam cair mais ${pctInteiro(g.expected_change)} até o dia 120. Espere para comprar.`
    : `Coleção lançada há ${g.launch_day} dias: pela curva das coleções anteriores, ${tipo} já estão perto do patamar.`;
}

/** Linha do guia: preço atual, preço bom, situação e o motivo. */
export function ItemGuia({ g, alvo, acao }: { g: GuiaCompra; alvo?: number | null; acao?: React.ReactNode }) {
  const nota = lancamento(g);
  return (
    <li className="flex flex-wrap items-start gap-3 p-3 sm:flex-nowrap">
      <Link href={urlCarta(g.id, g.variant_id)} prefetch={false} className="group flex min-w-0 flex-1 items-start gap-3">
        <CartaImagem base={g.image} nome="" className="w-14 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium group-hover:underline">{g.name}</span>
          <span className="block truncate text-xs text-ink-3">{g.set_name} · {numeroImpresso(g.number, g.official)} · {IDIOMAS[g.language]}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-2"><Situacao status={g.status} /><Selo nivel={g.level} score={g.score} /></span>
          <span className="mt-1.5 block text-xs text-ink-2">{explicar(g)}</span>
          {g.reference_kind && <span className="block text-xs text-ink-3">Referência: {REFERENCIAS[g.reference_kind]}, {brl(g.reference_brl)}.</span>}
          {nota && <span className="mt-1 flex items-start gap-1 text-xs text-ink-2">{g.wait ? <Hourglass size={13} aria-hidden className="mt-px shrink-0" /> : null}{nota}</span>}
        </span>
      </Link>
      <span className="ml-auto flex shrink-0 flex-col items-end gap-1 text-right">
        <span className="text-sm font-semibold tabular-nums">{brl(g.current_brl, '–')}</span>
        {g.current_kind && <span className="fine">{ATUAL[g.current_kind]}{g.current_at ? <> · <Tempo valor={g.current_at} /></> : null}</span>}
        {alvo != null && <span className="fine">Seu alvo: {brl(alvo)}</span>}
        {acao}
      </span>
    </li>
  );
}

/** Grade das coleções novas: imagem grande, preço e o que a curva diz. */
export function GradeGuia({ itens }: { itens: GuiaCompra[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
      {itens.map(g => (
        <li key={g.variant_id} className="min-w-0">
          <Link href={urlCarta(g.id, g.variant_id)} prefetch={false} className="group block">
            <CartaImagem base={g.image} nome={g.name} />
            <span className="mt-2 block truncate text-sm font-medium group-hover:underline">{g.name}</span>
            <span className="block truncate text-xs text-ink-3">{numeroImpresso(g.number, g.official)} · {raridade(g.rarity)}</span>
            <span className="mt-1 block text-sm font-semibold tabular-nums">{brl(g.current_brl, '–')}</span>
            <span className="mt-1 flex flex-wrap gap-1">
              {g.status === 'bom' && <Situacao status="bom" />}
              {g.wait != null && g.expected_change != null && (
                <span className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-xs text-ink-2">
                  {g.wait ? <><Hourglass size={12} aria-hidden />Espere: −{pctInteiro(g.expected_change)}</> : 'Perto do patamar'}
                </span>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
