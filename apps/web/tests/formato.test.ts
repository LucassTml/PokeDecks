import { describe, expect, test } from 'vitest';
import { acabamento, brl, buscaLiga, condicao, data, decodificar, faixaVendas, idDaRota, haQuanto, numeroImpresso, pct, raridade, somarDias, urlCarta } from '../lib/formato';

const limpo = (t: string) => t.replace(/\s/g, ' ');
describe('formatação em pt-BR', () => {
  test('moeda, porcentagem e data', () => {
    expect(limpo(brl(1234.56))).toBe('R$ 1.234,56');
    expect(brl(null)).toBe('Sem cotação');
    expect(pct(0.1234)).toBe('+12,3%');
    expect(pct(-0.05, 0)).toBe('-5%');
    expect(data('2026-12-03')).toBe('03/12/2026');
    // 01:30 UTC ainda é o dia anterior em Brasília.
    expect(data('2026-12-03T01:30:00Z')).toBe('02/12/2026');
  });
  test('há quanto tempo', () => {
    const agora = Date.parse('2026-12-03T12:00:00Z');
    expect(haQuanto('2026-12-03T11:59:50Z', agora)).toBe('agora');
    expect(haQuanto('2026-12-03T11:15:00Z', agora)).toBe('há 45 min');
    expect(haQuanto('2026-12-03T09:00:00Z', agora)).toBe('há 3 h');
    expect(haQuanto('2026-11-28T12:00:00Z', agora)).toBe('há 5 dias');
    expect(haQuanto('2026-12-03T12:05:00Z', agora)).toBe('agora');
  });
  test('rótulos de carta', () => {
    expect(numeroImpresso('199', 165)).toBe('199/165');
    expect(numeroImpresso('4', 65)).toBe('4/065');
    expect(acabamento('reverse · cosmos')).toBe('Reverse holo · cosmos');
    expect(raridade('Special illustration rare')).toBe('Ilustração Rara Especial');
    expect(condicao('NM·EN')).toBe('Quase nova (NM) · em inglês');
    expect(faixaVendas(1)).toBe('menos de 5 vendas em 3 meses');
    expect(faixaVendas(10)).toBe('mais de 10 vendas em 3 meses');
  });
  test('links', () => {
    expect(urlCarta('pt:sv03.5-199', 'pt:sv03.5-199|holo')).toBe('/carta/pt-sv03.5-199?v=holo');
    expect(buscaLiga('Pikachu & Zekrom')).toBe('https://www.ligapokemon.com.br/?view=cards/search&card=Pikachu%20%26%20Zekrom');
    expect(['pt-sv03.5-199', 'pt:sv03.5-199', 'pt%3Asv03.5-199'].map(idDaRota)).toEqual(Array(3).fill('pt:sv03.5-199'));
    expect(idDaRota('ja-S12a-001')).toBe('ja:S12a-001');
    expect(decodificar('%E0%A4%A')).toBe('%E0%A4%A');
    expect(somarDias('2026-02-27', 3)).toBe('2026-03-02');
  });
});
