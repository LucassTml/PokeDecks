import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { PaginaCarta } from '../../../components/carta/PaginaCarta';
import { Osso } from '../../../components/ui';
import type { PontoCurva } from '../../../lib/analise';
import { carregarCarta, carregarSugestoes } from '../../../lib/dados';
import { brl, idDaRota, hoje, IDIOMAS } from '../../../lib/formato';
import { iaLigada } from '../../../lib/ia';
import { db, ler } from '../../../lib/supabase';

export const revalidate = 900;
export const generateStaticParams = () => [];
type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { data: c } = await db.from('card_list').select('name,set_name,number,language,price_brl').eq('id', idDaRota((await params).id)).maybeSingle();
  if (!c) return { title: 'Carta não encontrada' };
  return { title: `${c.name} ${c.number} · ${c.set_name}`, description: `Preço de ${c.name} (${c.set_name}, ${IDIOMAS[c.language]}): ${brl(c.price_brl)}. Histórico, selo de confiabilidade e preço por fonte.` };
}

export default async function Pagina({ params }: Props) {
  const dados = await carregarCarta(idDaRota((await params).id));
  if (!dados) notFound();
  const { carta } = dados;
  const nova = carta.release_date && Date.now() - Date.parse(carta.release_date) < 100 * 86400000;
  const [curva, sugestoes] = await Promise.all([
    nova && carta.rarity ? ler<PontoCurva[]>(db.from('launch_curves').select('day_offset,median_ratio,p25,p75,sample,sets').eq('language', carta.language).eq('rarity', carta.rarity).order('day_offset')) : [],
    carregarSugestoes(carta),
  ]);
  return <Suspense fallback={<div className="page"><Osso className="h-[60vh]" /></div>}><PaginaCarta inicial={dados} curva={curva} hoje={hoje()} ia={iaLigada()} sugestoes={sugestoes} /></Suspense>;
}
