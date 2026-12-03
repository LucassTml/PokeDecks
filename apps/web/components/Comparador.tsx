'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { carregarCarta, type DadosCarta } from '../lib/dados';
import { brl, FONTES, IDIOMAS, numeroImpresso, raridade, urlCarta } from '../lib/formato';
import { Busca } from './Busca';
import { CartaImagem } from './CartaImagem';
import { montarSeries, seriesPadrao } from './carta/GraficoPreco';
import { Grafico, Periodos, type Periodo, type Serie } from './Grafico';
import { Atualizado } from './Tempo';
import { Osso, Selo, Titulo, Variacao } from './ui';

const CORES = ['--c-liga', '--c-tcgplayer'];
const principal = (d: DadosCarta) => d.variantes.find(v => v.is_primary) ?? d.variantes[0];

function Lado({ lado, dados, carregando, trocar, limpar }: { lado: string; dados: DadosCarta | null; carregando: boolean; trocar: (id: string) => void; limpar: () => void }) {
  if (carregando) return <Osso className="h-72" />;
  if (!dados) return <div className="panel flex min-h-40 flex-col justify-center gap-3 p-4"><p className="text-sm font-medium">Escolha a carta {lado}</p><Busca rotulo={`Buscar carta ${lado}`} aoEscolher={c => trocar(c.id)} /></div>;
  const c = dados.carta, v = principal(dados), m = dados.mercado.find(x => x.variant_id === v?.id);
  const linha = (rotulo: string, valor: ReactNode) => <div className="flex items-baseline justify-between gap-3 border-t border-line py-2 text-sm"><dt className="text-ink-2">{rotulo}</dt><dd className="text-right">{valor}</dd></div>;
  return (
    <article className="panel p-4" aria-label={c.name}>
      <div className="flex gap-3">
        <CartaImagem base={c.image} nome={c.name} className="w-20 shrink-0 sm:w-28" />
        <div className="min-w-0 flex-1"><Link href={urlCarta(c.id)} className="block font-semibold hover:underline">{c.name}</Link><p className="fine">{c.set_name} · {numeroImpresso(c.number, c.official)} · {IDIOMAS[c.language]}</p>
          <p className="mt-2 text-xl font-semibold">{brl(m?.price_brl)}</p><Atualizado fonte={m?.source ?? null} valor={m?.captured_at ?? null} /><div className="mt-2"><Selo nivel={m?.level ?? null} score={m?.score} parcial={m?.partial} /></div></div>
        <button type="button" aria-label={`Trocar carta ${lado}`} onClick={limpar} className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-2 hover:bg-muted"><X size={17} aria-hidden /></button>
      </div>
      <dl className="mt-4">
        {linha('7 dias', <Variacao valor={m?.change_7} />)}{linha('30 dias', <Variacao valor={m?.change_30} />)}{linha('Preço justo', brl(m?.fair_brl, '–'))}
        {linha('Menor na Liga', brl(m?.liga_nm_min_brl ?? m?.liga_min_brl, '–'))}{linha('Internacional', brl(m?.international_brl, '–'))}{linha('Japão', brl(m?.japan_brl, '–'))}
        {linha('Raridade', raridade(c.rarity))}{linha('Fonte principal', m ? FONTES[m.source] : '–')}
      </dl>
      {m && m.reasons.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-ink-2">{m.reasons.map(r => <li key={r}>{r}</li>)}</ul>}
    </article>
  );
}

export function Comparador() {
  const rota = useRouter();
  const busca = useSearchParams();
  const ids = [busca.get('a'), busca.get('b')] as const;
  const [dados, setDados] = useState<Record<string, DadosCarta | null>>({});
  const [periodo, setPeriodo] = useState<Periodo>('90');
  useEffect(() => {
    for (const id of ids) if (id && !(id in dados)) carregarCarta(id).then(d => setDados(x => ({ ...x, [id]: d })), () => setDados(x => ({ ...x, [id]: null })));
  }, [ids[0], ids[1], dados]); // eslint-disable-line react-hooks/exhaustive-deps
  const ir = (a: string | null, b: string | null) => rota.replace(`/comparar?${new URLSearchParams([['a', a], ['b', b]].filter((p): p is [string, string] => Boolean(p[1])))}`, { scroll: false });
  const lados = ids.map(id => (id ? dados[id] ?? null : null));
  const series = useMemo(() => lados.flatMap((d, i): Serie[] => {
    const v = d && principal(d);
    if (!d || !v) return [];
    const todas = montarSeries(d.historico.filter(p => p.variant_id === v.id), []);
    // Usa a série com mais histórico: comparar uma linha com um ponto isolado não ajuda.
    const melhor = [...todas].sort((a, b) => b.pontos.length - a.pontos.length)[0] ?? todas.find(s => s.id === seriesPadrao(todas)[0]);
    return melhor ? [{ ...melhor, id: `${i}`, rotulo: `${d.carta.name} (${FONTES[melhor.id.split(':')[0]]})`, cor: CORES[i], faixa: false }] : [];
  }), [lados[0], lados[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 md:grid-cols-2">{([0, 1] as const).map(i => <Lado key={i} lado={i ? 'B' : 'A'} dados={lados[i]} carregando={Boolean(ids[i]) && !(ids[i]! in dados)}
        trocar={id => ir(i ? ids[0] : id, i ? id : ids[1])} limpar={() => ir(i ? ids[0] : null, i ? null : ids[1])} />)}</div>
      {series.length > 0 && <section aria-labelledby="t-comp" className="panel p-4 sm:p-5"><Titulo id="t-comp" acao={<Periodos valor={periodo} trocar={setPeriodo} />}>Histórico</Titulo><Grafico series={series} periodo={periodo} rotulo="Comparação de preço em reais" /></section>}
    </div>
  );
}
