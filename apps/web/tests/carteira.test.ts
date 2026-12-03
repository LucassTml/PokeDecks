import { describe, expect, test } from 'vitest';
import { cotacao, posicoes, resumir, variacao } from '../lib/carteira';
import type { Mercado, Transacao } from '../lib/tipos';

let n = 0;
const t = (kind: Transacao['kind'], quantity: number, unit_brl: number, day: string, extra: Partial<Transacao> = {}): Transacao =>
  ({ id: String(++n).padStart(4, '0'), variant_id: 'v', kind, quantity, unit_brl, day, condition: 'NM', grader: '', grade: '', store: '', notes: '', created_at: `${day}T10:00:${String(n % 60).padStart(2, '0')}Z`, ...extra });
const m = (extra: Partial<Mercado>) => ({ variant_id: 'v', source: 'liga', kind: 'pedido', price_brl: 100, min_brl: 80, liga_min_brl: 80, fair_brl: 90, level: 'Confiável', ...extra }) as Mercado;

describe('custo médio', () => {
  test('compras somam e a venda baixa pelo custo médio', () => {
    const [p] = posicoes([t('buy', 2, 100, '2026-01-01'), t('buy', 1, 400, '2026-02-01'), t('sell', 1, 250, '2026-03-01')]);
    expect(p).toMatchObject({ quantidade: 2, custo: 400, realizado: 50 });
  });
  test('a troca realiza lucro como uma venda', () => {
    expect(posicoes([t('buy', 1, 100, '2026-01-01'), t('trade', 1, 130, '2026-01-02')])[0]).toMatchObject({ quantidade: 0, custo: 0, realizado: 30 });
  });
  test('compra retroativa entra na ordem das datas, não do cadastro', () => {
    const venda = t('sell', 1, 50, '2026-03-01'), antiga = t('buy', 1, 20, '2026-01-01');
    expect(posicoes([venda, antiga])[0].realizado).toBe(30);
  });
  test('condição e graduação são posições separadas', () => {
    expect(posicoes([t('buy', 1, 10, '2026-01-01'), t('buy', 1, 5, '2026-01-01', { condition: 'SP' }), t('buy', 1, 90, '2026-01-01', { grader: 'PSA', grade: '10' })])).toHaveLength(3);
  });
  test('não vende o que não tem', () => {
    expect(() => posicoes([t('buy', 1, 10, '2026-01-02'), t('sell', 1, 10, '2026-01-01')])).toThrow(/excede o saldo/);
    expect(() => posicoes([t('buy', 1, 10, '2026-01-01'), t('sell', 1, 10, '2026-01-02', { condition: 'SP' })])).toThrow();
  });
});

describe('valor da carteira', () => {
  test('bases de cálculo', () => {
    expect([cotacao(m({}), 'media'), cotacao(m({}), 'minimo'), cotacao(m({}), 'justo'), cotacao(undefined, 'media')]).toEqual([100, 80, 90, null]);
    expect(cotacao(m({ source: 'tcgplayer', min_brl: 60 }), 'minimo')).toBe(60);
    expect(cotacao(m({ fair_brl: null }), 'justo')).toBeNull();
  });
  test('sem preço e graduada ficam fora do valor e do lucro, mas no custo', () => {
    const lista = posicoes([t('buy', 2, 40, '2026-01-01'), t('buy', 1, 500, '2026-01-01', { grader: 'PSA', grade: '10' }), t('buy', 3, 5, '2026-01-01', { variant_id: 'x' })]);
    const r = resumir(lista, new Map([['v', m({ level: 'Não confiável' })]]), 'media');
    expect(r).toEqual({ valor: 200, custo: 80, custoSemPreco: 515, semPreco: 4, realizado: 0, naoConfiavel: 200 });
  });
  test('variação do período soma os ganhos diários e conta as compras na base', () => {
    const lanc = [t('buy', 1, 100, '2026-01-01'), t('buy', 1, 90, '2026-01-08')];
    const dias = [{ day: '2026-01-01', value: 100, gain: 7 }, { day: '2026-01-02', value: 110, gain: 10 }, { day: '2026-01-08', value: 210, gain: 10 }, { day: '2026-01-09', value: 200, gain: -10 }];
    expect(variacao(dias, 1, lanc)).toEqual({ valor: -10, pct: -10 / 210 });
    expect(variacao(dias, 7, lanc)).toEqual({ valor: 0, pct: 0 });
    expect(variacao(dias, 8, lanc)).toEqual({ valor: 10, pct: 10 / 190 });
    expect(variacao(dias, 30, lanc)).toBeNull();
    expect(variacao([], 1, [])).toBeNull();
  });
});
