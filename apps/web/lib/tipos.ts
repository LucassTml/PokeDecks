export type Idioma = 'pt' | 'ja';
export type Nivel = 'Confiável' | 'Atenção' | 'Não confiável';

export interface CartaLista {
  id: string; tcg_id: string; set_id: string; set_name: string; series: string | null; release_date: string | null; official: number | null;
  language: Idioma; name: string; name_en: string | null; number: string; number_sort: number; rarity: string | null; rarity_rank: number;
  category: string | null; types: string[]; illustrator: string | null; image: string | null; dex: number[];
  variant_id: string | null; finish: string | null; price_brl: number | null; min_brl: number | null; max_brl: number | null;
  source: string | null; kind: string | null; captured_at: string | null; change_7: number | null; change_30: number | null;
  sparkline: number[] | null; score: number | null; level: Nivel | null; reasons: string[] | null; partial: boolean | null; fair_brl: number | null;
  image_alt_source: string | null;
}
export interface GuiaCompra {
  variant_id: string; current_brl: number | null; current_kind: 'nm' | 'geral' | null; current_at: string | null;
  reference_brl: number | null; reference_kind: 'vendas_3m' | 'justo_vendas' | 'mediana_30' | null; good_brl: number | null;
  status: 'bom' | 'perto' | 'acima' | 'sem_referencia' | 'sem_preco'; launch_day: number | null; expected_change: number | null; wait: boolean | null;
  id: string; name: string; number: string; language: Idioma; image: string | null; set_id: string; set_name: string; official: number | null;
  rarity: string | null; finish: string; level: Nivel | null; score: number | null; release_date?: string | null;
}
export interface Colecao {
  id: string; tcg_id: string; language: Idioma; name: string; name_en: string | null; series: string | null; series_id: string | null;
  release_date: string | null; total: number | null; official: number | null; logo: string | null; symbol: string | null;
  liga_url: string | null; liga_code: string | null; cards: number; priced: number; value_brl: number | null; unreliable_brl: number | null;
  updated_prices: string | null;
}
export interface Mercado {
  variant_id: string; source: string; kind: string; price_brl: number; min_brl: number | null; max_brl: number | null; captured_at: string;
  change_7: number | null; change_30: number | null; sparkline: number[]; liga_min_brl: number | null; liga_avg_brl: number | null;
  international_brl: number | null; japan_brl: number | null; fair_brl: number | null; fair_method: string | null; score: number | null;
  level: Nivel | null; reasons: string[]; partial: boolean | null; median_30: number | null; sales_30: number | null;
  liga_nm_min_brl: number | null; liga_nm_at: string | null;
  /** Resumo público da Liga: média vendida e piso de unidades nos últimos 3 meses. */
  sold_90_avg_brl: number | null; sold_90_min_brl: number | null; sold_90_units: number | null; sold_90_at: string | null;
}
export interface Variante { id: string; card_id: string; finish: string; is_primary: boolean }
export interface PrecoAtual {
  variant_id: string; source: string; kind: string; condition: string; captured_at: string; currency: string; minimum: number | null;
  average: number | null; maximum: number | null; offers: number | null; sellers: number | null; brl: number; min_brl: number | null;
  max_brl: number | null; rate: number; rate_day: string | null;
}
export interface PontoPreco { variant_id: string; source: string; kind: string; day: string; brl: number; min_brl: number | null; max_brl: number | null }
/** Menor, médio e maior anúncio da Liga num estado (NM, SP, MP, HP, D), por dia. */
export interface PontoEstado { variant_id: string; condition: string; day: string; brl: number; min_brl: number | null; max_brl: number | null; offers: number | null }
/** Um anúncio de loja na Liga, da última leitura da página da carta. */
export interface AnuncioLiga {
  variant_id: string; captured_at: string; store_id: string; store: string | null; city: string | null; uf: string | null; rating: number | null;
  physical: boolean; condition: string; language: string; finish: string; graded: boolean; price: number; photo: boolean;
}
export interface LeituraAnuncios { variant_id: string; captured_at: string; listings: number; hidden: number; origin: 'fila' | 'captura' }
export interface PontoVenda { variant_id: string; source: string; day: string; quantity: number; brl: number }
export interface Venda { id: string; variant_id: string; source: string; sold_at: string; brl: number; quantity: number; condition: string | null }
export interface SeloDia { variant_id: string; day: string; score: number; level: Nivel; source: string }
export interface Vinculo { variant_id: string; source: string; external_id: string | null; url: string | null; status: string }
export interface Oportunidade {
  opportunity: 'compra' | 'queda_referencia' | 'queda_liga' | 'importacao'; opportunity_source: string; opportunity_brl: number; reference_brl: number;
  discount: number; reason: string; updated_at: string; id: string; name: string; number: string; language: Idioma; image: string | null;
  set_name: string; rarity: string | null; variant_id: string; finish: string; level: Nivel; score: number; sparkline: number[];
  price_brl: number; captured_at: string;
}
/** Produto lacrado com o preço mais recente: da Liga (brasileiro ou importado) ou do TCGplayer (EUA). */
export interface Lacrado {
  id: string; name: string; kind: 'booster' | 'caixa' | 'etb' | 'blister' | 'box' | 'lata' | 'outro'; packs: number | null; url: string | null;
  image: string | null; region: string; set_id: string | null; set_name: string | null; language: Idioma | null; release_date: string | null; logo: string | null;
  source: string; captured_at: string; brl: number; min_brl: number | null; max_brl: number | null; offers: number | null;
}
export interface PontoIndice { key: string; label: string; day: string; value: number; members: number }
export interface Lancamento { key: string; set_id: string | null; language: Idioma; name: string; release_date: string; total: number | null; origin: string; source_url: string; notes: string | null }
export interface Transacao {
  id: string; variant_id: string; kind: 'buy' | 'sell' | 'trade'; quantity: number; unit_brl: number; day: string; condition: string;
  grader: string; grade: string; store: string; notes: string; created_at: string;
}
export interface DiaCarteira { day: string; value: number; cost: number; missing: number; unreliable_value: number; gain: number }
export interface Faceta { kind: 'raridade' | 'tipo'; language: Idioma; value: string; rank: number; cards: number }
