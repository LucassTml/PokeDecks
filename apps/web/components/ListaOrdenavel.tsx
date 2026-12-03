'use client';
import { useMemo, useState } from 'react';
import { num } from '../lib/formato';
import type { CartaLista } from '../lib/tipos';
import { GradeCartas } from './Cartas';

/** Grade com filtro de idioma e ordenação por preço ou data (páginas de Pokémon e de ilustrador). */
export function ListaOrdenavel({ cartas }: { cartas: CartaLista[] }) {
  const [idioma, setIdioma] = useState('');
  const [ordem, setOrdem] = useState('preco');
  const [limite, setLimite] = useState(60);
  const lista = useMemo(() => cartas.filter(c => !idioma || c.language === idioma).sort((a, b) =>
    ordem === 'preco' ? (b.price_brl ?? -1) - (a.price_brl ?? -1) : ordem === 'menor' ? (a.price_brl ?? Infinity) - (b.price_brl ?? Infinity) : (b.release_date ?? '').localeCompare(a.release_date ?? '')), [cartas, idioma, ordem]);
  return (
    <>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div role="group" aria-label="Idioma" className="flex gap-2">{([['', 'Todas'], ['pt', 'PT-BR'], ['ja', 'JP']] as const).map(([v, n]) => <button key={v} type="button" className="chip" aria-pressed={idioma === v} onClick={() => setIdioma(v)}>{n}</button>)}</div>
        <label className="label ml-auto">Ordenar por<select className="field" value={ordem} onChange={e => setOrdem(e.target.value)}><option value="preco">Maior preço</option><option value="menor">Menor preço</option><option value="data">Mais novas</option></select></label>
      </div>
      <p className="fine mb-4" role="status">{num(lista.length)} cartas</p>
      <GradeCartas cartas={lista.slice(0, limite)} mostrarColecao />
      {lista.length > limite && <div className="mt-8 text-center"><button type="button" className="chip min-h-11 px-5" onClick={() => setLimite(limite + 60)}>Mostrar mais</button></div>}
    </>
  );
}
