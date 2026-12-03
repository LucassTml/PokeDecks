// Progresso e metas de coleção, calculados com as cartas que o usuário possui (saldo positivo).
import { db, ler } from './supabase';

export interface VarianteColecao { id: string; is_primary: boolean; card_id: string; rarity: string | null; price: number | null }
export interface Meta { set_id: string; kind: 'all' | 'master' | 'rarity'; rarity: string }
export interface Contagem { tem: number; total: number; custo: number; semPreco: number }
export interface ProgressoColecao extends Contagem { metas: (Meta & Contagem)[] }

/** Conta cartas (qualquer variante serve) ou, no master set, cada variante. Falta sem preço é contada à parte. */
export function contar(variantes: VarianteColecao[], possui: Set<string>, modo: 'cartas' | 'variantes'): Contagem {
  const grupos = new Map<string, VarianteColecao[]>();
  for (const v of variantes) {
    const chave = modo === 'cartas' ? v.card_id : v.id;
    grupos.set(chave, [...(grupos.get(chave) ?? []), v]);
  }
  const r: Contagem = { tem: 0, total: grupos.size, custo: 0, semPreco: 0 };
  for (const g of grupos.values()) {
    if (g.some(v => possui.has(v.id))) { r.tem++; continue; }
    const preco = (g.find(v => v.is_primary) ?? g[0]).price;
    if (preco == null) r.semPreco++; else r.custo += preco;
  }
  return r;
}

export function calcularMeta(meta: Meta, variantes: VarianteColecao[], possui: Set<string>): Meta & Contagem {
  const alvo = meta.kind === 'rarity' ? variantes.filter(v => v.rarity === meta.rarity) : variantes;
  return { ...meta, ...contar(alvo, possui, meta.kind === 'master' ? 'variantes' : 'cartas') };
}

export async function carregarProgresso(colecao: string): Promise<ProgressoColecao> {
  const [cartas, posse, metas] = await Promise.all([
    ler<{ id: string; rarity: string | null; card_variants: { id: string; is_primary: boolean; variant_market: { price_brl: number } | { price_brl: number }[] | null }[] }[]>(
      db.from('cards').select('id,rarity,card_variants(id,is_primary,variant_market(price_brl))').eq('set_id', colecao).limit(1000)),
    ler<{ variant_id: string }[]>(db.from('holdings').select('variant_id')),
    ler<Meta[]>(db.from('collection_goals').select('set_id,kind,rarity').eq('set_id', colecao)),
  ]);
  const variantes = cartas.flatMap(c => c.card_variants.map(v => {
    const m = Array.isArray(v.variant_market) ? v.variant_market[0] : v.variant_market;
    return { id: v.id, is_primary: v.is_primary, card_id: c.id, rarity: c.rarity, price: m?.price_brl ?? null };
  }));
  const possui = new Set(posse.map(p => p.variant_id));
  return { ...contar(variantes, possui, 'cartas'), metas: metas.map(m => calcularMeta(m, variantes, possui)) };
}
