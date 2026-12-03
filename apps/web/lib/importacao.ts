// Descobre a variante de cada linha do CSV. Sem correspondência única, a linha é recusada em vez de adivinhada.
import { acabamento, semAcento } from './formato';
import type { Importada } from './csv';
import { db, ler } from './supabase';

export interface CandidatoVariante { id: string; finish: string; is_primary: boolean; carta: string; nome: string; numero: string; idioma: string; colecao: string; codigo: string }
export interface Resolvida extends Importada { variant_id: string }

const numeroLimpo = (n: string) => n.split('/')[0].trim().replace(/^0+(?=\d)/, '').toUpperCase();
const idiomaLimpo = (i: string) => { const t = semAcento(i); return /^(pt|por|br)/.test(t) ? 'pt' : /^(j[ap]|nihon)/.test(t) ? 'ja' : ''; };

export function escolher(linha: Importada, candidatos: CandidatoVariante[]): CandidatoVariante | null {
  if (linha.variante) return candidatos.find(c => c.id === linha.variante) ?? null;
  const idioma = idiomaLimpo(linha.idioma), acab = semAcento(linha.acabamento), colecao = semAcento(linha.colecao), carta = semAcento(linha.carta);
  const achados = candidatos.filter(c => numeroLimpo(c.numero) === numeroLimpo(linha.numero)
    && (!idioma || c.idioma === idioma)
    && (!colecao || [semAcento(c.colecao), semAcento(c.codigo)].includes(colecao))
    && (!carta || semAcento(c.nome) === carta)
    && (!acab || semAcento(c.finish) === acab || semAcento(acabamento(c.finish)) === acab));
  const cartas = new Set(achados.map(c => c.carta));
  if (cartas.size !== 1) return null;
  return achados.length === 1 ? achados[0] : acab ? null : achados.find(c => c.is_primary) ?? null;
}

interface Linha { id: string; finish: string; is_primary: boolean; cards: { id: string; name: string; number: string; language: string; sets: { name: string; tcg_id: string } } }
const CAMPOS = 'id,finish,is_primary,cards!inner(id,name,number,language,sets!inner(name,tcg_id))';
const paraCandidato = (v: Linha): CandidatoVariante => ({ id: v.id, finish: v.finish, is_primary: v.is_primary, carta: v.cards.id, nome: v.cards.name, numero: v.cards.number, idioma: v.cards.language, colecao: v.cards.sets.name, codigo: v.cards.sets.tcg_id });

export async function resolverLinhas(itens: Importada[]): Promise<{ prontas: Resolvida[]; erros: string[] }> {
  const diretas = [...new Set(itens.filter(i => i.variante).map(i => i.variante))];
  const numeros = [...new Set(itens.filter(i => !i.variante).flatMap(i => { const n = numeroLimpo(i.numero); return /^\d+$/.test(n) ? [n, n.padStart(2, '0'), n.padStart(3, '0')] : [n]; }))];
  const candidatos: CandidatoVariante[] = [];
  for (let i = 0; i < diretas.length; i += 80) candidatos.push(...(await ler<Linha[]>(db.from('card_variants').select(CAMPOS).in('id', diretas.slice(i, i + 80)))).map(paraCandidato));
  // Um número se repete em todas as coleções: lê as páginas até o fim.
  for (let i = 0; i < numeros.length; i += 10) for (let de = 0; ; de += 1000) {
    const lote = await ler<Linha[]>(db.from('card_variants').select(CAMPOS).in('cards.number', numeros.slice(i, i + 10)).order('id').range(de, de + 999));
    candidatos.push(...lote.map(paraCandidato));
    if (lote.length < 1000) break;
  }
  const prontas: Resolvida[] = [], erros: string[] = [];
  for (const i of itens) {
    const achada = escolher(i, candidatos);
    if (achada) prontas.push({ ...i, variant_id: achada.id });
    else erros.push(`Linha ${i.linha}: carta não encontrada, ou mais de uma possível. Informe coleção, idioma e acabamento, ou a variante.`);
  }
  return { prontas, erros };
}
