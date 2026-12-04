'use client';
import { useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { CheckSquare } from 'lucide-react';
import type { RaridadeColecao } from '../../lib/analise';
import { registrar } from '../../lib/carteiraApi';
import { brl, CONDICOES, hoje, NOME_CONDICAO, num, raridade } from '../../lib/formato';
import type { CartaLista } from '../../lib/tipos';
import { GradeCartas } from '../Cartas';
import { Dialogo } from '../Dialogo';
import { useSessao } from '../Sessao';
import { Botao, Titulo, Vazio } from '../ui';
import { novoId } from '../../lib/id';

export function GradeColecao({ cartas, raridades }: { cartas: CartaLista[]; raridades: RaridadeColecao[] }) {
  const { usuario } = useSessao();
  const rota = useRouter();
  const caminho = usePathname();
  const [ordem, setOrdem] = useState('numero');
  const [filtro, setFiltro] = useState({ raridade: '', tipo: '', min: '', max: '' });
  const [lote, setLote] = useState(false);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [dialogo, setDialogo] = useState(false);
  const [aviso, setAviso] = useState('');
  const tipos = useMemo(() => [...new Set(cartas.flatMap(c => c.types))].sort(), [cartas]);
  const lista = useMemo(() => {
    const min = parseFloat(filtro.min.replace(',', '.')), max = parseFloat(filtro.max.replace(',', '.'));
    const r = cartas.filter(c => (!filtro.raridade || c.rarity === filtro.raridade) && (!filtro.tipo || c.types.includes(filtro.tipo))
      && (Number.isNaN(min) || (c.price_brl ?? -1) >= min) && (Number.isNaN(max) || (c.price_brl != null && c.price_brl <= max)));
    if (ordem === 'raridade') r.sort((a, b) => b.rarity_rank - a.rarity_rank || a.number_sort - b.number_sort);
    if (ordem === 'valor') r.sort((a, b) => (b.price_brl ?? -1) - (a.price_brl ?? -1));
    return r;
  }, [cartas, filtro, ordem]);
  const mudar = (k: keyof typeof filtro, v: string) => setFiltro(f => ({ ...f, [k]: v }));
  const marcar = (id: string) => setMarcadas(m => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const escolhidas = cartas.filter(c => c.variant_id && marcadas.has(c.variant_id));

  return (
    <section aria-labelledby="t-cartas" className="mt-8">
      <Titulo id="t-cartas" acao={<Botao tipo="secundario" aria-pressed={lote} onClick={() => { if (!usuario) return rota.push(`/conta?voltar=${encodeURIComponent(caminho)}`); setLote(!lote); setMarcadas(new Set()); }}><CheckSquare size={16} aria-hidden />{lote ? 'Cancelar seleção' : 'Adicionar várias'}</Botao>}>Cartas</Titulo>
      {raridades.length > 0 && (
        <div role="group" aria-label="Raridade" className="mb-4 flex flex-wrap gap-2">
          <button type="button" className="chip !text-xs" aria-pressed={!filtro.raridade} onClick={() => mudar('raridade', '')}>Todas · {num(cartas.length)}</button>
          {raridades.map(r => <button key={r.rarity} type="button" className="chip !text-xs" aria-pressed={filtro.raridade === r.rarity} onClick={() => mudar('raridade', filtro.raridade === r.rarity ? '' : r.rarity)}>{raridade(r.rarity)} · {num(r.cards)}</button>)}
        </div>
      )}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="label">Ordenar por<select className="field" value={ordem} onChange={e => setOrdem(e.target.value)}><option value="numero">Número</option><option value="raridade">Raridade</option><option value="valor">Valor</option></select></label>
        <label className="label">Tipo<select className="field" value={filtro.tipo} onChange={e => mudar('tipo', e.target.value)}><option value="">Todos</option>{tipos.map(t => <option key={t}>{t}</option>)}</select></label>
        <label className="label">De R$<input className="field" inputMode="decimal" value={filtro.min} onChange={e => mudar('min', e.target.value)} placeholder="0" /></label>
        <label className="label">Até R$<input className="field" inputMode="decimal" value={filtro.max} onChange={e => mudar('max', e.target.value)} placeholder="Sem limite" /></label>
      </div>
      <p className="fine mb-4" role="status">{aviso || `${num(lista.length)} cartas`}</p>
      {lista.length === 0 ? <Vazio titulo="Nenhuma carta com esses filtros"><Botao tipo="secundario" onClick={() => setFiltro({ raridade: '', tipo: '', min: '', max: '' })}>Limpar filtros</Botao></Vazio>
        : <GradeCartas cartas={lista} acao={lote ? c => c.variant_id && (
          <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line-strong px-3 text-sm"><input type="checkbox" className="size-4 accent-[var(--accent)]" checked={marcadas.has(c.variant_id)} onChange={() => marcar(c.variant_id!)} />Selecionar</label>
        ) : undefined} />}
      {lote && escolhidas.length > 0 && (
        <div className="sticky bottom-20 z-20 mt-4 flex items-center justify-between gap-3 rounded-xl border border-line-strong bg-surface p-3 shadow-sm lg:bottom-4">
          <span className="text-sm">{num(escolhidas.length)} {escolhidas.length === 1 ? 'carta' : 'cartas'}</span><Botao onClick={() => setDialogo(true)}>Adicionar à carteira</Botao>
        </div>
      )}
      {dialogo && <DialogoLote cartas={escolhidas} fechar={() => setDialogo(false)} aoSalvar={n => { setAviso(`${num(n)} cartas adicionadas à carteira.`); setLote(false); setMarcadas(new Set()); }} />}
    </section>
  );
}

function DialogoLote({ cartas, fechar, aoSalvar }: { cartas: CartaLista[]; fechar: () => void; aoSalvar: (n: number) => void }) {
  const [itens, setItens] = useState(() => cartas.map(c => ({ id: novoId(), carta: c, quantidade: '1', preco: '' })));
  const [comum, setComum] = useState({ condicao: 'NM', data: hoje(), loja: '' });
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const mudar = (i: number, k: 'quantidade' | 'preco', v: string) => setItens(l => l.map((x, n) => (n === i ? { ...x, [k]: v } : x)));
  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    const prontos = itens.map(i => ({ ...i, n: Number(i.quantidade), p: Number(i.preco.replace(/\./g, '').replace(',', '.')) }));
    if (prontos.some(i => !i.preco.trim() || !(i.p >= 0) || !Number.isInteger(i.n) || i.n < 1)) { setErro('Preencha o preço e a quantidade de todas as cartas.'); return; }
    setSalvando(true);
    try {
      aoSalvar(await registrar(prontos.map(i => ({ id: i.id, variant_id: i.carta.variant_id!, kind: 'buy' as const, quantity: i.n, unit_brl: Math.round(i.p * 100) / 100, day: comum.data, condition: comum.condicao, grader: '', grade: '', store: comum.loja.trim(), notes: '' }))));
      fechar();
    } catch (f) { setErro(f instanceof Error ? f.message : 'Não foi possível salvar.'); setSalvando(false); }
  }
  return (
    <Dialogo titulo="Adicionar várias cartas" fechar={fechar} largo>
      <form onSubmit={salvar} className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="label">Condição<select className="field" value={comum.condicao} onChange={e => setComum({ ...comum, condicao: e.target.value })}>{CONDICOES.map(c => <option key={c} value={c}>{c} · {NOME_CONDICAO[c]}</option>)}</select></label>
          <label className="label">Data<input type="date" required max={hoje()} className="field" value={comum.data} onChange={e => setComum({ ...comum, data: e.target.value })} /></label>
          <label className="label">Onde comprou<input maxLength={120} className="field" value={comum.loja} onChange={e => setComum({ ...comum, loja: e.target.value })} /></label>
        </div>
        <ul className="divide-y divide-line">{itens.map((i, n) => (
          <li key={i.id} className="grid grid-cols-[minmax(0,1fr)_4.5rem_7rem] items-center gap-2 py-2">
            <span className="min-w-0"><span className="block truncate text-sm font-medium">{i.carta.name}</span><span className="fine">{i.carta.number} · {brl(i.carta.price_brl)}</span></span>
            <input aria-label={`Quantidade de ${i.carta.name}`} className="field" type="number" min={1} value={i.quantidade} onChange={e => mudar(n, 'quantidade', e.target.value)} />
            <input aria-label={`Preço pago por ${i.carta.name}`} className="field" inputMode="decimal" placeholder="R$ pago" value={i.preco} onChange={e => mudar(n, 'preco', e.target.value)} />
          </li>
        ))}</ul>
        {erro && <p role="alert" className="text-sm text-bad">{erro}</p>}
        <div className="flex justify-end gap-2"><Botao tipo="discreto" onClick={fechar}>Cancelar</Botao><Botao type="submit" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</Botao></div>
      </form>
    </Dialogo>
  );
}
