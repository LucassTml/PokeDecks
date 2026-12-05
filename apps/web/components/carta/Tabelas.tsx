import Link from 'next/link';
import { brl, condicao, data, decimal, faixaVendas, FONTES, JANELA_VENDIDO, num, TIPOS_PRECO, urlCarta } from '../../lib/formato';
import type { CartaLista, Mercado, PrecoAtual } from '../../lib/tipos';
import { Atualizado, Tempo } from '../Tempo';
import { Titulo } from '../ui';

const SIMBOLO: Record<string, string> = { USD: 'US$', EUR: '€', JPY: '¥' };
const ORDEM = ['liga', 'tcgplayer', 'cardmarket', 'yuyutei'];
const ESTADOS = ['NM', 'SP', 'MP', 'HP', 'D'];
const original = (p: PrecoAtual) => (p.average == null || p.currency === 'BRL' ? null : `${SIMBOLO[p.currency] ?? p.currency} ${p.currency === 'JPY' ? num(p.average) : decimal(p.average, 2)}`);

interface Linha { idioma: string; valor: number | null; fonte: string | null; quando: string | null; href?: string; nota?: string }

/** A mesma carta em cada idioma, sempre com fonte e horário. */
export function linhasPorIdioma(carta: CartaLista, precos: PrecoAtual[], equivalentes: CartaLista[]): Linha[] {
  const achar = (fonte: string, estado?: string) => precos.find(p => p.kind !== 'vendido' && p.source === fonte && p.condition === (estado ?? 'unspecified'));
  const linha = (idioma: string, p: PrecoAtual | undefined, fonte: string): Linha => ({ idioma, valor: p?.brl ?? null, fonte: p?.source ?? fonte, quando: p?.captured_at ?? null });
  const par = equivalentes[0];
  const ligada = (idioma: string): Linha => par
    ? { idioma, valor: par.price_brl, fonte: par.source, quando: par.captured_at, href: urlCarta(par.id), nota: `${par.set_name} ${par.number}` }
    : { idioma, valor: null, fonte: null, quando: null, nota: 'Nenhuma carta ligada ainda' };
  const externo = achar('tcgplayer') ?? achar('cardmarket');
  if (carta.language === 'pt') {
    const noBrasil = achar('liga', 'NM·EN');
    return [linha('Português', achar('liga', 'NM') ?? achar('liga'), 'liga'), ...(noBrasil ? [linha('Inglês, vendida no Brasil', noBrasil, 'liga')] : []), linha('Inglês', externo, 'tcgplayer'), ligada('Japonês')];
  }
  return [linha('Japonês', achar('yuyutei') ?? externo, 'yuyutei'), linha('Japonês, vendida no Brasil', achar('liga', 'NM') ?? achar('liga'), 'liga'), ligada('Português')];
}

