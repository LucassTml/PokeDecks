'use client';
import { useMemo, useState } from 'react';
import { FONTES, JANELA_VENDIDO, TIPOS_PRECO } from '../../lib/formato';
import type { PontoPreco, PontoVenda } from '../../lib/tipos';
import { Grafico, Periodos, type Periodo, type Serie } from '../Grafico';
import { Titulo } from '../ui';

const ORDEM = ['liga', 'tcgplayer', 'cardmarket', 'yuyutei'];

/** Uma série por fonte e tipo de preço. Vendas concluídas ficam tracejadas e separadas dos anúncios. */
export function montarSeries(historico: PontoPreco[], volume: PontoVenda[]): Serie[] {
  const series = new Map<string, Serie>();
  for (const p of historico) {
    // O preço vendido que vem junto das leituras é uma média da fonte (3 meses na Liga, 30 dias no Cardmarket), não a venda do dia.
    const resumo = p.kind === 'vendido';
    const id = resumo ? `${p.source}:vendido3m` : `${p.source}:${p.kind}`;
    const s = series.get(id) ?? { id, rotulo: `${FONTES[p.source] ?? p.source} · ${TIPOS_PRECO[p.kind] ?? p.kind}${resumo ? ` (${JANELA_VENDIDO[p.source] ?? 'média'})` : ''}`, cor: `--c-${p.source}`, pontos: [], faixa: !resumo, tracejada: resumo };
    s.pontos.push({ day: p.day, valor: p.brl, min: p.min_brl, max: p.max_brl });
    series.set(id, s);
  }
  for (const v of volume) {
    const id = `${v.source}:vendido`;
    const s = series.get(id) ?? { id, rotulo: `${FONTES[v.source] ?? v.source} · ${TIPOS_PRECO.vendido}`, cor: `--c-${v.source}`, pontos: [], tracejada: true };
    s.pontos.push({ day: v.day, valor: v.brl });
    series.set(id, s);
  }
  const peso = (s: Serie) => (ORDEM.indexOf(s.id.split(':')[0]) + 1 || 9) * 2 + (s.tracejada ? 1 : 0);
  return [...series.values()].sort((a, b) => peso(a) - peso(b));
}

/** Sem escolha do usuário: a fonte principal e, se ela ainda não tem histórico, a primeira que tem. */
export function seriesPadrao(series: Serie[]): string[] {
  if (!series.length) return [];
  const outra = series.find((s, i) => i > 0 && s.pontos.length > 1);
  return series[0].pontos.length > 1 || !outra ? [series[0].id] : [series[0].id, outra.id];
}

export function GraficoPreco({ historico, volume, internacionalEmIngles }: { historico: PontoPreco[]; volume: PontoVenda[]; internacionalEmIngles: boolean }) {
  const series = useMemo(() => montarSeries(historico, volume), [historico, volume]);
  const [periodo, setPeriodo] = useState<Periodo>('90');
  const [escolha, setEscolha] = useState<string[] | null>(null);
  const ativas = useMemo(() => (escolha ?? seriesPadrao(series)).filter(id => series.some(s => s.id === id)), [escolha, series]);
  const alternar = (id: string) => setEscolha(ativas.includes(id) ? (ativas.length > 1 ? ativas.filter(x => x !== id) : ativas) : [...ativas, id].slice(-2));
  const mostradas = useMemo(() => series.filter(s => ativas.includes(s.id)), [series, ativas]);
  const doVolume = useMemo(() => volume.filter(v => ativas.some(id => id.startsWith(`${v.source}:`))), [volume, ativas]);

  return (
    <section aria-labelledby="t-historico" className="panel p-4 sm:p-5">
      <Titulo id="t-historico" ajuda="A linha é o preço médio do dia e a faixa vai do menor ao maior preço. Todas as fontes estão em reais, com o câmbio da data da leitura." acao={<Periodos valor={periodo} trocar={setPeriodo} />}>Histórico de preço</Titulo>
      {series.length === 0 ? <p className="sub">Ainda não há leituras desta variante. O gráfico aparece depois da primeira coleta.</p> : (
        <>
          <div role="group" aria-label="Fontes do gráfico, até duas" className="mb-3 flex flex-wrap gap-2">
            {series.map(s => (
              <button key={s.id} type="button" aria-pressed={ativas.includes(s.id)} onClick={() => alternar(s.id)} className="chip !text-xs">
                <span aria-hidden className="size-2.5 rounded-full" style={{ background: `var(${s.cor})` }} />{s.rotulo}
              </button>
            ))}
          </div>
          <Grafico series={mostradas} volume={doVolume} periodo={periodo} rotulo="Histórico de preço em reais" />
          <p className="fine mt-2">
            {volume.length === 0 && 'Volume de vendas: nenhuma fonte ativa informa as vendas dia a dia desta carta. '}
            {internacionalEmIngles && series.some(s => /tcgplayer|cardmarket/.test(s.id)) && 'TCGplayer e Cardmarket cotam a versão em inglês desta carta.'}
          </p>
        </>
      )}
    </section>
  );
}
