import type { Metadata } from 'next';
import { SituacaoFontes } from '../../components/mercado/Fontes';
import { Titulo } from '../../components/ui';

export const revalidate = 900;
export const metadata: Metadata = { title: 'Fontes e metodologia' };
const FONTES = [
  ['Liga Pokémon', 'Preço pedido no Brasil: menor, médio e maior publicados por carta, e anúncios por estado quando a página da carta é lida. O robots.txt pede 6 minutos entre consultas, e o PokeDecks respeita. A carta traz também o resumo público de vendas dos últimos 3 meses. A lista venda por venda exige login na Liga, e a página de histórico é proibida pelo robots.txt: nenhuma das duas é lida, e o histórico nasce das nossas leituras.', 'https://www.ligapokemon.com.br'],
  ['TCGplayer (via tcgcsv)', 'Referência de mercado dos EUA, em dólar, com histórico importado dos arquivos diários da fonte. Para cartas em português, é o preço da carta em inglês.', 'https://tcgcsv.com'],
  ['Cardmarket (via TCGdex)', 'Referência de mercado europeia, em euro. Para cartas em português, é o preço da carta em inglês.', 'https://tcgdex.dev'],
  ['Yuyu-tei', 'Preço pedido em loja no Japão, em iene.', 'https://yuyu-tei.jp'],
  ['MYP Cards', 'Consulta opcional pelo widget oficial, carregada só quando você pede. Não entra no histórico, no selo nem na carteira.', 'https://mypcards.com'],
  ['TCGdex', 'Catálogo: coleções, cartas, variantes, raridades e imagens.', 'https://tcgdex.dev'],
  ['Banco Central (PTAX)', 'Câmbio de dólar, euro e iene. Cada preço usa a PTAX da data da leitura.', 'https://olinda.bcb.gov.br'],
];
const METODO = [
  ['Selo de confiabilidade', 'Nota de 0 a 100 por regras: lançamento recente, liquidez, distância entre anúncios e vendas, dispersão, salto sem volume, concentração de vendedores, diferença internacional, idade do dado e tamanho do histórico. Quando a fonte não informa um dado, o sinal é desligado e a avaliação aparece como parcial. Os limites ficam em workers/config/selo.toml.'],
  ['Preço justo', 'Mediana das vendas recentes, ponderada pela proximidade no tempo, ou a média vendida em 3 meses publicada pela Liga quando não há vendas individuais. Com poucas vendas, se apoia no preço internacional convertido. Sem vendas, é só o internacional, e isso é dito ao lado do valor.'],
  ['Índices', 'Encadeados, base 100: cada dia compara só cartas com preço nos dois dias.'],
  ['Valor esperado do booster', 'Só é calculado quando há chances por raridade cadastradas com fonte citada.'],
  ['Importação', 'Compara o exterior com a Liga somando frete, imposto e taxa de cartão estimados. Os valores são editáveis e não substituem o cálculo da Receita.'],
  ['Inteligência artificial', 'Opcional e limitada a três usos: sugerir vínculos para revisão, converter uma frase em filtros e escrever um texto explicativo. Nunca calcula nem estima preço.'],
];
export default function Pagina() {
  return (
    <div className="page flex flex-col gap-10">
      <div><h1 className="h1">Fontes e metodologia</h1><p className="sub mt-1 max-w-2xl">De onde vem cada número e como ele é calculado. Nenhum preço é inventado: sem leitura, o campo fica vazio.</p></div>
      <section aria-labelledby="t-f"><Titulo id="t-f">Fontes</Titulo><dl className="panel divide-y divide-line">{FONTES.map(([n, t, u]) => <div key={n} className="p-4"><dt className="font-medium"><a className="link" href={u} target="_blank" rel="noopener noreferrer">{n}</a></dt><dd className="sub mt-1">{t}</dd></div>)}</dl></section>
      <section aria-labelledby="t-m"><Titulo id="t-m">Metodologia</Titulo><dl className="panel divide-y divide-line">{METODO.map(([n, t]) => <div key={n} className="p-4"><dt className="font-medium">{n}</dt><dd className="sub mt-1">{t}</dd></div>)}</dl></section>
      <section aria-labelledby="t-g"><Titulo id="t-g">Gráficos</Titulo><p className="sub">Os gráficos usam TradingView Lightweight Charts™, © TradingView, Inc. <a className="link" href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">tradingview.com</a></p></section>
      <SituacaoFontes />
    </div>
  );
}
