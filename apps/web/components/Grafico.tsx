'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createChart, HistogramSeries, LineSeries, LineStyle, type ICustomSeriesPaneRenderer, type ICustomSeriesPaneView, type PaneRendererCustomData,
  type CustomData, type CustomSeriesOptions, type Time, customSeriesDefaultOptions,
} from 'lightweight-charts';
import { Table2 } from 'lucide-react';
import { brl, brlCurto, data as dataBr, num, somarDias } from '../lib/formato';

export interface Ponto { day: string; valor: number; min?: number | null; max?: number | null }
export interface Serie { id: string; rotulo: string; cor: string; pontos: Ponto[]; faixa?: boolean; tracejada?: boolean }
export const PERIODOS = [['7', '7 d'], ['30', '30 d'], ['90', '90 d'], ['365', '1 ano'], ['tudo', 'Tudo']] as const;
export type Periodo = (typeof PERIODOS)[number][0];

interface DadoFaixa extends CustomData<Time> { min: number; max: number }

/** Faixa entre o menor e o maior preço, desenhada atrás da linha do preço médio. */
class Faixa implements ICustomSeriesPaneView<Time, DadoFaixa, CustomSeriesOptions> {
  private dados: PaneRendererCustomData<Time, DadoFaixa> | null = null;
  constructor(private cor: string) {}
  update(dados: PaneRendererCustomData<Time, DadoFaixa>) { this.dados = dados; }
  priceValueBuilder(p: DadoFaixa) { return [p.min, p.max, (p.min + p.max) / 2]; }
  isWhitespace(p: object): p is never { return (p as Partial<DadoFaixa>).min === undefined; }
  defaultOptions() { return customSeriesDefaultOptions; }
  renderer(): ICustomSeriesPaneRenderer {
    return {
      draw: (alvo, paraY) => alvo.useBitmapCoordinateSpace(({ context: c, horizontalPixelRatio: h, verticalPixelRatio: v }) => {
        const { bars, visibleRange } = this.dados ?? { bars: [], visibleRange: null };
        if (!visibleRange || !bars.length) return;
        const vistos = bars.slice(Math.max(0, visibleRange.from - 1), visibleRange.to + 1);
        const topo = vistos.map(b => [b.x * h, (paraY(b.originalData.max) ?? 0) * v] as const);
        const base = vistos.map(b => [b.x * h, (paraY(b.originalData.min) ?? 0) * v] as const);
        c.beginPath();
        [...topo, ...base.reverse()].forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
        c.closePath();
        c.globalAlpha = 0.14;
        c.fillStyle = this.cor;
        c.fill();
        c.globalAlpha = 1;
      }),
    };
  }
}

const cssVar = (nome: string) => getComputedStyle(document.documentElement).getPropertyValue(nome).trim();
const corReal = (cor: string) => (cor.startsWith('--') ? cssVar(cor) : cor);
const eixo = (n: number) => (n >= 100 ? brlCurto(Math.round(n)) : brl(n));

