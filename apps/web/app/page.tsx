import Link from 'next/link';
import { ArrowRight, CalendarDays } from 'lucide-react';
import { Busca } from '../components/Busca';
import { CartaImagem } from '../components/CartaImagem';
import { ListaCartas } from '../components/Cartas';
import { Logo } from '../components/colecao/ListaColecoes';
import { CartaoLacrado } from '../components/lacrados/ListaLacrados';
import { IndiceResumo } from '../components/mercado/Indices';
import { ListaOportunidades } from '../components/mercado/Oportunidades';
import { SituacaoFontes } from '../components/mercado/Fontes';
import { Titulo } from '../components/ui';
import { CAMPOS_LISTA, indice, inicioNovas, lacradosNovos, movimentos, oportunidades, proximosLancamentos } from '../lib/dados';
import { brl, data, hoje, IDIOMAS, urlCarta, urlColecao } from '../lib/formato';
import { db, ler } from '../lib/supabase';
import type { CartaLista, Colecao, Lacrado } from '../lib/tipos';

export const revalidate = 900;

/** Coleções novas: as lançadas nos últimos 18 meses, com as em português primeiro. */
export default async function Inicio() {
  const desde = inicioNovas();
  const [top, pt, ja, altasNovas, quedasNovas, altasGerais, quedasGerais, compras, proximos, novas, destaques, lacrados] = await Promise.all([
    indice('top100'), indice('mercado:pt'), indice('mercado:ja'),
    movimentos('change_7', true, 5, desde), movimentos('change_7', false, 5, desde), movimentos('change_7', true, 5), movimentos('change_7', false, 5),
    oportunidades('compra', 4), proximosLancamentos(hoje()),
    ler<Colecao[]>(db.from('set_summary').select('*').gte('release_date', desde).lte('release_date', hoje()).gt('cards', 0).order('release_date', { ascending: false }).limit(40)),
    ler<CartaLista[]>(db.from('card_list').select(CAMPOS_LISTA).eq('language', 'pt').gte('release_date', desde).neq('level', 'Não confiável').not('image', 'is', null).order('price_brl', { ascending: false, nullsFirst: false }).limit(12)),
    lacradosNovos(),
  ]);
  const indices = [top, pt, ja].filter(p => p.length > 1);
  const novasPt = novas.filter(c => c.language === 'pt' && c.cards >= 30);
  const novasJa = novas.filter(c => c.language === 'ja' && c.cards >= 30).slice(0, 6);
  // Rankings das coleções novas quando já há cartas com histórico nelas; senão, do mercado todo.
  const soNovas = altasNovas.length >= 3 && quedasNovas.length >= 3;
  const [altas, quedas] = soNovas ? [altasNovas, quedasNovas] : [altasGerais, quedasGerais];
  const vitrine = vitrineLacrados(lacrados);
  const verTudo = (href: string, nome: string) => <Link href={href} className="link inline-flex items-center gap-1 text-sm">{nome}<ArrowRight size={14} aria-hidden /></Link>;
  return (
    <div className="page flex flex-col gap-10">
      <section className="mx-auto w-full max-w-2xl pt-4 text-center sm:pt-10">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Quanto vale sua carta?</h1>
        <p className="sub mx-auto mb-6 mt-2 max-w-md">Preços em reais, histórico e selo de confiabilidade para cartas em português e japonês.</p>
        <Busca grande />
      </section>

      {novasPt.length > 0 && (
        <section aria-labelledby="t-novas">
          <Titulo id="t-novas" ajuda="Coleções em português lançadas nos últimos 18 meses, da mais nova para a mais antiga. O valor soma as cartas com preço." acao={verTudo('/colecoes', 'Todas as coleções')}>Coleções novas</Titulo>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{novasPt.slice(0, 9).map(c => <li key={c.id}><CartaoColecao c={c} /></li>)}</ul>
          {novasJa.length > 0 && (
            <p className="fine mt-3 flex flex-wrap gap-x-3 gap-y-1">Em japonês:{novasJa.map(c => <Link key={c.id} href={urlColecao(c.id)} className="link">{c.name_en || c.name}</Link>)}</p>
          )}
        </section>
      )}

      {destaques.length > 0 && (
        <section aria-labelledby="t-destaques">
          <Titulo id="t-destaques" ajuda="As cartas mais valiosas das coleções novas em português, sem as de selo Não confiável." acao={verTudo('/buscar?idioma=pt&ordem=preco_desc', 'Ver mais')}>Destaques das coleções novas</Titulo>
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6">{destaques.map(c => (
            <li key={c.id} className="min-w-0"><Link href={urlCarta(c.id, c.variant_id)} prefetch={false} className="group block"><CartaImagem base={c.image} nome={c.name} /><span className="mt-2 block truncate text-xs text-ink-2 group-hover:underline">{c.name}</span><span className="block truncate text-[11px] text-ink-3">{c.set_name}</span><span className="block text-sm font-semibold">{brl(c.price_brl)}</span></Link></li>
          ))}</ul>
        </section>
      )}

      {vitrine.length > 0 && (
        <section aria-labelledby="t-lacrados">
          <Titulo id="t-lacrados" ajuda="Menor e médio preço dos anúncios na Liga, para os produtos nacionais das coleções novas." acao={verTudo('/lacrados', 'Ver todos os lacrados')}>Lacrados das coleções novas</Titulo>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">{vitrine.map(l => <li key={l.id} className="min-w-0"><CartaoLacrado l={l} mostrarColecao /></li>)}</ul>
        </section>
      )}

      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="t-altas">
          <Titulo id="t-altas" ajuda={`Variação em 7 dias. Só cartas com selo Confiável e preço a partir de R$ 5${soNovas ? ', das coleções lançadas nos últimos 18 meses' : ''}.`} acao={verTudo('/mercado', 'Ver rankings')}>{soNovas ? 'Maiores altas nas coleções novas' : 'Maiores altas'}</Titulo>
          {altas.length ? <ListaCartas cartas={altas} /> : <SemRanking />}
        </section>
        <section aria-labelledby="t-quedas">
          <Titulo id="t-quedas" ajuda={`Variação em 7 dias. Só cartas com selo Confiável e preço a partir de R$ 5${soNovas ? ', das coleções lançadas nos últimos 18 meses' : ''}.`}>{soNovas ? 'Maiores quedas nas coleções novas' : 'Maiores quedas'}</Titulo>
          {quedas.length ? <ListaCartas cartas={quedas} /> : <SemRanking />}
        </section>
      </div>

      <section aria-labelledby="t-compras">
        <Titulo id="t-compras" ajuda="Menor preço atual na Liga abaixo do preço justo, com vendas recentes e selo que não seja Não confiável." acao={verTudo('/mercado#compras', 'Ver todas')}>Boas compras</Titulo>
        <ListaOportunidades itens={compras} vazio="Nenhuma carta atende aos critérios agora. A lista exige vendas concluídas e preço atual na Liga; sem esses dados, nada é sugerido." />
      </section>

      {indices.length > 0 && (
        <section aria-labelledby="t-indices">
          <Titulo id="t-indices" ajuda="Índice encadeado com base 100 na primeira data: mostra se o mercado todo subiu ou caiu, não o preço de uma carta." acao={verTudo('/mercado#indices', 'Ver índices')}>Índices de mercado</Titulo>
          <div className="grid gap-3 sm:grid-cols-3">{indices.map(p => <IndiceResumo key={p[0].key} pontos={p} />)}</div>
        </section>
      )}

      <section aria-labelledby="t-proximos">
        <Titulo id="t-proximos" acao={verTudo('/calendario', 'Calendário')}>Próximos lançamentos</Titulo>
        {proximos.length ? (
          <ul className="panel divide-y divide-line">{proximos.map(l => (
            <li key={l.key} className="flex items-center gap-3 px-4 py-3 text-sm"><CalendarDays size={17} aria-hidden className="shrink-0 text-ink-3" />
              <span className="min-w-0 flex-1 truncate font-medium">{l.set_id ? <Link className="hover:underline" href={urlColecao(l.set_id)}>{l.name}</Link> : l.name}</span>
              <span className="fine">{IDIOMAS[l.language]}</span><span className="text-ink-2">{data(l.release_date)}</span></li>
          ))}</ul>
        ) : <p className="sub panel p-4">Nenhum lançamento futuro publicado pelas fontes.</p>}
      </section>
      <SituacaoFontes />
    </div>
  );
}

