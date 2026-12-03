'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Plus } from 'lucide-react';
import { posicoes, resumir, cotacao, variacao, type Base } from '../../lib/carteira';
import { exigir } from '../../lib/carteiraApi';
import { carregarCarteira, type CartaDaCarteira, type DadosCarteira } from '../../lib/carteiraDados';
import { acabamento, brl, brlCurto, decimal, num, numeroImpresso, pct, urlCarta } from '../../lib/formato';
import { db } from '../../lib/supabase';
import type { CartaLista } from '../../lib/tipos';
import { Busca } from '../Busca';
import { CartaImagem } from '../CartaImagem';
import { Dialogo } from '../Dialogo';
import { DialogoLancamento } from '../DialogoLancamento';
import { Grafico, Periodos, type Periodo } from '../Grafico';
import { useSessao } from '../Sessao';
import { Botao, Metrica, Osso, Titulo, Vazio, Variacao, botao } from '../ui';
import { Alocacao } from './Alocacao';
import { ArquivoCsv } from './ArquivoCsv';
import { Colecoes } from './Colecoes';
import { Lancamentos } from './Lancamentos';
import { Posicoes, type PosicaoExibida } from './Posicoes';

const BASES: Record<Base, string> = { media: 'Preço médio da Liga', minimo: 'Menor preço da Liga', justo: 'Preço justo' };
const ABAS = [['posicoes', 'Posições'], ['lancamentos', 'Lançamentos'], ['colecoes', 'Coleções']] as const;
type Aba = (typeof ABAS)[number][0];
export type Acao = { tipo: 'buy' | 'sell' | 'trade'; carta: CartaDaCarteira; condicao?: string; empresa?: string; nota?: string; preco?: number | null };

function Delta({ valor, parte }: { valor: number | null; parte?: number | null }) {
  if (valor == null) return <span className="text-ink-3">–</span>;
  return <span className={valor > 0 ? 'text-up' : valor < 0 ? 'text-down' : ''}>{valor > 0 ? '+' : ''}{brl(valor)}{parte != null && <span className="ml-1 text-xs font-medium">{pct(parte)}</span>}</span>;
}

