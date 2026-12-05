'use client';
import { useMemo, useState } from 'react';
import { brl, FONTES, JANELA_VENDIDO, NOME_CONDICAO, pct, TIPOS_PRECO } from '../../lib/formato';
import type { PontoEstado, PontoPreco, PontoVenda, PrecoAtual } from '../../lib/tipos';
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

const ESTADOS = ['NM', 'SP', 'MP', 'HP', 'D'];

/** Uma linha por estado de conservação na Liga: o menor anúncio do dia, que é quanto custa comprar naquele estado. */
export function seriesPorEstado(estados: PontoEstado[]): Serie[] {
  return ESTADOS.map(e => ({
    id: `estado:${e}`, rotulo: `${e} · ${NOME_CONDICAO[e]}`, cor: `--c-${e.toLowerCase()}`,
    pontos: estados.filter(p => p.condition === e).map(p => ({ day: p.day, valor: p.min_brl ?? p.brl })),
  })).filter(s => s.pontos.length > 0);
}

/** Preço atual de cada estado na Liga e a diferença para o quase nova (NM). */
export function resumoEstados(precos: PrecoAtual[]) {
  const linhas = ESTADOS.flatMap(e => {
    const p = precos.find(x => x.source === 'liga' && x.kind === 'pedido' && x.condition === e);
    return p ? [{ estado: e, menor: p.min_brl ?? p.brl, medio: p.brl, anuncios: p.offers }] : [];
  });
  const nm = linhas.find(l => l.estado === 'NM')?.menor;
  return linhas.map(l => ({ ...l, diferenca: nm && l.estado !== 'NM' ? l.menor / nm - 1 : null }));
}

/** Sem escolha do usuário: a fonte principal e, se ela ainda não tem histórico, a primeira que tem. */
export function seriesPadrao(series: Serie[]): string[] {
  if (!series.length) return [];
  const outra = series.find((s, i) => i > 0 && s.pontos.length > 1);
  return series[0].pontos.length > 1 || !outra ? [series[0].id] : [series[0].id, outra.id];
}

export function GraficoPreco({ historico, volume, estados, precos, internacionalEmIngles }: {
  historico: PontoPreco[]; volume: PontoVenda[]; estados: PontoEstado[]; precos: PrecoAtual[]; internacionalEmIngles: boolean;
}) {
  const series = useMemo(() => montarSeries(historico, volume), [historico, volume]);
  const porEstado = useMemo(() => seriesPorEstado(estados), [estados]);
  const resumo = useMemo(() => resumoEstados(precos), [precos]);
  // Com histórico por estado, o gráfico já abre comparando NM, SP e os demais.
  const [modo, setModo] = useState<'fonte' | 'estado'>(porEstado.some(s => s.pontos.length > 1) ? 'estado' : 'fonte');
  const [periodo, setPeriodo] = useState<Periodo>('90');
  const [escolha, setEscolha] = useState<string[] | null>(null);
  const ativas = useMemo(() => (escolha ?? seriesPadrao(series)).filter(id => series.some(s => s.id === id)), [escolha, series]);
  const alternar = (id: string) => setEscolha(ativas.includes(id) ? (ativas.length > 1 ? ativas.filter(x => x !== id) : ativas) : [...ativas, id].slice(-2));
  const mostradas = useMemo(() => series.filter(s => ativas.includes(s.id)), [series, ativas]);
  const doVolume = useMemo(() => volume.filter(v => ativas.some(id => id.startsWith(`${v.source}:`))), [volume, ativas]);

  return (
    <section aria-labelledby="t-historico" className="panel p-4 sm:p-5">
      <Titulo id="t-historico" ajuda="Por fonte: a linha é o preço médio do dia e a faixa vai do menor ao maior preço. Por estado: o menor anúncio da Liga em cada estado de conservação. Tudo em reais, com o câmbio da data da leitura." acao={<Periodos valor={periodo} trocar={setPeriodo} />}>Histórico de preço</Titulo>
      <div role="group" aria-label="Comparar" className="mb-3 inline-flex rounded-lg border border-line p-0.5 text-sm">
        {([['fonte', 'Por fonte'], ['estado', 'Por estado (NM, SP…)']] as const).map(([valor, nome]) => (
          <button key={valor} type="button" aria-pressed={modo === valor} onClick={() => setModo(valor)}
            className={`min-h-9 rounded-md px-3 ${modo === valor ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:text-ink'}`}>{nome}</button>
        ))}
      </div>
      {resumo.length > 0 && <ResumoEstados linhas={resumo} />}
      {modo === 'estado' ? (
        porEstado.length === 0
          ? <p className="sub">Os preços por estado aparecem depois que a página desta carta na Liga for lida. O pedido é feito sozinho ao abrir a carta.</p>
          : <>
              <Grafico series={porEstado} periodo={periodo} rotulo="Menor anúncio na Liga por estado de conservação, em reais" />
              <p className="fine mt-2">{porEstado.every(s => s.pontos.length < 2) ? 'Por enquanto há uma leitura por estado; a linha se forma a cada nova leitura da página da carta. ' : ''}Só anúncios desta carta no idioma dela. NM inclui M.</p>
            </>
      ) : series.length === 0 ? <p className="sub">Ainda não há leituras desta variante. O gráfico aparece depois da primeira coleta.</p> : (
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

function ResumoEstados({ linhas }: { linhas: ReturnType<typeof resumoEstados> }) {
  return (
    <ul aria-label="Preço atual por estado na Liga" className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
      {linhas.map(l => (
        <li key={l.estado} className="rounded-lg border border-line px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs text-ink-2"><span aria-hidden className="size-2 rounded-full" style={{ background: `var(--c-${l.estado.toLowerCase()})` }} />{l.estado} · {NOME_CONDICAO[l.estado]}</p>
          <p className="mt-0.5 font-semibold">{brl(l.menor)}</p>
          <p className="fine">{l.diferenca == null ? (l.estado === 'NM' ? 'referência' : 'sem NM para comparar') : `${pct(l.diferenca, 0)} vs NM`}{l.anuncios ? ` · ${l.anuncios} anúncio${l.anuncios > 1 ? 's' : ''}` : ''}</p>
        </li>
      ))}
    </ul>
  );
}
