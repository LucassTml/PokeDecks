'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';
import { ExternalLink, GitCompareArrows } from 'lucide-react';
import { expectativa, type PontoCurva } from '../../lib/analise';
import { carregarCarta, type DadosCarta, type Sugestoes } from '../../lib/dados';
import { ORIGEM_IMAGEM, acabamento, brl, buscaLiga, condicao, data, dataHora, faixaVendas, FONTES, IDIOMAS, num, numeroImpresso, pct, raridade, TIPOS_PRECO, urlCarta, urlColecao } from '../../lib/formato';
import { Ajuda } from '../Ajuda';
import { CartaImagem } from '../CartaImagem';
import { GradeCartas } from '../Cartas';
import { Atualizado } from '../Tempo';
import { botao, Metrica, Selo, Titulo, Variacao } from '../ui';
import { Acoes } from './Acoes';
import { CartaInclinada } from './CartaInclinada';
import { ColetaLiga } from './ColetaLiga';
import { Explicacao } from './Explicacao';
import { GraficoPreco } from './GraficoPreco';
import { MypPreco, SemMyp, vinculoMypValido } from './MypPreco';
import { useSessao } from '../Sessao';
import { Comparacao, ResumoVendas, TabelaFontes } from './Tabelas';
import { AnunciosLiga } from './AnunciosLiga';

