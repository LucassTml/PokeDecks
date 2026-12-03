import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ListaOrdenavel } from '../../../components/ListaOrdenavel';
import { CAMPOS_LISTA } from '../../../lib/dados';
import { decodificar, num } from '../../../lib/formato';
import { db, ler } from '../../../lib/supabase';
import type { CartaLista } from '../../../lib/tipos';

export const revalidate = 1800;
export const generateStaticParams = () => [];
type Props = { params: Promise<{ nome: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: `Ilustrações de ${decodificar((await params).nome)}` }; }
export default async function Pagina({ params }: Props) {
  const nome = decodificar((await params).nome);
  const cartas = await ler<CartaLista[]>(db.from('card_list').select(CAMPOS_LISTA).eq('illustrator', nome).order('release_date', { ascending: false, nullsFirst: false }).limit(1000));
  if (!cartas.length) notFound();
  return <div className="page"><h1 className="h1">{nome}</h1><p className="sub mb-6 mt-1">{num(cartas.length)} cartas ilustradas no catálogo</p><ListaOrdenavel cartas={cartas} /></div>;
}