export function Comparacao({ carta, precos, equivalentes }: { carta: CartaLista; precos: PrecoAtual[]; equivalentes: CartaLista[] }) {
  return (
    <section aria-labelledby="t-idiomas" className="panel p-4 sm:p-5">
      <Titulo id="t-idiomas" ajuda="A mesma arte em cada idioma, em reais. Moedas estrangeiras usam a PTAX da data da leitura. A versão em outro idioma só aparece quando a ligação foi revisada no admin.">Preço por idioma</Titulo>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {linhasPorIdioma(carta, precos, equivalentes).map(l => (
          <li key={l.idioma} className="rounded-lg border border-line p-3">
            <p className="text-xs text-ink-2">{l.idioma}</p>
            <p className="mt-1 font-semibold">{l.href ? <Link href={l.href} className="link">{brl(l.valor)}</Link> : brl(l.valor)}</p>
            {l.nota && <p className="fine mt-0.5">{l.nota}</p>}
            <p className="mt-0.5">{l.quando ? <Atualizado fonte={l.fonte} valor={l.quando} /> : l.fonte && <span className="fine">{FONTES[l.fonte]} · sem leitura</span>}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function TabelaFontes({ precos, ingles }: { precos: PrecoAtual[]; ingles: boolean }) {
  const gerais = precos.filter(p => p.condition === 'unspecified').sort((a, b) => ORDEM.indexOf(a.source) - ORDEM.indexOf(b.source) || Number(a.kind === 'vendido') - Number(b.kind === 'vendido'));
  const liga = precos.filter(p => p.source === 'liga' && p.condition !== 'unspecified').sort((a, b) =>
    Number(a.condition.includes('·')) - Number(b.condition.includes('·')) || ESTADOS.indexOf(a.condition.split('·')[0]) - ESTADOS.indexOf(b.condition.split('·')[0]));
  if (!gerais.length && !liga.length) return null;
  return (
    <section aria-labelledby="t-fontes" className="panel overflow-hidden">
      <div className="p-4 pb-0 sm:p-5 sm:pb-0"><Titulo id="t-fontes" ajuda="Preço pedido é o valor do anúncio. Preço vendido é venda concluída. Referência é o valor de mercado publicado pela fonte.">Preço por fonte</Titulo></div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Preço por fonte">
        <table className="tabela">
          <thead><tr><th>Fonte</th><th className="num">Menor</th><th className="num">Médio</th><th className="num">Maior</th><th className="num">Anúncios</th><th>Atualização</th></tr></thead>
          <tbody>{gerais.map(p => (
            <tr key={p.source + p.kind + p.condition}>
              <td><span className="font-medium">{FONTES[p.source] ?? p.source}</span><span className="block text-xs text-ink-3">{TIPOS_PRECO[p.kind]}{p.kind === 'vendido' ? `, ${p.source === 'liga' ? faixaVendas(p.offers ?? 1) : JANELA_VENDIDO[p.source] ?? 'média'}` : ''}{p.source === 'liga' ? ' · todos os estados e acabamentos' : ''}{ingles && ['tcgplayer', 'cardmarket'].includes(p.source) ? ' · carta em inglês' : ''}</span></td>
              <td className="num">{brl(p.min_brl, '–')}</td>
              <td className="num font-medium">{brl(p.average == null ? null : p.brl, '–')}{original(p) && <span className="block whitespace-nowrap text-xs font-normal text-ink-3">{original(p)}</span>}</td>
              <td className="num">{brl(p.max_brl, '–')}</td>
              <td className="num">{p.offers == null || p.kind === 'vendido' ? '–' : num(p.offers)}</td>
              <td className="whitespace-nowrap text-xs text-ink-2"><Tempo valor={p.captured_at} />{p.rate_day && p.currency !== 'BRL' && <span className="block text-ink-3">PTAX de {data(p.rate_day)}</span>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {liga.length > 0 && (
        <details className="border-t border-line">
          <summary className="px-4 py-3 text-sm font-medium sm:px-5">Anúncios da Liga por estado</summary>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Anúncios da Liga por estado">
            <table className="tabela">
              <thead><tr><th>Estado</th><th className="num">Menor</th><th className="num">Médio</th><th className="num">Maior</th><th className="num">Anúncios</th><th className="num">Vendedores</th></tr></thead>
              <tbody>{liga.map(p => (
                <tr key={p.condition}><td>{condicao(p.condition)}</td><td className="num">{brl(p.min_brl, '–')}</td><td className="num">{brl(p.brl)}</td><td className="num">{brl(p.max_brl, '–')}</td><td className="num">{p.offers ?? '–'}</td><td className="num">{p.sellers ?? '–'}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

const JANELAS_CARDMARKET: [string, string][] = [['media_1d', 'último dia'], ['media_7d', 'últimos 7 dias'], ['unspecified', 'últimos 30 dias']];

/** Vendas concluídas resumidas por fonte: o que cada uma publica de forma aberta, sem a lista venda por venda. */
export function ResumoVendas({ precos, mercado, ingles }: { precos: PrecoAtual[]; mercado: Mercado | undefined; ingles: boolean }) {
  const emIngles = ingles ? ' · carta em inglês' : '';
  const linhas: { chave: string; fonte: string; periodo: string; valor: number; detalhe: string; quando: string | null }[] = [];
  if (mercado?.sold_90_avg_brl != null) linhas.push({ chave: 'liga', fonte: 'Liga', periodo: 'últimos 3 meses', valor: mercado.sold_90_avg_brl,
    detalhe: `${faixaVendas(mercado.sold_90_units ?? 1)}${mercado.sold_90_min_brl != null ? `, menor ${brl(mercado.sold_90_min_brl)}` : ''}`, quando: mercado.sold_90_at });
  for (const [condicao, periodo] of JANELAS_CARDMARKET) {
    const p = precos.find(x => x.source === 'cardmarket' && x.kind === 'vendido' && x.condition === condicao);
    if (p) linhas.push({ chave: `cm${condicao}`, fonte: 'Cardmarket', periodo, valor: p.brl, detalhe: `média das vendas na Europa${emIngles}`, quando: p.captured_at });
  }
  const tcg = precos.find(x => x.source === 'tcgplayer' && x.kind === 'referencia' && x.condition === 'unspecified');
  if (tcg) linhas.push({ chave: 'tcg', fonte: 'TCGplayer', periodo: 'vendas recentes', valor: tcg.brl, detalhe: `preço de mercado, calculado pelas últimas vendas nos EUA${emIngles}`, quando: tcg.captured_at });
  if (!linhas.length) return null;
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Resumo de vendas por fonte">
      <table className="tabela">
        <thead><tr><th>Fonte</th><th>Período</th><th className="num">Preço médio vendido</th><th>Atualização</th></tr></thead>
        <tbody>{linhas.map(l => (
          <tr key={l.chave}>
            <td><span className="font-medium">{l.fonte}</span><span className="block text-xs text-ink-3">{l.detalhe}</span></td>
            <td className="whitespace-nowrap">{l.periodo}</td>
            <td className="num font-medium">{brl(l.valor)}</td>
            <td className="whitespace-nowrap text-xs text-ink-2">{l.quando ? <Tempo valor={l.quando} /> : '–'}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