export function Grafico({ series, volume, altura = 280, formato = brl, formatoEixo = eixo, periodo, rotulo, eixoDias }: {
  series: Serie[]; volume?: { day: string; quantity: number }[]; altura?: number; formato?: (n: number) => string;
  formatoEixo?: (n: number) => string; periodo?: Periodo; rotulo: string;
  /** Quando informado, o eixo mostra dias corridos a partir dessa data em vez de datas. */ eixoDias?: string;
}) {
  const nomeDia = useMemo(() => (d: string) => (eixoDias ? `Dia ${Math.round((Date.parse(d) - Date.parse(eixoDias)) / 86400000)}` : dataBr(d)), [eixoDias]);
  const caixa = useRef<HTMLDivElement>(null);
  const [tema, setTema] = useState(0);
  const [foco, setFoco] = useState<string | null>(null);
  const [tabela, setTabela] = useState(false);

  const fim = useMemo(() => series.flatMap(s => s.pontos.map(p => p.day)).sort().at(-1) ?? '', [series]);
  const inicio = periodo && periodo !== 'tudo' && fim ? somarDias(fim, -Number(periodo)) : '';
  const visiveis = useMemo(() => series.map(s => ({ ...s, pontos: s.pontos.filter(p => p.day >= inicio) })), [series, inicio]);
  const barras = useMemo(() => (volume ?? []).filter(v => v.day >= inicio), [volume, inicio]);
  const porDia = useMemo(() => {
    const mapa = new Map<string, Map<string, Ponto>>();
    for (const s of visiveis) for (const p of s.pontos) mapa.set(p.day, (mapa.get(p.day) ?? new Map()).set(s.id, p));
    return mapa;
  }, [visiveis]);
  const dias = useMemo(() => [...porDia.keys()].sort(), [porDia]);

  useEffect(() => {
    const trocar = () => setTema(t => t + 1);
    window.addEventListener('pokedecks:tema', trocar);
    return () => window.removeEventListener('pokedecks:tema', trocar);
  }, []);

  useEffect(() => {
    const div = caixa.current;
    if (!div || tabela || !dias.length) return;
    const grafico = createChart(div, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: cssVar('--ink-3'), fontFamily: 'Inter Variable, sans-serif', fontSize: 11, panes: { separatorColor: cssVar('--line') } },
      grid: { vertLines: { visible: false }, horzLines: { color: cssVar('--line') } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: true, minBarSpacing: 0.05, ...(eixoDias ? { tickMarkFormatter: (t: Time) => nomeDia(String(t)) } : {}) },
      crosshair: { vertLine: { color: cssVar('--line-strong'), labelVisible: false, style: LineStyle.Solid, width: 1 }, horzLine: { visible: false, labelVisible: false } },
      localization: { locale: 'pt-BR', priceFormatter: formatoEixo },
      handleScroll: false, handleScale: false,
    });
    for (const s of visiveis) {
      const cor = corReal(s.cor);
      const faixa = s.faixa ? s.pontos.filter(p => p.min != null && p.max != null && p.max > p.min) : [];
      if (faixa.length > 1) {
        grafico.addCustomSeries(new Faixa(cor), { priceLineVisible: false, lastValueVisible: false })
          .setData(faixa.map(p => ({ time: p.day as Time, min: p.min!, max: p.max! })));
      }
      grafico.addSeries(LineSeries, {
        color: cor, lineWidth: 2, lineStyle: s.tracejada ? LineStyle.Dashed : LineStyle.Solid, priceLineVisible: false, lastValueVisible: false,
        crosshairMarkerRadius: 4, crosshairMarkerBorderColor: cssVar('--surface'), crosshairMarkerBorderWidth: 2,
        // Com poucos pontos a linha some: os marcadores mostram que são leituras isoladas.
        pointMarkersVisible: s.pontos.length < 12, pointMarkersRadius: 3,
      }).setData(s.pontos.map(p => ({ time: p.day as Time, value: p.valor })));
    }
    if (barras.length) {
      grafico.addSeries(HistogramSeries, { color: cssVar('--c-neutral'), priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'custom', formatter: (n: number) => num(Math.round(n)), minMove: 1 } }, 1)
        .setData(barras.map(b => ({ time: b.day as Time, value: b.quantity })));
      grafico.panes()[1]?.setHeight(64);
    }
    grafico.timeScale().fitContent();
    grafico.subscribeCrosshairMove(e => setFoco(typeof e.time === 'string' ? e.time : null));
    return () => grafico.remove();
  }, [visiveis, barras, dias.length, tema, tabela, formatoEixo, eixoDias, nomeDia]);

  if (!dias.length) return <p className="sub flex items-center justify-center" style={{ height: altura / 2 }}>Sem leituras neste período.</p>;
  const dia = foco && porDia.has(foco) ? foco : dias[dias.length - 1];
  const vendidos = barras.find(b => b.day === dia)?.quantity;

  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex min-h-10 flex-wrap items-start gap-x-4 gap-y-1 text-xs text-ink-2" aria-live="off">
        <span className="text-ink-3">{nomeDia(dia)}</span>
        {visiveis.map(s => {
          const p = porDia.get(dia)?.get(s.id);
          return (
            <span key={s.id} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block w-3.5 border-t-2" style={{ borderColor: s.cor.startsWith('--') ? `var(${s.cor})` : s.cor, borderStyle: s.tracejada ? 'dashed' : 'solid' }} />
              {series.length > 1 && <span>{s.rotulo}</span>}
              <span className="font-medium text-ink">{p ? formato(p.valor) : '–'}</span>
              {p && p.min != null && p.max != null && p.max > p.min && <span className="text-ink-3">({formato(p.min)} a {formato(p.max)})</span>}
            </span>
          );
        })}
        {vendidos != null && <span>{num(vendidos)} {vendidos === 1 ? 'venda' : 'vendas'}</span>}
        <button type="button" onClick={() => setTabela(!tabela)} aria-pressed={tabela} className="ml-auto inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-ink-2 hover:bg-muted hover:text-ink"><Table2 size={14} aria-hidden />{tabela ? 'Ver gráfico' : 'Ver tabela'}</button>
      </figcaption>
      {tabela ? (
        <div className="overflow-auto" style={{ maxHeight: altura }} tabIndex={0} role="region" aria-label={`${rotulo}, em tabela`}>
          <table className="tabela">
            <thead><tr><th>{eixoDias ? 'Dia' : 'Data'}</th>{series.map(s => <th key={s.id} className="num">{s.rotulo}</th>)}{barras.length > 0 && <th className="num">Vendas</th>}</tr></thead>
            <tbody>{[...dias].reverse().map(d => (
              <tr key={d}><td>{nomeDia(d)}</td>{series.map(s => <td key={s.id} className="num">{porDia.get(d)?.has(s.id) ? formato(porDia.get(d)!.get(s.id)!.valor) : '–'}</td>)}
                {barras.length > 0 && <td className="num">{num(barras.find(b => b.day === d)?.quantity ?? 0)}</td>}</tr>
            ))}</tbody>
          </table>
        </div>
      ) : <div ref={caixa} role="group" aria-label={`${rotulo}. Use "Ver tabela" para os valores.`} style={{ height: altura }} />}
    </figure>
  );
}

export function Periodos({ valor, trocar }: { valor: Periodo; trocar: (p: Periodo) => void }) {
  return (
    <div role="group" aria-label="Período" className="flex gap-1">
      {PERIODOS.map(([p, nome]) => <button key={p} type="button" aria-pressed={valor === p} onClick={() => trocar(p)} className="chip !min-h-9 !px-2.5 !text-xs">{nome}</button>)}
    </div>
  );
}
