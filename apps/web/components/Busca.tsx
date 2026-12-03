'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Layers, PawPrint, ScanLine, Search } from 'lucide-react';
import Link from 'next/link';
import { IDIOMAS, acabamento, brl, numeroImpresso, urlCarta, urlColecao } from '../lib/formato';
import { db } from '../lib/supabase';
import type { CartaLista } from '../lib/tipos';
import { CartaImagem } from './CartaImagem';

interface Sugestao { href: string; titulo: string; detalhe: string; carta?: CartaLista; tipo: 'carta' | 'colecao' | 'especie' }

/** O PostgREST usa vírgula e parênteses como sintaxe do filtro: só letras, números e espaços passam. */
const limpar = (t: string) => t.replace(/[^\p{L}\p{N}\s.\-'é]/gu, ' ').trim();

export async function sugerir(texto: string, limite = 6): Promise<Sugestao[]> {
  const termo = limpar(texto);
  const [cartas, colecoes, especies] = await Promise.all([
    db.rpc('search_cards', { p_query: texto, p_limit: limite }),
    termo ? db.from('sets').select('id,name,language,series').or(`name.ilike.%${termo}%,name_en.ilike.%${termo}%`).order('release_date', { ascending: false, nullsFirst: false }).limit(2) : null,
    termo && !/\d/.test(termo) ? db.from('pokemon').select('dex,name').ilike('name', `${termo}%`).order('dex').limit(1) : null,
  ]);
  if (cartas.error) throw cartas.error;
  return [
    ...(especies?.data ?? []).map(e => ({ href: `/pokemon/${e.dex}`, titulo: e.name, detalhe: 'Todas as cartas do Pokémon', tipo: 'especie' as const })),
    ...(colecoes?.data ?? []).map(s => ({ href: urlColecao(s.id), titulo: s.name, detalhe: `Coleção · ${IDIOMAS[s.language]}`, tipo: 'colecao' as const })),
    ...((cartas.data ?? []) as CartaLista[]).map(c => ({
      href: urlCarta(c.id), titulo: c.name, detalhe: `${c.set_name} · ${numeroImpresso(c.number, c.official)} · ${IDIOMAS[c.language]}`, carta: c, tipo: 'carta' as const })),
  ];
}

export function Busca({ grande = false, aoEscolher, rotulo = 'Buscar cartas e coleções' }:
  { grande?: boolean; aoEscolher?: (carta: CartaLista) => void; rotulo?: string }) {
  const rota = useRouter();
  const id = useId();
  const caixa = useRef<HTMLFormElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const [texto, setTexto] = useState('');
  const [itens, setItens] = useState<Sugestao[]>([]);
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(-1);
  const [estado, setEstado] = useState<'parado' | 'buscando' | 'erro'>('parado');

  useEffect(() => {
    if (texto.trim().length < 2) { setItens([]); setEstado('parado'); return; }
    let vivo = true;
    setEstado('buscando');
    const t = setTimeout(() => sugerir(texto, aoEscolher ? 8 : 6).then(
      r => { if (vivo) { setItens(aoEscolher ? r.filter(i => i.carta) : r); setAtivo(-1); setEstado('parado'); } },
      () => { if (vivo) { setItens([]); setEstado('erro'); } }), 180);
    return () => { vivo = false; clearTimeout(t); };
  }, [texto, aoEscolher]);

  useEffect(() => {
    const fora = (e: PointerEvent) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false); };
    const atalho = (e: KeyboardEvent) => {
      if (!grande && !aoEscolher && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); campo.current?.focus(); }
    };
    document.addEventListener('pointerdown', fora);
    document.addEventListener('keydown', atalho);
    return () => { document.removeEventListener('pointerdown', fora); document.removeEventListener('keydown', atalho); };
  }, [grande, aoEscolher]);

  function escolher(i: Sugestao) {
    setAberto(false);
    setTexto('');
    if (aoEscolher && i.carta) aoEscolher(i.carta);
    else rota.push(i.href);
  }
  function teclas(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAberto(true); setAtivo(a => Math.min(a + 1, itens.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAtivo(a => Math.max(a - 1, -1)); }
    else if (e.key === 'Escape') setAberto(false);
    else if (e.key === 'Enter' && ativo >= 0 && itens[ativo]) { e.preventDefault(); escolher(itens[ativo]); }
  }
  const mostrar = aberto && texto.trim().length >= 2;

  return (
    <form ref={caixa} role="search" className="relative w-full" onSubmit={e => {
      e.preventDefault();
      if (aoEscolher) { if (itens[0]) escolher(itens[0]); return; }
      if (texto.trim()) { setAberto(false); rota.push(`/buscar?q=${encodeURIComponent(texto.trim())}`); }
    }}>
      <Search size={grande ? 20 : 17} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
      <input ref={campo} value={texto} onChange={e => { setTexto(e.target.value); setAberto(true); }} onFocus={() => setAberto(true)} onKeyDown={teclas}
        role="combobox" aria-expanded={mostrar} aria-controls={id} aria-autocomplete="list" aria-activedescendant={ativo >= 0 ? `${id}-${ativo}` : undefined}
        aria-label={rotulo} autoComplete="off" enterKeyHint="search" placeholder="Nome, número (199/165) ou coleção"
        className={`w-full rounded-xl border border-line-strong bg-surface pr-12 text-base ${grande ? 'h-13 pl-11' : 'h-11 pl-10 sm:text-sm'}`} />
      {!aoEscolher && <Link href="/scanner" aria-label="Escanear carta pela câmera" className="absolute right-1 top-1/2 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-ink-3 hover:bg-muted hover:text-ink"><ScanLine size={18} aria-hidden /></Link>}
      <div id={id} role="listbox" aria-label="Sugestões" hidden={!mostrar}
        className="absolute inset-x-0 top-full z-50 mt-1 max-h-[70dvh] overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-sm">
        {mostrar && itens.map((i, n) => (
          <div key={i.href} id={`${id}-${n}`} role="option" aria-selected={n === ativo} onMouseEnter={() => setAtivo(n)} onMouseDown={e => e.preventDefault()} onClick={() => escolher(i)}
            className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 ${n === ativo ? 'bg-muted' : ''}`}>
            {i.carta ? <CartaImagem base={i.carta.image} nome="" className="w-8 shrink-0" />
              : <span className="flex w-8 shrink-0 justify-center text-ink-3">{i.tipo === 'colecao' ? <Layers size={18} aria-hidden /> : <PawPrint size={18} aria-hidden />}</span>}
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{i.titulo}</span><span className="block truncate text-xs text-ink-3">{i.detalhe}{aoEscolher && i.carta?.finish ? ` · ${acabamento(i.carta.finish)}` : ''}</span></span>
            {i.carta && <span className="shrink-0 text-sm">{brl(i.carta.price_brl, '–')}</span>}
          </div>
        ))}
        {mostrar && !itens.length && <p className="px-3 py-4 text-sm text-ink-2">{estado === 'buscando' ? 'Buscando…' : estado === 'erro' ? 'A busca está indisponível agora. Tente de novo.' : 'Nenhuma carta encontrada. Confira o nome ou o número.'}</p>}
        {mostrar && itens.length > 0 && !aoEscolher && <button className="w-full rounded-lg px-3 py-2.5 text-left text-sm text-accent hover:bg-muted">Ver todos os resultados para “{texto.trim()}”</button>}
      </div>
    </form>
  );
}
