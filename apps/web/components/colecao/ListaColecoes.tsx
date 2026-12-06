'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { brl, data, IDIOMAS, num, semAcento, urlColecao } from '../../lib/formato';
import type { Colecao } from '../../lib/tipos';
import { Vazio } from '../ui';

export function Logo({ c }: { c: Pick<Colecao, 'logo' | 'name'> }) {
  const [falhou, setFalhou] = useState(false);
  // eslint-disable-next-line @next/next/no-img-element
  // O banco guarda o endereço completo do logo (TCGdex com .webp, ou o da coleção em inglês no pokemontcg.io).
  if (c.logo && !falhou) return <img src={c.logo} alt="" loading="lazy" onError={() => setFalhou(true)} className="max-h-14 max-w-full object-contain" />;
  return <span className="text-center text-sm font-medium text-ink-2">{c.name}</span>;
}

export function ListaColecoes({ colecoes }: { colecoes: Colecao[] }) {
  // Abre nas coleções em português (as mesmas das americanas, com o nome em inglês embaixo); as japonesas ficam a um clique.
  const [idioma, setIdioma] = useState<'' | 'pt' | 'ja'>('pt');
  const [era, setEra] = useState('');
  const [texto, setTexto] = useState('');
  const [ordem, setOrdem] = useState('data');
  const eras = useMemo(() => [...new Set(colecoes.filter(c => !idioma || c.language === idioma).map(c => c.series).filter((s): s is string => Boolean(s)))], [colecoes, idioma]);
  const lista = useMemo(() => {
    const alvo = semAcento(texto);
    const filtradas = colecoes.filter(c => (!idioma || c.language === idioma) && (!era || c.series === era) && (!alvo || semAcento(`${c.name} ${c.name_en ?? ''} ${c.tcg_id}`).includes(alvo)));
    if (ordem === 'valor') filtradas.sort((a, b) => (b.value_brl ?? -1) - (a.value_brl ?? -1));
    if (ordem === 'nome') filtradas.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    return filtradas;
  }, [colecoes, idioma, era, texto, ordem]);
  return (
    <>
      <div className="mb-6 grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] sm:items-end">
        <div role="group" aria-label="Idioma" className="flex gap-2">{([['pt', 'Brasil e EUA'], ['ja', 'Japão'], ['', 'Todas']] as const).map(([v, n]) => <button key={v} type="button" className="chip min-h-11" aria-pressed={idioma === v} onClick={() => { setIdioma(v); setEra(''); }}>{n}</button>)}</div>
        <label className="label">Era<select className="field" value={era} onChange={e => setEra(e.target.value)}><option value="">Todas</option>{eras.map(e => <option key={e}>{e}</option>)}</select></label>
        <label className="label">Ordenar por<select className="field" value={ordem} onChange={e => setOrdem(e.target.value)}><option value="data">Lançamento</option><option value="valor">Valor total</option><option value="nome">Nome</option></select></label>
        <label className="label">Filtrar por nome<input className="field" value={texto} onChange={e => setTexto(e.target.value)} placeholder="151, Evoluções Prismáticas…" /></label>
      </div>
      <p className="fine mb-3" role="status">{num(lista.length)} coleções</p>
      {lista.length === 0 && <Vazio titulo="Nenhuma coleção com esses filtros" texto="Limpe os filtros para ver todas." />}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {lista.map(c => (
          <li key={c.id} className="[content-visibility:auto] [contain-intrinsic-size:auto_150px]">
            <Link href={urlColecao(c.id)} prefetch={false} className="panel flex h-full gap-4 p-4 hover:border-line-strong">
              <span className="flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden"><Logo c={c} /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{c.name}</span>
                {c.language === 'pt' && c.name_en && c.name_en !== c.name && <span className="block truncate text-xs text-ink-2">{c.name_en}</span>}
                <span className="block truncate text-xs text-ink-3">{[c.series, IDIOMAS[c.language]].filter(Boolean).join(' · ')}</span>
                <span className="block text-xs text-ink-3">{c.release_date ? data(c.release_date) : 'Data não informada'} · {num(c.cards)} cartas</span>
                <span className="mt-1 block text-sm font-semibold">{c.value_brl == null ? <span className="font-normal text-ink-3">Sem cotação</span> : brl(c.value_brl)}</span>
                {c.value_brl != null && c.priced < c.cards && <span className="block text-xs text-ink-3">{num(c.priced)} de {num(c.cards)} cotadas</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
