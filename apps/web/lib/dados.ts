// Leituras usadas nas páginas. Funcionam no servidor (ISR) e no navegador (para atualizar depois de uma coleta).
import type {
  CartaLista, Colecao, Mercado, Oportunidade, PontoIndice, PontoPreco, PontoVenda, PrecoAtual, SeloDia, Variante, Venda, Vinculo, Lancamento,
} from './tipos';
import { db, ler } from './supabase';

export const CAMPOS_LISTA = 'id,tcg_id,set_id,set_name,series,release_date,official,language,name,name_en,number,number_sort,rarity,rarity_rank,category,types,illustrator,image,dex,variant_id,finish,price_brl,min_brl,max_brl,source,kind,captured_at,change_7,change_30,sparkline,score,level,reasons,partial,fair_brl,image_alt_source';
/** Campos da página Comprar (visão buy_list). */
export const CAMPOS_GUIA = 'variant_id,current_brl,current_kind,current_at,reference_brl,reference_kind,good_brl,status,launch_day,expected_change,wait,id,name,number,language,image,set_id,set_name,official,rarity,finish,level,score';

export interface DadosCarta {
  carta: CartaLista; variantes: Variante[]; mercado: Mercado[]; precos: PrecoAtual[]; historico: PontoPreco[]; volume: PontoVenda[]; vendas: Venda[];
  selos: SeloDia[]; vinculos: Vinculo[]; equivalentes: CartaLista[]; justo: { variant_id: string; sales_used: number; method: string } | null;
  /** Código da coleção na Liga: deixa a busca de lá restrita à coleção da carta. */
  ligaCode: string | null;
}

/** O PostgREST devolve no máximo 1000 linhas por vez. */
async function tudo<T>(pagina: (de: number, ate: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const linhas: T[] = [];
  for (let de = 0; ; de += 1000) {
    const lote = await ler<T[]>(pagina(de, de + 999));
    linhas.push(...lote);
    if (lote.length < 1000) return linhas;
  }
}

export async function carregarCarta(id: string): Promise<DadosCarta | null> {
  const carta = (await ler<CartaLista[]>(db.from('card_list').select(CAMPOS_LISTA).eq('id', id).limit(1)))[0];
  if (!carta) return null;
  const variantes = await ler<Variante[]>(db.from('card_variants').select('id,card_id,finish,is_primary').eq('card_id', id).order('is_primary', { ascending: false }).order('finish'));
  const ids = variantes.map(v => v.id);
  const par = carta.language === 'ja' ? 'pt_card_id' : 'ja_card_id';
  const [mercado, precos, historico, volume, vendas, selos, vinculos, pares, justos, colecao] = await Promise.all([
    ler<Mercado[]>(db.from('variant_market').select('*').in('variant_id', ids)),
    ler<PrecoAtual[]>(db.from('latest_prices').select('*').in('variant_id', ids)),
    tudo<PontoPreco>((de, ate) => db.from('daily_prices').select('variant_id,source,kind,day,brl,min_brl,max_brl').in('variant_id', ids).order('day').order('variant_id').order('source').range(de, ate)),
    ler<PontoVenda[]>(db.from('daily_sales').select('*').in('variant_id', ids).order('day')),
    ler<Venda[]>(db.from('sales').select('id,variant_id,source,sold_at,brl,quantity,condition').in('variant_id', ids).order('sold_at', { ascending: false }).limit(40)),
    ler<SeloDia[]>(db.from('reliability_scores').select('variant_id,day,score,level,source').in('variant_id', ids).order('day', { ascending: false }).limit(200)),
    ler<Vinculo[]>(db.from('source_mappings').select('variant_id,source,external_id,url,status').in('variant_id', ids).in('status', ['approved', 'automatic'])),
    ler<Record<string, string>[]>(db.from('card_equivalents').select('ja_card_id,pt_card_id').eq(carta.language === 'ja' ? 'ja_card_id' : 'pt_card_id', id).eq('status', 'approved')),
    ler<{ variant_id: string; sales_used: number; method: string }[]>(db.from('fair_prices').select('variant_id,sales_used,method').in('variant_id', ids).order('day', { ascending: false }).limit(1)),
    ler<{ liga_code: string | null }[]>(db.from('sets').select('liga_code').eq('id', carta.set_id).limit(1)),
  ]);
  const equivalentes = pares.length ? await ler<CartaLista[]>(db.from('card_list').select(CAMPOS_LISTA).in('id', pares.map(p => p[par]))) : [];
  return { carta, variantes, mercado, precos, historico, volume, vendas, selos, vinculos, equivalentes, justo: justos[0] ?? null, ligaCode: colecao[0]?.liga_code ?? null };
}

export const cartasDaColecao = (id: string) =>
  ler<CartaLista[]>(db.from('card_list').select(CAMPOS_LISTA).eq('set_id', id).order('number_sort').order('number').limit(1000));
export const colecoes = () => ler<Colecao[]>(db.from('set_summary').select('*').order('release_date', { ascending: false, nullsFirst: false }).limit(1000));
export const colecao = async (id: string) => (await ler<Colecao[]>(db.from('set_summary').select('*').eq('id', id).limit(1)))[0] ?? null;

export function movimentos(campo: 'change_7' | 'change_30', alta: boolean, limite = 10) {
  const q = db.from('movers').select(CAMPOS_LISTA).not(campo, 'is', null);
  return ler<CartaLista[]>((alta ? q.gt(campo, 0) : q.lt(campo, 0)).order(campo, { ascending: !alta }).limit(limite));
}
export function oportunidades(tipo: Oportunidade['opportunity'], limite = 20) {
  return ler<Oportunidade[]>(db.from('opportunity_list').select('*').eq('opportunity', tipo).order('discount', { ascending: false }).limit(limite));
}
export const indice = (chave: string) => tudo<PontoIndice>((de, ate) => db.from('market_indices').select('*').eq('key', chave).order('day').range(de, ate));
export const proximosLancamentos = (aPartirDe: string, limite = 5) =>
  ler<Lancamento[]>(db.from('calendar').select('*').gte('release_date', aPartirDe).order('release_date').limit(limite));
