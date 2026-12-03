'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { brl, decimal, IDIOMAS, num, urlColecao } from '../../lib/formato';
import { db, ler } from '../../lib/supabase';
import { Barra } from '../colecao/Progresso';
import { Osso, Vazio } from '../ui';

interface Linha { set_id: string; set_name: string; language: string; total: number; owned: number; missing_brl: number | null; missing_unpriced: number; variants_total: number; variants_owned: number }

export function Colecoes() {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  useEffect(() => { ler<Linha[]>(db.rpc('collection_progress')).then(l => setLinhas(l.sort((a, b) => b.owned / b.total - a.owned / a.total)), () => setLinhas([])); }, []);
  if (!linhas) return <Osso className="h-40" />;
  if (!linhas.length) return <Vazio titulo="Nenhuma coleção iniciada" texto="Ao adicionar cartas, o progresso de cada coleção aparece aqui." />;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">{linhas.map(l => (
      <li key={l.set_id} className="panel p-4">
        <div className="mb-2 flex items-baseline justify-between gap-3"><Link href={urlColecao(l.set_id)} className="min-w-0 truncate text-sm font-medium hover:underline">{l.set_name} <span className="font-normal text-ink-3">{IDIOMAS[l.language]}</span></Link><span className="shrink-0 text-sm">{num(l.owned)} de {num(l.total)}, {decimal((l.owned / l.total) * 100, 0)}%</span></div>
        <Barra tem={l.owned} total={l.total} rotulo={`Progresso em ${l.set_name}`} />
        <p className="fine mt-2">Completar custa {brl(l.missing_brl ?? 0)}{l.missing_unpriced > 0 && ` + ${num(l.missing_unpriced)} sem cotação`} · master set {num(l.variants_owned)}/{num(l.variants_total)}</p>
      </li>
    ))}</ul>
  );
}
