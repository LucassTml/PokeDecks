import type { Metadata } from 'next';
import { FiltrosBusca } from '../../components/busca/FiltrosBusca';
import { ResultadosBusca } from '../../components/busca/Resultados';
import { iaLigada } from '../../lib/ia';
import { db, ler } from '../../lib/supabase';
import type { CartaLista, Faceta } from '../../lib/tipos';

export const metadata: Metadata = { title: 'Buscar cartas' };
const POR_PAGINA = 30;
const numero = (v: string | undefined) => { const n = parseFloat((v ?? '').replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : null; };

export default async function Pagina({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const bruto = await searchParams;
  const p = Object.fromEntries(Object.entries(bruto).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as Record<string, string | undefined>;
  const pagina = Math.max(1, Math.min(200, Number.parseInt(p.pagina ?? '1', 10) || 1));
  const [cartas, facetas, colecoes] = await Promise.all([
    ler<CartaLista[]>(db.rpc('search_cards', {
      p_query: p.q ?? '', p_language: p.idioma === 'pt' || p.idioma === 'ja' ? p.idioma : null, p_set: p.colecao || null, p_rarity: p.raridade || null, p_type: p.tipo || null,
      p_min: numero(p.min), p_max: numero(p.max), p_order: p.ordem ?? 'relevancia', p_limit: POR_PAGINA + 1, p_offset: (pagina - 1) * POR_PAGINA,
    })),
    ler<Faceta[]>(db.from('card_facets').select('*').order('rank', { ascending: false }).order('value')),
    ler<{ id: string; name: string; language: string }[]>(db.from('sets').select('id,name,language').order('release_date', { ascending: false, nullsFirst: false }).limit(1000)),
  ]);
  return (
    <div className="page">
      <h1 className="h1 mb-5">{p.q ? `Resultados para “${p.q}”` : 'Buscar cartas'}</h1>
      <FiltrosBusca key={JSON.stringify(p)} valores={p} facetas={facetas} colecoes={colecoes} ia={iaLigada()} />
      <ResultadosBusca cartas={cartas.slice(0, POR_PAGINA)} pagina={pagina} temMais={cartas.length > POR_PAGINA} parametros={p} />
    </div>
  );
}