function SemRanking() {
  return <p className="sub panel p-4">Ainda não há cartas com selo Confiável e histórico de 7 dias. O ranking aparece conforme as leituras se acumulam.</p>;
}

/** Um produto de cada tipo principal, das coleções mais novas: caixa, ETB, blister e booster. */
function vitrineLacrados(lacrados: Lacrado[]): Lacrado[] {
  const nacionais = lacrados.filter(l => l.source === 'liga' && l.region === 'br' && !/^kit com/i.test(l.name));
  return (['caixa', 'etb', 'blister', 'booster'] as const).flatMap(tipo => nacionais.find(l => l.kind === tipo) ?? []);
}

function CartaoColecao({ c }: { c: Colecao }) {
  return (
    <Link href={urlColecao(c.id)} prefetch={false} className="panel flex h-full items-center gap-4 p-4 hover:border-line-strong">
      <span className="flex h-14 w-24 shrink-0 items-center justify-center overflow-hidden"><Logo c={c} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{c.name}</span>
        <span className="block text-xs text-ink-3">{c.release_date ? data(c.release_date) : ''} · {c.cards} cartas</span>
        <span className="mt-1 block text-sm font-semibold">{c.value_brl == null ? <span className="font-normal text-ink-3">Sem cotação</span> : brl(c.value_brl)}</span>
      </span>
    </Link>
  );
}
