import type { Metadata } from 'next';
import { ListaColecoes } from '../../components/colecao/ListaColecoes';
import { colecoes } from '../../lib/dados';

export const revalidate = 1800;
export const metadata: Metadata = { title: 'Coleções', description: 'Todas as coleções de Pokémon TCG em português e japonês, com valor total em reais.' };

export default async function Pagina() {
  return <div className="page"><h1 className="h1">Coleções</h1><p className="sub mb-6 mt-1">Coleções em português e japonês, com o valor somado das cartas cotadas.</p><ListaColecoes colecoes={(await colecoes()).filter(c => c.cards > 0)} /></div>;
}
