// Importação e exportação da carteira em CSV. Excel em português usa ponto e vírgula e vírgula decimal.
import { CONDICOES, semAcento } from './formato';
import type { Transacao } from './tipos';

export const COLUNAS = ['tipo', 'variante', 'carta', 'colecao', 'numero', 'idioma', 'acabamento', 'condicao', 'quantidade', 'preco', 'data', 'empresa', 'nota', 'loja', 'notas'] as const;
type Coluna = (typeof COLUNAS)[number];
export type LinhaCsv = Record<Coluna, string>;
const TIPOS: Record<string, Transacao['kind']> = { compra: 'buy', buy: 'buy', venda: 'sell', sell: 'sell', troca: 'trade', trade: 'trade', '': 'buy' };
export const NOME_TIPO: Record<Transacao['kind'], string> = { buy: 'Compra', sell: 'Venda', trade: 'Troca' };

/** Planilhas executam células que começam com = + - @: o apóstrofo impede. */
const proteger = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const celula = (v: string) => (/[";\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

export function gerarCsv(linhas: LinhaCsv[]): string {
  const corpo = linhas.map(l => COLUNAS.map(c => celula(proteger(l[c]))).join(';'));
  return `﻿${[COLUNAS.join(';'), ...corpo].join('\r\n')}\r\n`;
}

export function lerTabela(texto: string): string[][] {
  const limpo = texto.replace(/^﻿/, '');
  const primeira = limpo.slice(0, limpo.search(/[\r\n]|$/));
  const separador = primeira.includes(';') ? ';' : primeira.includes('\t') ? '\t' : ',';
  const linhas: string[][] = [];
  let campo = '', linha: string[] = [], aspas = false;
  for (let i = 0; i < limpo.length; i++) {
    const c = limpo[i];
    if (aspas) {
      if (c === '"' && limpo[i + 1] === '"') { campo += '"'; i++; } else if (c === '"') aspas = false; else campo += c;
    } else if (c === '"' && campo === '') aspas = true;
    else if (c === separador) { linha.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && limpo[i + 1] === '\n') i++;
      linhas.push([...linha, campo]);
      linha = []; campo = '';
    } else campo += c;
  }
  if (campo || linha.length) linhas.push([...linha, campo]);
  return linhas.filter(l => l.some(v => v.trim()));
}

/** Aceita 1.234,56, 1234,56, 1,234.56, 1234.56 e R$. */
export function lerNumero(texto: string): number | null {
  const t = texto.replace(/R\$|\s/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  const virgula = t.lastIndexOf(','), ponto = t.lastIndexOf('.');
  const decimal = virgula > ponto ? ',' : ponto > virgula && !/^\d{1,3}(\.\d{3})+$/.test(t) ? '.' : '';
  const n = Number(decimal === ',' ? t.replaceAll('.', '').replace(',', '.') : decimal === '.' ? t.replaceAll(',', '') : t.replace(/[.,]/g, ''));
  return Number.isFinite(n) ? n : null;
}
export function lerData(texto: string): string | null {
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto.trim());
  const iso = br ? `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}` : texto.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00Z`) : null;
  return d && d.toISOString().slice(0, 10) === iso ? iso : null;
}

export interface Importada {
  linha: number; variante: string; carta: string; colecao: string; numero: string; idioma: string; acabamento: string;
  kind: Transacao['kind']; quantity: number; unit_brl: number; day: string; condition: string; grader: string; grade: string; store: string; notes: string;
}
export function lerCsv(texto: string, hoje: string): { itens: Importada[]; erros: string[] } {
  const [cabecalho, ...corpo] = lerTabela(texto);
  if (!cabecalho) return { itens: [], erros: ['O arquivo está vazio.'] };
  const nomes = cabecalho.map(c => semAcento(c).replace(/\W/g, ''));
  const faltam = (['quantidade', 'preco', 'data'] as const).filter(c => !nomes.includes(c));
  if (faltam.length) return { itens: [], erros: [`Faltam as colunas: ${faltam.join(', ')}.`] };
  if (corpo.length > 5000) return { itens: [], erros: ['O arquivo tem mais de 5.000 linhas. Divida em partes.'] };
  const itens: Importada[] = [], erros: string[] = [];
  corpo.forEach((valores, i) => {
    const l = (c: Coluna) => { const n = nomes.indexOf(c); return n < 0 ? '' : (valores[n] ?? '').trim().replace(/^'(?=[=+\-@])/, ''); };
    const n = i + 2, falha = (m: string) => { erros.push(`Linha ${n}: ${m}`); };
    const kind = TIPOS[semAcento(l('tipo'))], quantity = Number(l('quantidade')), unit = lerNumero(l('preco')), day = lerData(l('data'));
    const condition = (l('condicao') || 'NM').toUpperCase();
    if (!kind) return falha('tipo deve ser compra, venda ou troca.');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) return falha('quantidade deve ser um número inteiro.');
    if (unit == null) return falha('preço inválido.');
    if (!day) return falha('data inválida. Use dd/mm/aaaa.');
    if (day > hoje) return falha('a data está no futuro.');
    if (!(CONDICOES as readonly string[]).includes(condition)) return falha('condição deve ser M, NM, SP, MP, HP ou D.');
    if (!l('variante') && !(l('numero') && (l('colecao') || l('carta')))) return falha('informe a variante, ou número com coleção ou carta.');
    if (Boolean(l('empresa')) !== Boolean(l('nota'))) return falha('carta graduada precisa de empresa e nota.');
    itens.push({ linha: n, variante: l('variante'), carta: l('carta'), colecao: l('colecao'), numero: l('numero'), idioma: l('idioma'), acabamento: l('acabamento'), kind, quantity, unit_brl: Math.round(unit * 100) / 100, day, condition,
      grader: l('empresa').slice(0, 20), grade: l('nota').slice(0, 10), store: l('loja').slice(0, 120), notes: l('notas').slice(0, 1000) });
  });
  return { itens, erros };
}

type Conteudo = Pick<Transacao, 'variant_id' | 'kind' | 'quantity' | 'unit_brl' | 'day' | 'condition' | 'grader' | 'grade' | 'store' | 'notes'>;
const chave = (t: Conteudo) => JSON.stringify([t.variant_id, t.kind, t.quantity, Number(t.unit_brl), t.day, t.condition, t.grader, t.grade, t.store, t.notes]);
/** Separa o que ainda não existe. Reimportar o mesmo arquivo não duplica; duas linhas iguais no arquivo continuam sendo duas. */
export function separarNovas<T extends Conteudo>(itens: T[], existentes: Conteudo[]): { novas: T[]; repetidas: number } {
  const saldo = new Map<string, number>();
  for (const e of existentes) saldo.set(chave(e), (saldo.get(chave(e)) ?? 0) + 1);
  const novas = itens.filter(i => {
    const n = saldo.get(chave(i)) ?? 0;
    if (n) saldo.set(chave(i), n - 1);
    return !n;
  });
  return { novas, repetidas: itens.length - novas.length };
}
