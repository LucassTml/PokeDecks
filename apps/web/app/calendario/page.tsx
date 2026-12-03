import type { Metadata } from 'next';
import { Calendario } from '../../components/Calendario';
import { hoje, somarDias } from '../../lib/formato';
import { db, ler } from '../../lib/supabase';
import type { Lancamento } from '../../lib/tipos';

export const revalidate = 1800;
export const metadata: Metadata = { title: 'Calendário de lançamentos', description: 'Lançamentos de Pokémon TCG no Brasil e no Japão.' };

export default async function Pagina() {
  const dia = hoje();
  const itens = await ler<Lancamento[]>(db.from('calendar').select('*').gte('release_date', somarDias(dia, -730)).order('release_date', { ascending: false }).limit(500));
  return (
    <div className="page">
      <h1 className="h1">Calendário de lançamentos</h1>
      <p className="sub mb-6 mt-1 max-w-2xl">As coleções japonesas costumam sair antes: os preços delas servem de prévia para as cartas que ainda vão chegar aqui.</p>
      <Calendario itens={itens} hoje={dia} />
    </div>
  );
}
