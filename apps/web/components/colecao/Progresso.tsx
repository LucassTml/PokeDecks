'use client';
import { useCallback, useEffect, useState } from 'react';
import { Target, X } from 'lucide-react';
import { exigir } from '../../lib/carteiraApi';
import { carregarProgresso, type ProgressoColecao } from '../../lib/progresso';
import { brl, decimal, num, raridade } from '../../lib/formato';
import { db } from '../../lib/supabase';
import { Ajuda } from '../Ajuda';
import { useSessao } from '../Sessao';

export function Barra({ tem, total, rotulo }: { tem: number; total: number; rotulo: string }) {
  const parte = total ? tem / total : 0;
  return <div role="progressbar" aria-label={rotulo} aria-valuemin={0} aria-valuemax={total} aria-valuenow={tem} className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-accent" style={{ width: `${parte * 100}%` }} /></div>;
}
const pctInteiro = (a: number, b: number) => (b ? `${decimal((a / b) * 100, 0)}%` : '0%');

/** Progresso do usuário na coleção, com o custo de completar e metas. Só aparece para quem está conectado. */
export function Progresso({ colecao, nome, raridades }: { colecao: string; nome: string; raridades: string[] }) {
  const { usuario } = useSessao();
  const [p, setP] = useState<ProgressoColecao | null>(null);
  const [erro, setErro] = useState('');
  const atualizar = useCallback(() => { if (usuario) carregarProgresso(colecao).then(setP, () => setErro('Não foi possível ler seu progresso.')); }, [usuario, colecao]);
  useEffect(atualizar, [atualizar]);
  if (!usuario || (!p && !erro)) return null;

  async function meta(kind: 'all' | 'master' | 'rarity', rarity = '', remover = false) {
    try {
      if (remover) await exigir(db.from('collection_goals').delete().match({ set_id: colecao, kind, rarity }));
      else await exigir(db.from('collection_goals').upsert({ user_id: usuario!.id, set_id: colecao, kind, rarity }));
      atualizar();
    } catch { setErro('Não foi possível salvar a meta.'); }
  }
  const metas = p?.metas ?? [];
  return (
    <section aria-label={`Seu progresso em ${nome}`} className="panel mt-4 p-4 sm:p-5">
      {p && (
        <>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2"><p className="text-sm"><span className="font-semibold">{num(p.tem)} de {num(p.total)}</span> cartas, {pctInteiro(p.tem, p.total)}</p>
            <p className="inline-flex items-center gap-1 text-sm text-ink-2">Completar custa <span className="font-semibold text-ink">{brl(p.custo)}</span>{p.semPreco > 0 && ` + ${num(p.semPreco)} sem cotação`}<Ajuda texto="Soma do preço atual de uma unidade de cada carta que falta, na variante principal." /></p></div>
          <Barra tem={p.tem} total={p.total} rotulo="Cartas da coleção" />
          <ul className="mt-4 grid gap-3">{metas.map(m => (
            <li key={m.kind + m.rarity}>
              <div className="mb-1 flex items-center justify-between gap-2 text-sm"><span className="inline-flex min-w-0 items-center gap-1.5"><Target size={14} aria-hidden className="shrink-0 text-ink-3" /><span className="truncate">{m.kind === 'all' ? 'Set completo' : m.kind === 'master' ? 'Master set (todas as variantes)' : raridade(m.rarity)}</span></span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-ink-2">{num(m.tem)}/{num(m.total)} · faltam {brl(m.custo)}<button type="button" aria-label="Remover meta" className="inline-flex size-8 items-center justify-center rounded-md hover:bg-muted" onClick={() => meta(m.kind, m.rarity, true)}><X size={14} aria-hidden /></button></span></div>
              <Barra tem={m.tem} total={m.total} rotulo={`Meta ${m.kind}`} />
            </li>
          ))}</ul>
          <label className="mt-4 flex flex-wrap items-center gap-2 text-sm">Nova meta
            <select className="field !w-auto" value="" onChange={e => { const [k, r = ''] = e.target.value.split('|'); if (k) void meta(k as 'all', r); }}>
              <option value="">Escolher…</option>
              {!metas.some(m => m.kind === 'all') && <option value="all">Set completo</option>}
              {!metas.some(m => m.kind === 'master') && <option value="master">Master set</option>}
              {raridades.filter(r => !metas.some(m => m.rarity === r)).map(r => <option key={r} value={`rarity|${r}`}>{raridade(r)}</option>)}
            </select></label>
        </>
      )}
      {erro && <p role="alert" className="mt-2 text-sm text-bad">{erro}</p>}
    </section>
  );
}
