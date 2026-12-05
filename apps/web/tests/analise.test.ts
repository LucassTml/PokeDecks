import { describe, expect, test } from 'vitest';
import { vinculoMypValido } from '../components/carta/MypPreco';
import { montarSeries, resumoEstados, seriesPadrao, seriesPorEstado } from '../components/carta/GraficoPreco';
import { linhasPorIdioma } from '../components/carta/Tabelas';
import { variacaoEm } from '../components/mercado/Indices';
import { destinoSeguro } from '../components/conta/Conta';
import { expectativa, valorDoBooster, type PontoCurva } from '../lib/analise';
import { extrairNumero } from '../lib/numeroCarta';
import { calcularMeta, contar, type VarianteColecao } from '../lib/progresso';
import type { CartaLista, PontoPreco, PrecoAtual } from '../lib/tipos';

describe('progresso de coleção', () => {
  const v = (id: string, card_id: string, price: number | null, is_primary = true, rarity = 'Rara'): VarianteColecao => ({ id, card_id, price, is_primary, rarity });
  const lista = [v('a', '1', 10), v('a-r', '1', 99, false), v('b', '2', 20, true, 'Comum'), v('c', '3', null)];
  test('qualquer variante completa a carta; o custo usa a principal e separa quem não tem preço', () => {
    expect(contar(lista, new Set(['a-r']), 'cartas')).toEqual({ tem: 1, total: 3, custo: 20, semPreco: 1 });
    expect(contar(lista, new Set(), 'cartas')).toEqual({ tem: 0, total: 3, custo: 30, semPreco: 1 });
  });
  test('master set conta cada variante e a meta por raridade filtra', () => {
    expect(calcularMeta({ set_id: 's', kind: 'master', rarity: '' }, lista, new Set(['a']))).toMatchObject({ tem: 1, total: 4, custo: 119, semPreco: 1 });
    expect(calcularMeta({ set_id: 's', kind: 'rarity', rarity: 'Comum' }, lista, new Set())).toMatchObject({ tem: 0, total: 1, custo: 20 });
  });
});

describe('curva de lançamento', () => {
  const p = (day_offset: number, median_ratio: number): PontoCurva => ({ day_offset, median_ratio, p25: median_ratio * 0.8, p75: median_ratio * 1.2, sample: 50, sets: 4 });
  test('compara o dia atual com 30 dias à frente', () => {
    const e = expectativa([p(0, 1), p(14, 0.8), p(60, 0.6)], '2026-12-01', '2026-12-15')!;
    expect(e).toMatchObject({ idade: 14, dia: 60, amostra: 50, colecoes: 4 });
    expect(e.mediana).toBeCloseTo(-0.25);
  });
  test('sem base, coleção velha ou futura não diz nada', () => {
    expect(expectativa([p(0, 1)], '2026-12-01', '2026-12-15')).toBeNull();
    expect(expectativa([p(0, 1), p(60, 0.6)], '2026-01-01', '2026-12-15')).toBeNull();
    expect(expectativa([p(0, 1), p(60, 0.6)], '2027-01-01', '2026-12-15')).toBeNull();
    expect(expectativa([p(0, 1), p(60, 0.6)], '2026-11-10', '2026-12-15')).toBeNull();   // distante demais de um ponto conhecido
  });
});

test('valor do booster soma chance × média e avisa o que não tem preço', () => {
  const base = { source_url: 'https://x', source_note: 'n', updated_at: '' };
  const r = valorDoBooster([{ rarity: 'A', chance: 0.02, ...base }, { rarity: 'B', chance: 0.5, ...base }], [{ rarity: 'A', rank: 1, cards: 2, priced: 2, avg_brl: 300, total_brl: 600 }]);
  expect(r.total).toBeCloseTo(6);
  expect(r.semPreco).toBe(1);
});

describe('gráfico', () => {
  const p = (source: string, day: string, kind = 'pedido', brl = 10): PontoPreco => ({ variant_id: 'v', source, kind, day, brl, min_brl: null, max_brl: null });
  test('a Liga vem primeiro e, com um ponto só, outra fonte com histórico a acompanha', () => {
    const series = montarSeries([p('tcgplayer', '2026-01-01', 'referencia'), p('tcgplayer', '2026-01-08', 'referencia'), p('liga', '2026-01-08')], []);
    expect(series.map(s => s.id)).toEqual(['liga:pedido', 'tcgplayer:referencia']);
    expect(seriesPadrao(series)).toEqual(['liga:pedido', 'tcgplayer:referencia']);
    expect(seriesPadrao(montarSeries([p('liga', '2026-01-07'), p('liga', '2026-01-08')], []))).toEqual(['liga:pedido']);
    expect(seriesPadrao([])).toEqual([]);
  });
  test('preço vendido nunca se mistura com o pedido', () => {
    const series = montarSeries([p('liga', '2026-01-08'), p('liga', '2026-01-08', 'vendido', 8)], [{ variant_id: 'v', source: 'liga', day: '2026-01-08', quantity: 1, brl: 9 }]);
    expect(series.map(s => [s.id, Boolean(s.tracejada)])).toEqual([['liga:pedido', false], ['liga:vendido3m', true], ['liga:vendido', true]]);
  });
});

