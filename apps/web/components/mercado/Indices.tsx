'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { decimal, num, somarDias } from '../../lib/formato';
import { indice } from '../../lib/dados';
import type { PontoIndice } from '../../lib/tipos';
import { Grafico, Periodos, type Periodo, type Serie } from '../Grafico';
import { Osso, Sparkline, Variacao } from '../ui';

const fator = (n: number) => decimal(n, 1);
export function variacaoEm(pontos: PontoIndice[], dias: number): number | null {
  const ultimo = pontos.at(-1);
  if (!ultimo) return null;
  const alvo = somarDias(ultimo.day, -dias);
  const antes = pontos.filter(p => p.day <= alvo).at(-1);
  return antes ? ultimo.value / antes.value - 1 : null;
}

export function IndiceResumo({ pontos }: { pontos: PontoIndice[] }) {
  const ultimo = pontos[pontos.length - 1];
  return (
    <Link href={`/mercado?indice=${encodeURIComponent(ultimo.key)}#indices`} className="panel flex items-center justify-between gap-3 p-4 hover:bg-muted">
      <span className="min-w-0"><span className="block truncate text-sm text-ink-2">{ultimo.label}</span><span className="mt-0.5 block text-xl font-semibold tracking-tight">{fator(ultimo.value)}</span>
        <span className="mt-0.5 flex gap-3"><Variacao valor={variacaoEm(pontos, 7)} periodo="7 d" /><Variacao valor={variacaoEm(pontos, 30)} periodo="30 d" /></span></span>
      <Sparkline pontos={pontos.slice(-30).map(p => p.value)} largura={80} altura={32} />
    </Link>
  );
}

const CORES = ['--c-liga', '--c-tcgplayer'];
/** Até dois índices sobrepostos, ambos em base 100. */
export function Indices({ opcoes }: { opcoes: { key: string; label: string; grupo: string }[] }) {
  const inicial = useSearchParams().get('indice') ?? 'top100';
  const [chaves, setChaves] = useState<string[]>([opcoes.some(o => o.key === inicial) ? inicial : opcoes[0]?.key].filter(Boolean));
  const [dados, setDados] = useState<Record<string, PontoIndice[]>>({});
  const [periodo, setPeriodo] = useState<Periodo>('365');
  useEffect(() => {
    for (const c of chaves) if (!dados[c]) void indice(c).then(p => setDados(d => ({ ...d, [c]: p })), () => setDados(d => ({ ...d, [c]: [] })));
  }, [chaves, dados]);
  const series: Serie[] = useMemo(() => chaves.filter(c => dados[c]).map((c, i) => ({
    id: c, rotulo: opcoes.find(o => o.key === c)?.label ?? c, cor: CORES[i], pontos: dados[c].map(p => ({ day: p.day, valor: p.value })),
  })), [chaves, dados, opcoes]);
  const grupos = [...new Set(opcoes.map(o => o.grupo))];
  const seletor = (i: number) => (
    <label className="label min-w-0 flex-1">{i ? 'Comparar com' : 'Índice'}
      <select className="field" value={chaves[i] ?? ''} onChange={e => setChaves(i ? [chaves[0], e.target.value].filter(Boolean) : [e.target.value, chaves[1]].filter(Boolean))}>
        {i === 1 && <option value="">Nenhum</option>}
        {grupos.map(g => <optgroup key={g} label={g}>{opcoes.filter(o => o.grupo === g && o.key !== chaves[1 - i]).map(o => <option key={o.key} value={o.key}>{o.label}</option>)}</optgroup>)}
      </select></label>
  );
  if (!opcoes.length) return <p className="sub panel p-4">Os índices aparecem depois que houver leituras de várias cartas em datas diferentes.</p>;
  const ultimo = dados[chaves[0]]?.at(-1);
  return (
    <div className="panel p-4 sm:p-5">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">{seletor(0)}{seletor(1)}</div>
      <div className="mb-3 flex justify-end"><Periodos valor={periodo} trocar={setPeriodo} /></div>
      {series.length ? <Grafico series={series} periodo={periodo} formato={fator} formatoEixo={fator} rotulo="Índices de mercado, base 100" /> : <Osso className="h-72" />}
      {ultimo && <p className="fine mt-2">Base 100 na primeira data. {num(ultimo.members)} cartas no último ponto. Preço da fonte principal de cada carta.</p>}
    </div>
  );
}
