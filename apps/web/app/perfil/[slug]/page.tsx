import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CartaImagem } from '../../../components/CartaImagem';
import { Vazio } from '../../../components/ui';
import { acabamento, brl, decodificar, IDIOMAS, num, raridade, urlCarta } from '../../../lib/formato';
import { db, ler } from '../../../lib/supabase';

// Sem cache: quem torna o perfil privado espera que ele suma na hora.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Coleção pública', robots: { index: false } };
interface Perfil { name: string; slug: string; show_values: boolean; cards: { id: string; name: string; number: string; set_name: string; language: string; image: string | null; rarity: string | null; finish: string; condition: string; grader: string; grade: string; quantity: number; value_brl: number | null }[] }

export default async function Pagina({ params }: { params: Promise<{ slug: string }> }) {
  const perfil = await ler<Perfil | null>(db.rpc('public_profile', { p_slug: decodificar((await params).slug) }));
  if (!perfil) notFound();
  const total = perfil.cards.reduce((s, c) => s + (c.value_brl ?? 0), 0);
  return (
    <div className="page">
      <h1 className="h1">Coleção de {perfil.name}</h1>
      <p className="sub mb-6 mt-1">{num(perfil.cards.reduce((s, c) => s + c.quantity, 0))} cartas{perfil.show_values && ` · valor estimado ${brl(total)}`}</p>
      {perfil.cards.length ? (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">{perfil.cards.map(c => (
          <li key={[c.id, c.finish, c.condition, c.grader, c.grade].join()} className="min-w-0">
            <Link href={urlCarta(c.id)} className="group block"><CartaImagem base={c.image} nome={c.name} zoom={false} /><span className="mt-2 block truncate text-sm font-medium group-hover:underline">{c.name}</span></Link>
            <p className="truncate text-xs text-ink-3">{c.set_name} · {c.number} · {IDIOMAS[c.language]}</p>
            <p className="truncate text-xs text-ink-3">{num(c.quantity)}× {acabamento(c.finish)} · {c.condition}{c.grader && ` · ${c.grader} ${c.grade}`}</p>
            <p className="truncate text-xs text-ink-3">{raridade(c.rarity)}</p>
            {perfil.show_values && <p className="mt-1 text-sm font-semibold">{brl(c.value_brl)}</p>}
          </li>
        ))}</ul>
      ) : <Vazio titulo="Coleção vazia" texto="Este perfil ainda não tem cartas." />}
    </div>
  );
}