export function PaginaCarta({ inicial, curva, hoje, ia, sugestoes }: { inicial: DadosCarta; curva: PontoCurva[]; hoje: string; ia: boolean; sugestoes?: Sugestoes }) {
  const [dados, setDados] = useState(inicial);
  const { admin } = useSessao();
  const { carta, variantes } = dados;
  const pedida = useSearchParams().get('v');
  const variante = variantes.find(v => v.finish === pedida) ?? variantes[0];
  const id = variante?.id ?? '';
  const recarregar = useCallback(() => { void carregarCarta(carta.id).then(d => { if (d) setDados(d); }); }, [carta.id]);
  const meu = useMemo(() => {
    const desta = <T extends { variant_id: string }>(l: T[]) => l.filter(x => x.variant_id === id);
    return {
      mercado: dados.mercado.find(m => m.variant_id === id), precos: desta(dados.precos), historico: desta(dados.historico), volume: desta(dados.volume),
      estados: desta(dados.estados),
      vendas: desta(dados.vendas), selos: desta(dados.selos), vinculos: desta(dados.vinculos),
    };
  }, [dados, id]);
  const m = meu.mercado;
  const vinculoLiga = meu.vinculos.find(v => v.source === 'liga')?.url;
  const myp = meu.vinculos.find(v => v.source === 'myp_cards' && vinculoMypValido(v.external_id, v.url));
  const espera = expectativa(curva, carta.release_date, hoje);
  const trocas = meu.selos.filter((s, i) => meu.selos[i + 1]?.level !== s.level);
  const justo = dados.justo?.variant_id === id ? dados.justo : null;
  const emIngles = carta.language === 'pt' && m && ['tcgplayer', 'cardmarket'].includes(m.source);

  return (
    <div className="page">
      <nav aria-label="Caminho" className="fine mb-4 flex flex-wrap gap-1.5"><Link className="hover:text-ink" href="/colecoes">Coleções</Link><span aria-hidden>/</span><Link className="hover:text-ink" href={urlColecao(carta.set_id)}>{carta.set_name}</Link><span aria-hidden>/</span><span className="text-ink-2">{carta.number}</span></nav>
      <div className="grid gap-6 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] lg:gap-10">
        <div className="mx-auto w-full max-w-64 md:max-w-none">
          <div className="md:sticky md:top-24"><CartaInclinada><CartaImagem base={carta.image} nome={carta.name} tamanho="high" prioridade /></CartaInclinada>
            {carta.image_alt_source && <p className="fine mt-2 text-center">{ORIGEM_IMAGEM[carta.image_alt_source]}</p>}</div>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <div>
            <h1 className="h1">{carta.name}</h1>
            <p className="sub mt-1">{carta.name_en && carta.name_en !== carta.name ? `${carta.name_en} · ` : ''}{carta.set_name} · {numeroImpresso(carta.number, carta.official)} · {IDIOMAS[carta.language]}</p>
          </div>
          {variantes.length > 1 && (
            <div role="group" aria-label="Variantes" className="flex flex-wrap gap-2">
              {variantes.map(v => <Link key={v.id} href={urlCarta(carta.id, v.id)} replace scroll={false} aria-current={v.id === id ? 'true' : undefined} className={`chip ${v.id === id ? '!border-accent !bg-accent-soft !text-accent' : ''}`}>{acabamento(v.finish)}</Link>)}
            </div>
          )}

          <section aria-label="Preço e selo" className="panel p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs text-ink-2">{m ? `${FONTES[m.source]} · ${TIPOS_PRECO[m.kind]}${m.source === 'liga' ? ' médio' : ''}` : 'Preço'}{emIngles ? ' da carta em inglês' : ''}</p>
                <p className="mt-0.5 text-3xl font-semibold tracking-tight">{brl(m?.price_brl)}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1"><Variacao valor={m?.change_7} periodo="7 dias" /><Variacao valor={m?.change_30} periodo="30 dias" /><Atualizado fonte={m?.source ?? null} valor={m?.captured_at ?? null} /></div>
              </div>
              <div className="flex items-center gap-1"><Selo nivel={m?.level ?? null} score={m?.score} /><Ajuda texto="Nota de 0 a 100 calculada por regras: liquidez, distância entre anúncios e vendas, dispersão, vendedores, comparação internacional, idade do preço e tamanho do histórico." /></div>
            </div>
            {m && (
              <>
                <ul className="mt-3 list-disc space-y-0.5 pl-5 text-sm text-ink-2">{m.reasons.map(r => <li key={r}>{r}</li>)}{m.reasons.length === 0 && <li>Nenhum sinal de alerta nos dados disponíveis.</li>}</ul>
                {m.partial && <p className="fine mt-2">Avaliação parcial: a fonte não informa todos os sinais usados no selo.</p>}
                {trocas.length > 1 && <details className="mt-2 text-sm"><summary className="text-ink-2">Histórico do selo</summary><ul className="mt-2 space-y-1.5">{trocas.slice(0, 12).map(s => <li key={s.day + s.source} className="flex items-center gap-2"><span className="w-24 text-xs text-ink-3">{data(s.day)}</span><Selo nivel={s.level} score={s.score} /></li>)}</ul></details>}
                <div className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-4">
                  <Metrica rotulo="Preço justo" ajuda="Mediana das vendas recentes, com mais peso para as mais novas. Com poucas vendas, se apoia no preço internacional convertido." detalhe={!justo ? 'Sem dados suficientes' : justo.method === 'internacional' ? 'Só preço internacional' : `${/3m/.test(justo.method) ? 'Média vendida em 3 meses' : `${justo.sales_used} vendas`}${justo.method.startsWith('misto') ? ' + internacional' : ''}`}>{brl(m.fair_brl, '–')}</Metrica>
                  <Metrica rotulo="Menor na Liga" ajuda="O menor preço publicado pela Liga vale para qualquer estado de conservação. Quando os anúncios da carta já foram lidos, mostramos o menor em estado quase novo." detalhe={m.liga_nm_min_brl != null ? `Quase nova · geral ${brl(m.liga_min_brl)}` : 'Qualquer estado'}>{brl(m.liga_nm_min_brl ?? m.liga_min_brl, '–')}</Metrica>
                  <Metrica rotulo="Internacional" ajuda="Mediana entre TCGplayer e Cardmarket, convertida pela PTAX da data da leitura. Para cartas em português, é o preço da carta em inglês.">{brl(m.international_brl, '–')}</Metrica>
                  {m.sales_30 == null && m.sold_90_units != null
                    ? <Metrica rotulo="Vendido na Liga" ajuda="Média das vendas concluídas dos últimos 3 meses, publicada pela Liga. Soma estados, idiomas e cartas graduadas." detalhe={faixaVendas(m.sold_90_units)}>{brl(m.sold_90_avg_brl)}</Metrica>
                    : <Metrica rotulo="Vendas em 30 dias" ajuda="Vendas concluídas informadas pela fonte. Um traço significa que nenhuma fonte ativa informa vendas desta carta.">{m.sales_30 == null ? '–' : num(m.sales_30)}</Metrica>}
                </div>
              </>
            )}
            {id && <div className="mt-4 empty:hidden"><ColetaLiga key={id} carta={carta.id} variante={id} aoConcluir={recarregar} /></div>}
            <div className="mt-4 flex flex-wrap gap-2">
              <a href={vinculoLiga ?? buscaLiga(carta.name_en || carta.name, dados.ligaCode)} target="_blank" rel="noopener noreferrer" className={botao({ tipo: 'secundario' })}>{vinculoLiga ? 'Ver na Liga' : 'Buscar na Liga'}<ExternalLink size={15} aria-hidden /></a>
              <Link href={`/comparar?a=${encodeURIComponent(carta.id)}`} className={botao({ tipo: 'discreto' })}><GitCompareArrows size={16} aria-hidden />Comparar</Link>
            </div>
          </section>

          {espera && (
            <section aria-label="Espere para comprar" className="panel p-4 text-sm">
              <p className="flex items-center gap-1 font-medium">{espera.mediana < -0.03 ? 'Pode valer a pena esperar' : 'Coleção recente'}<Ajuda texto="Curva típica das coleções anteriores, em dólar: mediana da variação de preço das cartas da mesma raridade depois do lançamento. É histórico, não previsão." /></p>
              <p className="mt-1 text-ink-2">A coleção saiu há {espera.idade} dias. Em coleções anteriores, cartas de raridade {raridade(carta.rarity)} variaram {pct(espera.mediana, 0)} daqui até o dia {espera.dia} (metade delas entre {pct(espera.baixo, 0)} e {pct(espera.alto, 0)}).</p>
              <p className="fine mt-1">Base: {num(espera.amostra)} cartas de {espera.colecoes} coleções, preço TCGplayer.</p>
            </section>
          )}

          <Acoes carta={carta} variantes={variantes} variante={id} preco={m?.price_brl ?? null} />
          {myp ? <MypPreco id={myp.external_id!} url={myp.url!} /> : <SemMyp nome={carta.name} numero={carta.number} colecao={carta.set_name} admin={admin} />}
        </div>
      </div>

      <div className="mt-8 flex flex-col gap-5">
        <GraficoPreco key={id} historico={meu.historico} volume={meu.volume} estados={meu.estados} precos={meu.precos} internacionalEmIngles={carta.language === 'pt'} />
        {ia && id && <Explicacao key={`ia${id}`} variante={id} />}
        <TabelaFontes precos={meu.precos} ingles={carta.language === 'pt'} />
        <AnunciosLiga anuncios={dados.anuncios} leituras={dados.leituraAnuncios} idioma={carta.language} url={vinculoLiga ?? null} />
        <Comparacao carta={carta} precos={meu.precos} equivalentes={dados.equivalentes} />
        <section aria-labelledby="t-vendas" className="panel flex flex-col gap-4 p-4 sm:p-5">
          <Titulo id="t-vendas" ajuda="Vendas concluídas, separadas dos anúncios. Cada fonte publica um resumo: a Liga, a média de 3 meses; o Cardmarket, as médias de 1, 7 e 30 dias; o TCGplayer, o preço de mercado calculado pelas últimas vendas.">Últimas vendas</Titulo>
          {meu.vendas.length > 0 && (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Vendas uma a uma"><table className="tabela"><thead><tr><th>Data</th><th>Fonte</th><th>Estado</th><th className="num">Quantidade</th><th className="num">Preço</th></tr></thead>
              <tbody>{meu.vendas.map(v => <tr key={v.id}><td>{data(v.sold_at)}</td><td>{FONTES[v.source] ?? v.source}</td><td>{v.condition ? condicao(v.condition) : '–'}</td><td className="num">{num(v.quantity)}</td><td className="num">{brl(v.brl)}</td></tr>)}</tbody></table></div>
          )}
          <ResumoVendas precos={meu.precos} mercado={m} ingles={carta.language === 'pt'} />
          <div className="sub flex flex-col gap-2">
            {!meu.vendas.length && !meu.precos.some(p => p.kind === 'vendido' || (p.source === 'tcgplayer' && p.kind === 'referencia')) && m?.sold_90_avg_brl == null &&
              <p>Nenhuma fonte lida pelo PokeDecks informou vendas concluídas desta carta. Os sinais do selo que dependem delas ficam desligados.</p>}
            {m?.sold_90_avg_brl == null && !vinculoLiga && <p>O resumo de vendas da Liga aparece quando a página desta carta for lida pela fila.</p>}
            {vinculoLiga && <p>A lista venda por venda e o histórico de preços ficam na própria Liga, para quem entra com a conta de lá. <a className="link inline-flex items-center gap-1" href={vinculoLiga} target="_blank" rel="noopener noreferrer">Ver vendas na Liga<ExternalLink size={13} aria-hidden /></a></p>}
          </div>
        </section>
        <section aria-labelledby="t-dados" className="panel p-4 sm:p-5">
          <Titulo id="t-dados">Dados da carta</Titulo>
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4 [&_dd]:mt-0.5 [&_dt]:text-xs [&_dt]:text-ink-2">
            <div><dt>Coleção</dt><dd><Link className="link" href={urlColecao(carta.set_id)}>{carta.set_name}</Link></dd></div>
            <div><dt>Número</dt><dd>{numeroImpresso(carta.number, carta.official)}</dd></div>
            <div><dt>Raridade</dt><dd>{raridade(carta.rarity)}</dd></div>
            <div><dt>Lançamento</dt><dd>{data(carta.release_date)}</dd></div>
            {carta.types.length > 0 && <div><dt>Tipo</dt><dd>{carta.types.join(', ')}</dd></div>}
            {carta.illustrator && <div><dt>Ilustração</dt><dd><Link className="link" href={`/ilustrador/${encodeURIComponent(carta.illustrator)}`}>{carta.illustrator}</Link></dd></div>}
            {carta.dex.length > 0 && <div><dt>Pokémon</dt><dd className="flex flex-wrap gap-x-2">{carta.dex.map(d => <Link key={d} className="link" href={`/pokemon/${d}`}>Nº {d}</Link>)}</dd></div>}
            {m && <div><dt>Última leitura</dt><dd>{dataHora(m.captured_at)}</dd></div>}
          </dl>
        </section>
        {sugestoes && <Sugeridas sugestoes={sugestoes} colecao={carta.set_name} setId={carta.set_id} />}
      </div>
    </div>
  );
}

function Sugeridas({ sugestoes: s, colecao, setId }: { sugestoes: Sugestoes; colecao: string; setId: string }) {
  const verTudo = (href: string, texto: string) => <Link href={href} className="link text-sm">{texto}</Link>;
  if (!s.pokemon.length && !s.colecao.length) return null;
  return (
    <>
      {s.pokemon.length > 0 && (
        <section aria-labelledby="t-mesmo-pokemon" className="mt-4">
          <Titulo id="t-mesmo-pokemon" acao={s.dex != null ? verTudo(`/pokemon/${s.dex}`, 'Ver todas') : undefined}>Mais cartas de {s.especie ?? 'este Pokémon'}</Titulo>
          <GradeCartas cartas={s.pokemon} mostrarColecao />
        </section>
      )}
      {s.colecao.length > 0 && (
        <section aria-labelledby="t-mesma-colecao" className="mt-4">
          <Titulo id="t-mesma-colecao" acao={verTudo(urlColecao(setId), 'Ver coleção')}>Mais de {colecao}</Titulo>
          <GradeCartas cartas={s.colecao} />
        </section>
      )}
    </>
  );
}
