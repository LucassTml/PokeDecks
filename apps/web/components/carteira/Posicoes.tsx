'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ArrowLeftRight, HandCoins, Plus } from 'lucide-react';
import type { Posicao } from '../../lib/carteira';
import type { CartaDaCarteira } from '../../lib/carteiraDados';
import { acabamento, brl, IDIOMAS, num, numeroImpresso, semAcento, urlCarta } from '../../lib/formato';
import type { Mercado } from '../../lib/tipos';
import { CartaImagem } from '../CartaImagem';
import { Atualizado } from '../Tempo';
import { Selo, Sparkline, Variacao } from '../ui';
import type { Acao } from './Carteira';

export interface PosicaoExibida extends Posicao { carta: CartaDaCarteira; mercado: Mercado | undefined; preco: number | null; valor: number | null; lucro: number | null; pct: number | null }
const ORDENS = { valor: 'Maior valor', lucro: 'Maior lucro', perda: 'Maior perda', nome: 'Nome', recente: 'Mais recente' } as const;
type Ordem = keyof typeof ORDENS;
const COMPARAR: Record<Ordem, (a: PosicaoExibida, b: PosicaoExibida) => number> = {
  valor: (a, b) => (b.valor ?? -1) - (a.valor ?? -1), lucro: (a, b) => (b.lucro ?? -1e12) - (a.lucro ?? -1e12), perda: (a, b) => (a.lucro ?? 1e12) - (b.lucro ?? 1e12),
  nome: (a, b) => a.carta.nome.localeCompare(b.carta.nome, 'pt-BR'), recente: (a, b) => b.primeira.localeCompare(a.primeira),
};

export function Posicoes({ itens, agir }: { itens: PosicaoExibida[]; agir: (a: Acao) => void }) {
  const [ordem, setOrdem] = useState<Ordem>('valor');
  const [filtro, setFiltro] = useState('');
  const lista = itens.filter(p => semAcento(`${p.carta.nome} ${p.carta.nomeColecao} ${p.carta.numero}`).includes(semAcento(filtro))).sort(COMPARAR[ordem]);
  if (!itens.length) return <p className="sub">Você não tem cartas no momento. Suas saídas continuam em Lançamentos.</p>;
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2"><input className="field !w-auto min-w-40 flex-1" aria-label="Filtrar posições" placeholder="Filtrar por nome, coleção ou número" value={filtro} onChange={e => setFiltro(e.target.value)} />
        <select className="field !w-auto" aria-label="Ordenar posições" value={ordem} onChange={e => setOrdem(e.target.value as Ordem)}>{(Object.keys(ORDENS) as Ordem[]).map(o => <option key={o} value={o}>{ORDENS[o]}</option>)}</select></div>
      <ul className="panel divide-y divide-line">{lista.map(p => {
        const dados = { carta: p.carta, condicao: p.condicao, empresa: p.graduadora, nota: p.nota, preco: p.preco };
        return (
          <li key={p.chave} className="grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 p-3 sm:p-4 lg:grid-cols-[2.75rem_minmax(0,1.6fr)_minmax(0,1fr)_5rem_minmax(0,1fr)_auto] lg:items-center">
            <Link href={urlCarta(p.carta.carta, p.variante)} tabIndex={-1} aria-hidden><CartaImagem base={p.carta.imagem} nome="" className="w-11" /></Link>
            <div className="min-w-0">
              <Link href={urlCarta(p.carta.carta, p.variante)} className="block truncate text-sm font-medium hover:underline">{p.carta.nome}</Link>
              <p className="truncate text-xs text-ink-3">{p.carta.nomeColecao} · {numeroImpresso(p.carta.numero, p.carta.oficial)} · {IDIOMAS[p.carta.idioma]}</p>
              <p className="text-xs text-ink-2">{num(p.quantidade)}× {acabamento(p.carta.acabamento)} · {p.condicao}{p.graduadora && ` · ${p.graduadora} ${p.nota}`}</p>
              <div className="mt-1"><Selo nivel={p.mercado?.level ?? null} /></div>
            </div>
            <div className="text-right text-sm lg:order-4"><span className="block font-semibold">{p.valor == null ? (p.graduadora ? 'Graduada' : 'Sem cotação') : brl(p.valor)}</span>
              {p.lucro != null && <span className={`block text-xs ${p.lucro > 0 ? 'text-up' : p.lucro < 0 ? 'text-down' : 'text-ink-2'}`}>{p.lucro > 0 ? '+' : ''}{brl(p.lucro)}</span>}<Variacao valor={p.pct} /></div>
            <div className="col-span-2 col-start-2 text-xs text-ink-2 lg:order-2 lg:col-span-1 lg:col-start-auto"><p>Custo médio {brl(p.custo / p.quantidade)}</p><p>Preço atual {brl(p.preco, '–')}</p>{p.mercado && <Atualizado fonte={p.mercado.source} valor={p.mercado.captured_at} />}</div>
            <div className="hidden lg:order-3 lg:block"><Sparkline pontos={p.mercado?.sparkline} /></div>
            <div className="col-span-2 col-start-2 flex gap-1 lg:order-5 lg:col-span-1 lg:col-start-auto">
              {([['buy', 'Comprar mais', Plus], ['sell', 'Vender', HandCoins], ['trade', 'Trocar', ArrowLeftRight]] as const).map(([tipo, nome, Icone]) => (
                <button key={tipo} type="button" onClick={() => agir({ tipo, ...dados })} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs text-ink-2 hover:bg-muted hover:text-ink" aria-label={`${nome}: ${p.carta.nome}`}><Icone size={14} aria-hidden />{tipo === 'buy' ? 'Mais' : nome}</button>
              ))}
            </div>
          </li>
        );
      })}</ul>
      {lista.length === 0 && <p className="sub mt-3">Nenhuma posição corresponde ao filtro.</p>}
    </>
  );
}
