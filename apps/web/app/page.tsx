import Link from 'next/link';
import { ArrowRight, CalendarDays } from 'lucide-react';
import { Busca } from '../components/Busca';
import { CartaImagem } from '../components/CartaImagem';
import { ListaCartas } from '../components/Cartas';
import { IndiceResumo } from '../components/mercado/Indices';
import { ListaOportunidades } from '../components/mercado/Oportunidades';
import { SituacaoFontes } from '../components/mercado/Fontes';
import { Titulo } from '../components/ui';
import { CAMPOS_LISTA, indice, movimentos, oportunidades, proximosLancamentos } from '../lib/dados';
import { brl, data, hoje, IDIOMAS, urlCarta, urlColecao } from '../lib/formato';
import { db, ler } from '../lib/supabase';
import type { CartaLista } from '../lib/tipos';

export const revalidate = 900;

export default async function Inicio() {
  const [top, pt, ja, altas, quedas, compras, proximos, valiosas] = await Promise.all([
    indice('top100'), indice('mercado:pt'), indice('mercado:ja'), movimentos('change_7', true, 5), movimentos('change_7', false, 5),
    oportunidades('compra', 4), proximosLancamentos(hoje()),
    ler<CartaLista[]>(db.from('card_list').select(CAMPOS_LISTA).eq('language', 'pt').neq('level', 'Não confiável').not('image', 'is', null).order('price_brl', { ascending: false, nullsFirst: false }).limit(6)),
  ]);
  const indices = [top, pt, ja].filter(p => p.length > 1);
  const verTudo = (href: string, nome: string) => <Link href={href} className="link inline-flex items-center gap-1 text-sm">{nome}<ArrowRight size={14} aria-hidden /></Link>;
  return (
    <div className="page flex flex-col gap-10">
      <section className="mx-auto w-full max-w-2xl pt-4 text-center sm:pt-10">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Quanto vale sua carta?</h1>
        <p className="sub mx-auto mb-6 mt-2 max-w-md">Preços em reais, histórico e selo de confiabilidade para cartas em português e japonês.</p>
        <Busca grande />
      </section>

      {indices.length > 0 && (
        <section aria-labelledby="t-indices">
          <Titulo id="t-indices" ajuda="Índice encadeado com base 100 na primeira data: mostra se o mercado todo subiu ou caiu, não o preço de uma carta." acao={verTudo('/mercado#indices', 'Ver índices')}>Índices de mercado</Titulo>
          <div className="grid gap-3 sm:grid-cols-3">{indices.map(p => <IndiceResumo key={p[0].key} pontos={p} />)}</div>
        </section>
      )}

      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="t-altas">
          <Titulo id="t-altas" ajuda="Só cartas com selo Confiável e preço a partir de R$ 5." acao={verTudo('/mercado', 'Ver rankings')}>Maiores altas</Titulo>
          {altas.length ? <ListaCartas cartas={altas} /> : <SemRanking />}
        </section>
        <section aria-labelledby="t-quedas">
          <Titulo id="t-quedas" ajuda="Só cartas com selo Confiável e preço a partir de R$ 5.">Maiores quedas</Titulo>
          {quedas.length ? <ListaCartas cartas={quedas} /> : <SemRanking />}
        </section>
      </div>

      <section aria-labelledby="t-compras">
        <Titulo id="t-compras" ajuda="Menor preço atual na Liga abaixo do preço justo, com vendas recentes e selo que não seja Não confiável." acao={verTudo('/mercado#compras', 'Ver todas')}>Boas compras</Titulo>
        <ListaOportunidades itens={compras} vazio="Nenhuma carta atende aos critérios agora. A lista exige vendas concluídas e preço atual na Liga; sem esses dados, nada é sugerido." />
      </section>

      {valiosas.length > 0 && (
        <section aria-labelledby="t-valiosas">
          <Titulo id="t-valiosas" acao={verTudo('/buscar?idioma=pt&ordem=preco_desc', 'Ver mais')}>Mais valiosas em português</Titulo>
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6">{valiosas.map(c => (
            <li key={c.id}><Link href={urlCarta(c.id, c.variant_id)} prefetch={false} className="group block"><CartaImagem base={c.image} nome={c.name} /><span className="mt-2 block truncate text-xs text-ink-2 group-hover:underline">{c.name}</span><span className="block text-sm font-semibold">{brl(c.price_brl)}</span></Link></li>
          ))}</ul>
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
