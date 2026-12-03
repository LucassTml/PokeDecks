'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { data, IDIOMAS, num, urlColecao } from '../lib/formato';
import type { Lancamento } from '../lib/tipos';
import { Titulo } from './ui';

const MES = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export function Calendario({ itens, hoje }: { itens: Lancamento[]; hoje: string }) {
  const [idioma, setIdioma] = useState('');
  const lista = itens.filter(i => !idioma || i.language === idioma);
  const futuros = lista.filter(i => i.release_date >= hoje).reverse();
  const passados = lista.filter(i => i.release_date < hoje);
  const meses = [...new Set(passados.map(i => i.release_date.slice(0, 7)))];
  const linha = (i: Lancamento) => (
    <li key={i.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
      <span className="w-24 text-ink-2">{data(i.release_date)}</span>
      <span className="min-w-40 flex-1 font-medium">{i.set_id ? <Link className="hover:underline" href={urlColecao(i.set_id)}>{i.name}</Link> : i.name}<span className="fine ml-2 font-normal">{IDIOMAS[i.language]}{i.total ? ` · ${num(i.total)} cartas` : ''}</span></span>
      <a className="fine inline-flex items-center gap-1 hover:text-ink" href={i.source_url} target="_blank" rel="noopener noreferrer">Fonte: {i.notes ?? i.origin}<ExternalLink size={12} aria-hidden /></a>
    </li>
  );
  return (
    <div className="flex flex-col gap-8">
      <div role="group" aria-label="Idioma" className="flex gap-2">{([['', 'Todos'], ['pt', 'Brasil'], ['ja', 'Japão']] as const).map(([v, n]) => <button key={v} type="button" className="chip" aria-pressed={idioma === v} onClick={() => setIdioma(v)}>{n}</button>)}</div>
      <section aria-labelledby="t-futuros"><Titulo id="t-futuros">Próximos</Titulo>{futuros.length ? <ul className="panel divide-y divide-line">{futuros.map(linha)}</ul> : <p className="sub panel p-4">Nenhum lançamento futuro publicado pelas fontes.</p>}</section>
      {meses.map(m => <section key={m} aria-label={m}><h2 className="mb-2 text-sm font-medium capitalize text-ink-2">{MES.format(new Date(`${m}-15T00:00:00Z`))}</h2><ul className="panel divide-y divide-line">{passados.filter(i => i.release_date.startsWith(m)).map(linha)}</ul></section>)}
    </div>
  );
}
