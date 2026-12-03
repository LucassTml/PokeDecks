import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ListaOrdenavel } from '../../../components/ListaOrdenavel';
import { CAMPOS_LISTA } from '../../../lib/dados';
import { num } from '../../../lib/formato';
import { db, ler } from '../../../lib/supabase';
import type { CartaLista } from '../../../lib/tipos';

export const revalidate = 1800;
export const generateStaticParams = () => [];
type Props = { params: Promise<{ dex: string }> };
const especie = async (dex: string) => (/^\d{1,4}$/.test(dex) ? (await ler<{ dex: number; name: string; name_ja: string | null }[]>(db.from('pokemon').select('*').eq('dex', Number(dex)).limit(1)))[0] : undefined);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const e = await especie((await params).dex);
  return { title: e ? `Cartas de ${e.name}` : 'Pokémon não encontrado' };
}
export default async function Pagina({ params }: Props) {
  const { dex } = await params;
  const e = await especie(dex);
  if (!e) notFound();
  const cartas = await ler<CartaLista[]>(db.from('card_list').select(CAMPOS_LISTA).contains('dex', [e.dex]).order('release_date', { ascending: false, nullsFirst: false }).limit(1000));
  return <div className="page"><h1 className="h1">{e.name}</h1><p className="sub mb-6 mt-1">Nº {e.dex}{e.name_ja ? ` · ${e.name_ja}` : ''} · {num(cartas.length)} cartas em português e japonês</p><ListaOrdenavel cartas={cartas} /></div>;
}
