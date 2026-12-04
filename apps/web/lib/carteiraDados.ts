// Leitura de tudo que a carteira mostra.
import { db, ler } from './supabase';
import type { Base } from './carteira';
import type { DiaCarteira, Idioma, Mercado, Transacao } from './tipos';

export interface CartaDaCarteira {
  variante: string; acabamento: string; carta: string; nome: string; numero: string; oficial: number | null; imagem: string | null;
  raridade: string | null; idioma: Idioma; colecao: string; nomeColecao: string;
}
export interface DadosCarteira {
  lancamentos: Transacao[]; cartas: Map<string, CartaDaCarteira>; mercado: Map<string, Mercado>; dias: DiaCarteira[]; base: Base;
}

async function tudo<T>(pagina: (de: number, ate: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const linhas: T[] = [];
  for (let de = 0; ; de += 1000) {
    const lote = await ler<T[]>(pagina(de, de + 999));
    linhas.push(...lote);
    if (lote.length < 1000) return linhas;
  }
}
async function porLotes<T>(ids: string[], consulta: (lote: string[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const lotes = [];
  for (let i = 0; i < ids.length; i += 80) lotes.push(ler<T[]>(consulta(ids.slice(i, i + 80))));
  return (await Promise.all(lotes)).flat();
}

interface LinhaVariante { id: string; finish: string; cards: { id: string; name: string; number: string; image: string | null; image_alt: string | null; rarity: string | null; language: Idioma; set_id: string; sets: { name: string; official: number | null } } }
export async function cartasDasVariantes(ids: string[]): Promise<Map<string, CartaDaCarteira>> {
  const linhas = await porLotes<LinhaVariante>(ids, l => db.from('card_variants').select('id,finish,cards(id,name,number,image,image_alt,rarity,language,set_id,sets(name,official))').in('id', l));
  return new Map(linhas.map(v => [v.id, {
    variante: v.id, acabamento: v.finish, carta: v.cards.id, nome: v.cards.name, numero: v.cards.number, oficial: v.cards.sets.official, imagem: v.cards.image ?? v.cards.image_alt,
    raridade: v.cards.rarity, idioma: v.cards.language, colecao: v.cards.set_id, nomeColecao: v.cards.sets.name,
  }]));
}
export const mercadoDasVariantes = async (ids: string[]) =>
  new Map((await porLotes<Mercado>(ids, l => db.from('variant_market').select('*').in('variant_id', l))).map(m => [m.variant_id, m]));

export async function carregarCarteira(usuario: string): Promise<DadosCarteira> {
  const [lancamentos, dias, perfil] = await Promise.all([
    tudo<Transacao>((de, ate) => db.from('transactions').select('id,variant_id,kind,quantity,unit_brl,day,condition,grader,grade,store,notes,created_at').order('day').order('created_at').order('id').range(de, ate)),
    tudo<DiaCarteira>((de, ate) => db.from('portfolio_value_daily').select('day,value,cost,missing,unreliable_value,gain').order('day').range(de, ate)),
    ler<{ valuation: Base }[]>(db.from('profiles').select('valuation').eq('user_id', usuario)),
  ]);
  const ids = [...new Set(lancamentos.map(t => t.variant_id))];
  const [cartas, mercado] = await Promise.all([cartasDasVariantes(ids), mercadoDasVariantes(ids)]);
  return { lancamentos, cartas, mercado, dias, base: perfil[0]?.valuation ?? 'media' };
}
