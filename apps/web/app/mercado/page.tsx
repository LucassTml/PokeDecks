import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ListaCartas } from '../../components/Cartas';
import { Indices } from '../../components/mercado/Indices';
import { ListaOportunidades } from '../../components/mercado/Oportunidades';
import { SituacaoFontes } from '../../components/mercado/Fontes';
import { Curvas } from '../../components/mercado/Curvas';
import { Osso, Titulo } from '../../components/ui';
import { CAMPOS_LISTA, movimentos, oportunidades } from '../../lib/dados';
import { db, ler } from '../../lib/supabase';
import type { CartaLista, PontoIndice } from '../../lib/tipos';

export const revalidate = 900;
export const metadata: Metadata = { title: 'Mercado', description: 'Índices, rankings, boas compras e oportunidades de importação de cartas Pokémon.' };

const GRUPOS: [RegExp, string][] = [[/^(top|mercado)/, 'Geral'], [/^era:/, 'Eras'], [/^set:pt/, 'Coleções PT'], [/^set:ja/, 'Coleções JP']];

export default async function Pagina() {
  const [chaves, altas7, quedas7, altas30, quedas30, compras, quedasRef, importar, caras] = await Promise.all([
    ler<Pick<PontoIndice, 'key' | 'label' | 'day'>[]>(db.from('index_list').select('*').order('label')),
    movimentos('change_7', true), movimentos('change_7', false), movimentos('change_30', true), movimentos('change_30', false),
    oportunidades('compra'), oportunidades('queda_referencia'), oportunidades('importacao'),
    ler<CartaLista[]>(db.from('card_list').select(CAMPOS_LISTA).neq('level', 'Não confiável').order('price_brl', { ascending: false, nullsFirst: false }).limit(10)),
  ]);
  const opcoes = chaves.map(c => ({ key: c.key, label: c.label, grupo: GRUPOS.find(([r]) => r.test(c.key))?.[1] ?? 'Outros' }))
    .sort((a, b) => GRUPOS.findIndex(g => g[1] === a.grupo) - GRUPOS.findIndex(g => g[1] === b.grupo) || a.label.localeCompare(b.label, 'pt-BR'));
  const ranking = (titulo: string, cartas: CartaLista[], periodo: 'change_7' | 'change_30') => (
    <section aria-label={titulo}><h3 className="mb-2 text-sm font-medium text-ink-2">{titulo}</h3>
      {cartas.length ? <ListaCartas cartas={cartas} periodo={periodo} /> : <p className="sub panel p-4">Sem cartas com selo Confiável e histórico suficiente.</p>}</section>
  );
  return (
    <div className="page flex flex-col gap-12">
      <div><h1 className="h1">Mercado</h1><p className="sub mt-1">Índices, rankings e oportunidades. Cartas com selo Não confiável ficam de fora.</p></div>
      <section id="indices" aria-labelledby="t-indices" className="scroll-mt-28"><Titulo id="t-indices" ajuda="Índice encadeado, base 100: cada dia compara só as cartas que têm preço nos dois dias, então entrar uma carta nova não muda o índice.">Índices</Titulo>
        <Suspense fallback={<Osso className="h-80" />}><Indices opcoes={opcoes} /></Suspense></section>
      <section id="rankings" aria-labelledby="t-rankings"><Titulo id="t-rankings" ajuda="Só cartas com selo Confiável e preço a partir de R$ 5.">Altas e quedas</Titulo>
        <div className="grid gap-6 lg:grid-cols-2">{ranking('Altas em 7 dias', altas7, 'change_7')}{ranking('Quedas em 7 dias', quedas7, 'change_7')}{ranking('Altas em 30 dias', altas30, 'change_30')}{ranking('Quedas em 30 dias', quedas30, 'change_30')}</div></section>
      <section id="compras" aria-labelledby="t-compras" className="scroll-mt-28"><Titulo id="t-compras" ajuda="Menor preço atual na Liga abaixo do preço justo, com vendas mínimas em 30 dias e selo que não seja Não confiável.">Boas compras</Titulo>
        <ListaOportunidades itens={compras} vazio="Nenhuma carta atende aos critérios. A lista exige preço atual na Liga e pelo menos 10 vendas em 3 meses, dados que chegam conforme cada carta é lida." /></section>
      <section aria-labelledby="t-quedas"><Titulo id="t-quedas" ajuda="Referência internacional atual abaixo da própria mediana de 30 dias. É o preço da carta no exterior, não na Liga.">Abaixo da mediana de 30 dias</Titulo>
        <ListaOportunidades itens={quedasRef} vazio="Nenhuma carta com leituras suficientes está bem abaixo da própria mediana de 30 dias." /></section>
      <section id="importacao" aria-labelledby="t-importar"><Titulo id="t-importar" ajuda="Compara a média da Liga com o preço japonês ou internacional somado de frete, impostos e taxa de cartão estimados em workers/config/mercado.toml.">Oportunidades de importação</Titulo>
        <ListaOportunidades itens={importar} vazio="Nenhuma diferença relevante entre a Liga e o exterior, já com frete e impostos. A lista cresce conforme mais cartas são lidas na Liga." /></section>
      <section aria-labelledby="t-curvas"><Titulo id="t-curvas" ajuda="Mediana da variação de preço, em dólar, das cartas de cada raridade nos primeiros 120 dias das coleções anteriores. Dia 0 = 1,0.">Espere para comprar: curva depois do lançamento</Titulo><Curvas /></section>
      <section aria-labelledby="t-caras"><Titulo id="t-caras">Mais caras</Titulo><ListaCartas cartas={caras} periodo="change_30" /></section>
      <SituacaoFontes />
    </div>
  );
}