export function Carteira() {
  const { usuario } = useSessao();
  const [dados, setDados] = useState<DadosCarteira | null>(null);
  const [erro, setErro] = useState('');
  const [aba, setAba] = useState<Aba>('posicoes');
  const [periodo, setPeriodo] = useState<Periodo>('90');
  const [acao, setAcao] = useState<Acao | null>(null);
  const [procurar, setProcurar] = useState(false);
  const atualizar = useCallback(() => { carregarCarteira(usuario!.id).then(d => { setDados(d); setErro(''); }, () => setErro('Não foi possível ler a carteira agora.')); }, [usuario]);
  useEffect(atualizar, [atualizar]);

  const base = dados?.base ?? 'media';
  const lista = useMemo(() => (dados ? posicoes(dados.lancamentos) : []), [dados]);
  const resumo = useMemo(() => (dados ? resumir(lista, dados.mercado, base) : null), [dados, lista, base]);
  const exibidas = useMemo(() => (dados ? lista.filter(p => p.quantidade > 0).flatMap((p): PosicaoExibida[] => {
    const carta = dados.cartas.get(p.variante), m = dados.mercado.get(p.variante);
    if (!carta) return [];
    const preco = p.graduadora ? null : cotacao(m, base);
    const valor = preco == null ? null : preco * p.quantidade;
    return [{ ...p, carta, mercado: m, preco, valor, lucro: valor == null ? null : valor - p.custo, pct: valor == null || p.custo <= 0 ? null : valor / p.custo - 1 }];
  }) : []), [dados, lista, base]);
  const series = useMemo(() => (dados && dados.dias.length > 1 ? [
    { id: 'valor', rotulo: 'Patrimônio estimado', cor: '--accent', pontos: dados.dias.map(d => ({ day: d.day, valor: Number(d.value) })) },
    { id: 'custo', rotulo: 'Custo investido', cor: '--c-neutral', tracejada: true, pontos: dados.dias.map(d => ({ day: d.day, valor: Number(d.cost) })) },
  ] : []), [dados]);

  if (erro && !dados) return <Vazio titulo="Carteira indisponível" texto={erro}><Botao tipo="secundario" onClick={atualizar}>Tentar de novo</Botao></Vazio>;
  if (!dados || !resumo) return <div className="flex flex-col gap-4" aria-busy="true"><Osso className="h-28" /><Osso className="h-72" /></div>;

  async function trocarBase(nova: Base) {
    setDados(d => d && { ...d, base: nova });
    try { await exigir(db.from('profiles').update({ valuation: nova }).eq('user_id', usuario!.id)); } catch { setErro('Não foi possível salvar a base de cálculo.'); }
  }
  function escolher(c: CartaLista) {
    setProcurar(false);
    if (c.variant_id) setAcao({ tipo: 'buy', carta: { variante: c.variant_id, acabamento: c.finish ?? 'normal', carta: c.id, nome: c.name, numero: c.number, oficial: c.official, imagem: c.image, raridade: c.rarity, idioma: c.language, colecao: c.set_id, nomeColecao: c.set_name } });
  }
  const lucro = resumo.valor - resumo.custo;
  const investido = resumo.custo + resumo.custoSemPreco;
  const comResultado = exibidas.filter(p => p.pct != null).sort((a, b) => b.pct! - a.pct!);
  const melhores = comResultado.filter(p => p.pct! > 0).slice(0, 3), piores = comResultado.filter(p => p.pct! < 0).slice(-3).reverse();
  const semLiga = exibidas.filter(p => p.preco != null && p.mercado?.source !== 'liga').length;
  const mudanca = ([1, 7, 30] as const).map(n => ({ n, v: variacao(dados.dias.map(d => ({ day: d.day, value: Number(d.value), gain: Number(d.gain) })), n, dados.lancamentos) }));

  const botoes = (
    <div className="flex flex-wrap items-center gap-2"><Botao onClick={() => setProcurar(true)}><Plus size={16} aria-hidden />Adicionar carta</Botao><ArquivoCsv dados={dados} aoImportar={atualizar} /></div>
  );
  const dialogos = (
    <>
      {procurar && <Dialogo titulo="Adicionar à carteira" fechar={() => setProcurar(false)}><div className="min-h-72"><Busca rotulo="Buscar carta para adicionar" aoEscolher={escolher} /></div></Dialogo>}
      {acao && <DialogoCarta acao={acao} fechar={() => setAcao(null)} aoSalvar={atualizar} />}
    </>
  );
  if (!dados.lancamentos.length) return <><Vazio titulo="Sua carteira está vazia" texto="Adicione a primeira carta pela busca, marque várias na página de uma coleção ou importe um CSV.">{botoes}<Link href="/colecoes" className={botao({ tipo: 'discreto' })}>Ver coleções</Link></Vazio>{dialogos}</>;

  return (
    <div className="flex flex-col gap-5">
      {botoes}
      <section aria-label="Resumo" className="panel p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div><p className="text-xs text-ink-2">Patrimônio estimado</p><p className="mt-0.5 text-3xl font-semibold tracking-tight" data-testid="patrimonio">{brl(resumo.valor)}</p>
            <p className="mt-1 text-sm"><Delta valor={lucro} parte={resumo.custo > 0 ? lucro / resumo.custo : null} /> <span className="text-ink-3">não realizado</span></p></div>
          <label className="label !text-xs !font-normal text-ink-2">Base de cálculo<select className="field !h-10 !text-sm" value={base} onChange={e => void trocarBase(e.target.value as Base)}>{(Object.keys(BASES) as Base[]).map(b => <option key={b} value={b}>{BASES[b]}</option>)}</select></label>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-3 lg:grid-cols-6">
          <Metrica rotulo="Custo investido" ajuda="Custo médio das cartas que você ainda tem, inclusive graduadas e sem preço.">{brl(investido)}</Metrica>
          <Metrica rotulo="Lucro realizado" ajuda="Vendas e trocas menos o custo médio do que saiu."><Delta valor={resumo.realizado} /></Metrica>
          {mudanca.map(({ n, v }) => <Metrica key={n} rotulo={n === 1 ? 'No dia' : `Em ${n} dias`} ajuda="Valorização no período, descontando compras e somando vendas. A primeira cotação de uma carta não conta como ganho."><Delta valor={v?.valor ?? null} parte={v?.pct} /></Metrica>)}
          <Metrica rotulo="Cartas">{num(exibidas.reduce((s, p) => s + p.quantidade, 0))}</Metrica>
        </div>
        {resumo.naoConfiavel > 0 && <p className="mt-4 flex items-start gap-2 rounded-lg bg-warn-soft p-3 text-sm text-warn"><AlertTriangle size={17} aria-hidden className="mt-0.5 shrink-0" />{brl(resumo.naoConfiavel)} do seu patrimônio ({decimal((resumo.naoConfiavel / resumo.valor) * 100, resumo.naoConfiavel * 100 < resumo.valor ? 1 : 0)}%) está em cartas com preço não confiável.</p>}
        {(resumo.semPreco > 0 || (semLiga > 0 && base !== 'justo')) && (
          <p className="fine mt-3">{resumo.semPreco > 0 && `${num(resumo.semPreco)} carta${resumo.semPreco > 1 ? 's' : ''} sem preço comparável (custo de ${brl(resumo.custoSemPreco)}) fora do patrimônio. `}{semLiga > 0 && base !== 'justo' && `${num(semLiga)} posiç${semLiga > 1 ? 'ões usam' : 'ão usa'} outra fonte por ainda não ter preço da Liga.`}</p>
        )}
      </section>

      <section aria-labelledby="t-patrimonio" className="panel p-4 sm:p-5">
        <Titulo id="t-patrimonio" ajuda="Recalculado todo dia depois das coletas, com o preço de cada data na base escolhida." acao={series.length > 0 ? <Periodos valor={periodo} trocar={setPeriodo} /> : undefined}>Patrimônio no tempo</Titulo>
        {series.length ? <Grafico series={series} periodo={periodo} rotulo="Patrimônio e custo investido em reais" formatoEixo={brlCurto} /> : <p className="sub">O gráfico aparece depois do próximo cálculo diário das carteiras.</p>}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Alocacao itens={exibidas.filter(p => p.valor).map(p => ({ carta: p.carta, valor: p.valor! }))} />
        {(melhores.length > 0 || piores.length > 0) && (
          <section aria-labelledby="t-extremos" className="panel p-4 sm:p-5">
            <Titulo id="t-extremos" ajuda="Variação desde a compra, pelo custo médio.">Melhores e piores posições</Titulo>
            <ul className="divide-y divide-line">{[...melhores, ...piores].map(p => (
              <li key={p.chave}><Link href={urlCarta(p.carta.carta, p.variante)} className="flex items-center gap-3 py-2"><CartaImagem base={p.carta.imagem} nome="" className="w-8 shrink-0" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{p.carta.nome}</span><span className="block truncate text-xs text-ink-3">{p.carta.nomeColecao} · {numeroImpresso(p.carta.numero, p.carta.oficial)} · {acabamento(p.carta.acabamento)}</span></span><span className="text-right text-sm"><Delta valor={p.lucro} /><span className="block"><Variacao valor={p.pct} /></span></span></Link></li>
            ))}</ul>
          </section>
        )}
      </div>

      <div>
        <div role="tablist" aria-label="Detalhes da carteira" className="mb-3 flex flex-wrap gap-2">{ABAS.map(([id, nome]) => <button key={id} type="button" role="tab" id={`aba-${id}`} aria-controls={`painel-${id}`} aria-selected={aba === id} className="chip" onClick={() => setAba(id)}>{nome}</button>)}</div>
        <div role="tabpanel" id={`painel-${aba}`} aria-labelledby={`aba-${aba}`}>
          {aba === 'posicoes' && <Posicoes itens={exibidas} agir={setAcao} />}
          {aba === 'lancamentos' && <Lancamentos dados={dados} aoMudar={atualizar} />}
          {aba === 'colecoes' && <Colecoes />}
        </div>
      </div>
      {erro && <p role="alert" className="text-sm text-bad">{erro}</p>}
      {dialogos}
    </div>
  );
}

/** Compra deixa escolher qualquer variante da carta; venda e troca ficam presas à posição. */
function DialogoCarta({ acao, fechar, aoSalvar }: { acao: Acao; fechar: () => void; aoSalvar: () => void }) {
  const [variantes, setVariantes] = useState([{ id: acao.carta.variante, finish: acao.carta.acabamento }]);
  const compra = acao.tipo === 'buy';
  useEffect(() => {
    if (compra) db.from('card_variants').select('id,finish').eq('card_id', acao.carta.carta).order('is_primary', { ascending: false }).then(({ data }) => { if (data?.length) setVariantes(data); });
  }, [compra, acao.carta.carta]);
  return <DialogoLancamento key={variantes.length} nome={`${acao.carta.nome} · ${acao.carta.nomeColecao} · ${acao.carta.numero}`} variantes={variantes} inicial={acao.carta.variante} tipo={acao.tipo} condicaoInicial={acao.condicao}
    graduada={acao.empresa ? { empresa: acao.empresa, nota: acao.nota ?? '' } : undefined} sugestao={acao.tipo === 'buy' ? null : acao.preco} fechar={fechar} aoSalvar={aoSalvar} />;
}
