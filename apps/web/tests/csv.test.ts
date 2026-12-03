import { describe, expect, test } from 'vitest';
import { COLUNAS, gerarCsv, lerCsv, lerData, lerNumero, lerTabela, separarNovas, type LinhaCsv } from '../lib/csv';
import { escolher, type CandidatoVariante } from '../lib/importacao';

const linha = (extra: Partial<LinhaCsv> = {}): LinhaCsv => ({ ...Object.fromEntries(COLUNAS.map(c => [c, ''])) as LinhaCsv, tipo: 'Compra', variante: 'pt:sv03.5-199|holo', quantidade: '2', preco: '1234,56', data: '01/12/2026', condicao: 'NM', ...extra });

describe('CSV', () => {
  test('ida e volta com aspas, ponto e vírgula e quebra de linha', () => {
    const { itens, erros } = lerCsv(gerarCsv([linha({ notas: 'veio "lacrada"; perfeita\nsegunda linha', loja: 'Loja; Centro' })]), '2026-12-03');
    expect(erros).toEqual([]);
    expect(itens[0]).toMatchObject({ kind: 'buy', quantity: 2, unit_brl: 1234.56, day: '2026-12-01', store: 'Loja; Centro', notes: 'veio "lacrada"; perfeita\nsegunda linha' });
  });
  test('célula que viraria fórmula é neutralizada e volta igual', () => {
    const texto = gerarCsv([linha({ notas: '=HYPERLINK("http://x")', loja: '@sum' })]);
    expect(texto).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(lerCsv(texto, '2026-12-03').itens[0]).toMatchObject({ notes: '=HYPERLINK("http://x")', store: '@sum' });
  });
  test('separador por vírgula e tabulação', () => {
    expect(lerTabela('a,b\n1,"2,5"')).toEqual([['a', 'b'], ['1', '2,5']]);
    expect(lerTabela('a\tb\r\n1\t2\r\n\r\n')).toEqual([['a', 'b'], ['1', '2']]);
  });
  test('números e datas', () => {
    expect(['1.234,56', '1234,56', 'R$ 1.234,56', '1,234.56', '1234.56', '1.234', '10'].map(lerNumero)).toEqual([1234.56, 1234.56, 1234.56, 1234.56, 1234.56, 1234, 10]);
    expect(['-5', 'abc', ''].map(lerNumero)).toEqual([null, null, null]);
    expect([lerData('3/2/2026'), lerData('2026-02-03'), lerData('31/02/2026'), lerData('02/2026')]).toEqual(['2026-02-03', '2026-02-03', null, null]);
  });
  test('cada problema aponta a linha', () => {
    const texto = gerarCsv([linha({ tipo: 'doação' }), linha({ quantidade: '1,5' }), linha({ preco: 'x' }), linha({ data: '31/02/2026' }), linha({ data: '04/12/2026' }), linha({ condicao: 'XX' }), linha({ variante: '' }), linha({ empresa: 'PSA' })]);
    const { itens, erros } = lerCsv(texto, '2026-12-03');
    expect(itens).toHaveLength(0);
    expect(erros.map(e => e.slice(0, 8))).toEqual(['Linha 2:', 'Linha 3:', 'Linha 4:', 'Linha 5:', 'Linha 6:', 'Linha 7:', 'Linha 8:', 'Linha 9:']);
    expect(lerCsv('carta;numero\nx;1', '2026-12-03').erros[0]).toMatch(/quantidade, preco, data/);
  });
  test('reimportar não duplica, mas linhas iguais no arquivo contam', () => {
    const item = { variant_id: 'v', kind: 'buy' as const, quantity: 1, unit_brl: 10, day: '2026-01-01', condition: 'NM', grader: '', grade: '', store: '', notes: '' };
    expect(separarNovas([item, item], [])).toMatchObject({ repetidas: 0, novas: [item, item] });
    expect(separarNovas([item, item], [item])).toMatchObject({ repetidas: 1, novas: [item] });
    expect(separarNovas([item], [{ ...item, unit_brl: '10.00' as unknown as number }]).repetidas).toBe(1);
  });
});

describe('carta da linha', () => {
  const c = (extra: Partial<CandidatoVariante>): CandidatoVariante => ({ id: 'a', finish: 'holo', is_primary: true, carta: 'pt:x-4', nome: 'Charizard', numero: '004', idioma: 'pt', colecao: 'Coleção Básica', codigo: 'base1', ...extra });
  const base = { ...lerCsv(gerarCsv([linha({ variante: '', carta: 'charizard', colecao: 'colecao basica', numero: '4/102', idioma: 'PT-BR' })]), '2026-12-03').itens[0] };
  test('acha por número, nome e coleção sem depender de acento', () => {
    expect(escolher(base, [c({}), c({ id: 'b', carta: 'ja:x-4', idioma: 'ja' })])?.id).toBe('a');
    expect(escolher({ ...base, colecao: 'BASE1' }, [c({})])?.id).toBe('a');
  });
  test('sem acabamento usa a variante principal; com acabamento exige o certo', () => {
    const duas = [c({}), c({ id: 'r', finish: 'reverse', is_primary: false })];
    expect(escolher(base, duas)?.id).toBe('a');
    expect(escolher({ ...base, acabamento: 'Reverse holo' }, duas)?.id).toBe('r');
    expect(escolher({ ...base, acabamento: 'Normal' }, duas)).toBeNull();
  });
  test('na dúvida não adivinha', () => {
    expect(escolher({ ...base, colecao: '', carta: 'Charizard' }, [c({}), c({ id: 'b', carta: 'pt:y-4', colecao: 'Outra' })])).toBeNull();
    expect(escolher({ ...base, variante: 'inexistente' }, [c({})])).toBeNull();
  });
});