test('índice: variação usa o último valor até a data', () => {
  const p = (day: string, value: number) => ({ key: 'k', label: 'k', day, value, members: 10 });
  expect(variacaoEm([p('2026-11-01', 100), p('2026-11-30', 110)], 7)).toBeCloseTo(0.1);
  expect(variacaoEm([p('2026-11-30', 110)], 7)).toBeNull();
});

describe('preço por idioma', () => {
  const preco = (source: string, condition: string, brl: number, kind = 'pedido') => ({ source, condition, kind, brl, captured_at: '2026-12-01T00:00:00Z' }) as PrecoAtual;
  const carta = (language: 'pt' | 'ja') => ({ id: 'x', language, set_name: 'S', number: '1' }) as CartaLista;
  test('carta em português separa o anúncio em inglês no Brasil e não usa o preço vendido', () => {
    const l = linhasPorIdioma(carta('pt'), [preco('liga', 'unspecified', 5, 'vendido'), preco('liga', 'unspecified', 10), preco('liga', 'NM', 12), preco('liga', 'NM·EN', 14), preco('tcgplayer', 'unspecified', 20, 'referencia')], []);
    expect(l.map(x => [x.idioma, x.valor])).toEqual([['Português', 12], ['Inglês, vendida no Brasil', 14], ['Inglês', 20], ['Japonês', null]]);
    expect(linhasPorIdioma(carta('pt'), [preco('liga', 'unspecified', 5, 'vendido'), preco('liga', 'unspecified', 10)], [])[0].valor).toBe(10);
  });
  test('carta japonesa só mostra a versão em português quando há ligação revisada', () => {
    const par = { id: 'pt:y', set_name: 'Y', number: '9', price_brl: 33, source: 'liga', captured_at: '2026-12-01T00:00:00Z' } as CartaLista;
    expect(linhasPorIdioma(carta('ja'), [preco('yuyutei', 'unspecified', 40)], []).at(-1)).toMatchObject({ valor: null, nota: 'Nenhuma carta ligada ainda' });
    expect(linhasPorIdioma(carta('ja'), [], [par]).at(-1)).toMatchObject({ valor: 33, href: '/carta/pt-y' });
  });
});

test('vínculo do MYP exige o produto certo no domínio certo', () => {
  expect(vinculoMypValido('456815', 'https://mypcards.com/pokemon/produto/456815/pikachu-ex')).toBe(true);
  for (const url of ['https://mypcards.com/pokemon/produto/1/x', 'https://mypcards.com.br/pokemon/produto/456815', 'http://mypcards.com/pokemon/produto/456815', 'https://a@mypcards.com/pokemon/produto/456815', 'nada', null])
    expect(vinculoMypValido('456815', url)).toBe(false);
  expect(vinculoMypValido('1"><script>', 'https://mypcards.com/pokemon/produto/1')).toBe(false);
});

test('scanner lê o número impresso e recusa o que não é', () => {
  expect(extrairNumero('Illus. 199/165 SV')).toBe('199/165');
  expect(extrairNumero('4 / 102')).toBe('4/102');
  expect(extrairNumero('lixo 0/165 9/9 5000/165 12|165')).toBe('12/165');
  expect(extrairNumero('HP 330 2023')).toBeNull();
});

test('depois do login só volta para caminhos internos', () => {
  expect(destinoSeguro('/carta/x?v=holo')).toBe('/carta/x?v=holo');
  for (const ruim of ['//mal.example', '/\\mal.example', 'https://mal.example', 'javascript:alert(1)', null]) expect(destinoSeguro(ruim)).toBe('/carteira');
});

test('preço por estado: uma linha por estado, menor anúncio, e diferença para o NM', () => {
  const e = (condition: string, day: string, brl: number, min_brl: number | null) => ({ variant_id: 'v', condition, day, brl, min_brl, max_brl: null, offers: 2 });
  const series = seriesPorEstado([e('SP', '2026-12-01', 90, 80), e('NM', '2026-12-01', 120, 100), e('NM', '2026-12-02', 125, 110)]);
  expect(series.map(s => s.id)).toEqual(['estado:NM', 'estado:SP']);
  expect(series[0].pontos.map(p => p.valor)).toEqual([100, 110]);
  const preco = (condition: string, brl: number, min_brl: number) => ({ source: 'liga', kind: 'pedido', condition, brl, min_brl, offers: 3 }) as unknown as PrecoAtual;
  const resumo = resumoEstados([preco('SP', 90, 75), preco('NM', 120, 100), preco('NM·EN', 50, 40)]);
  expect(resumo.map(r => [r.estado, r.menor, r.diferenca])).toEqual([['NM', 100, null], ['SP', 75, -0.25]]);
});
