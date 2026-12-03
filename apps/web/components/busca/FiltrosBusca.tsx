'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { SlidersHorizontal, Sparkles } from 'lucide-react';
import { IDIOMAS, raridade } from '../../lib/formato';
import type { Faceta } from '../../lib/tipos';
import { Botao } from '../ui';

type Valores = Record<string, string | undefined>;
export function FiltrosBusca({ valores, facetas, colecoes, ia }: { valores: Valores; facetas: Faceta[]; colecoes: { id: string; name: string; language: string }[]; ia: boolean }) {
  const rota = useRouter();
  const [idioma, setIdioma] = useState(valores.idioma ?? '');
  const [frase, setFrase] = useState('');
  const [situacao, setSituacao] = useState('');
  const doIdioma = (f: { language: string }) => !idioma || f.language === idioma;
  const unicos = (tipo: string) => [...new Set(facetas.filter(f => f.kind === tipo && doIdioma(f)).map(f => f.value))];
  const ativos = ['idioma', 'colecao', 'raridade', 'tipo', 'min', 'max'].filter(k => valores[k]).length;

  function aplicar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const params = new URLSearchParams();
    for (const [k, v] of new FormData(e.currentTarget)) if (String(v).trim()) params.set(k, String(v).trim());
    if (params.get('ordem') === 'relevancia') params.delete('ordem');
    rota.push(`/buscar?${params}`);
  }
  async function interpretar(e: FormEvent) {
    e.preventDefault();
    setSituacao('Interpretando…');
    try {
      const r = await fetch('/api/interpretar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: frase }) });
      const j = await r.json() as { busca?: string; erro?: string };
      if (r.ok && j.busca !== undefined) rota.push(`/buscar?${j.busca}`);
      else setSituacao(j.erro ?? 'Não entendi o pedido.');
    } catch { setSituacao('Não foi possível interpretar agora.'); }
  }
  return (
    <div className="mb-6 grid gap-4">
      {ia && (
        <form onSubmit={interpretar} className="panel flex flex-col gap-2 p-4 sm:flex-row sm:items-end">
          <label className="label min-w-0 flex-1">Descreva o que procura<input className="field" value={frase} maxLength={200} onChange={e => setFrase(e.target.value)} placeholder="Pikachus abaixo de R$ 50 da 151" /></label>
          <Botao type="submit" tipo="secundario" disabled={frase.trim().length < 3}><Sparkles size={16} aria-hidden />Interpretar</Botao>
          <p role="status" className="fine sm:self-center">{situacao}</p>
        </form>
      )}
      <details className="panel p-4" open={ativos > 0 || !valores.q}>
        <summary className="inline-flex items-center gap-2 text-sm font-medium"><SlidersHorizontal size={16} aria-hidden />Filtros{ativos > 0 && ` (${ativos})`}</summary>
        <form onSubmit={aplicar} className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <label className="label col-span-2">Texto<input name="q" className="field" defaultValue={valores.q} placeholder="Nome, número (199/165) ou coleção" /></label>
          <label className="label">Idioma<select name="idioma" className="field" value={idioma} onChange={e => setIdioma(e.target.value)}><option value="">Todos</option><option value="pt">PT-BR</option><option value="ja">JP</option></select></label>
          <label className="label">Ordenar por<select name="ordem" className="field" defaultValue={valores.ordem ?? 'relevancia'}><option value="relevancia">Relevância</option><option value="preco_desc">Maior preço</option><option value="preco_asc">Menor preço</option><option value="data">Mais novas</option></select></label>
          <label className="label">Coleção<select name="colecao" className="field" defaultValue={valores.colecao}><option value="">Todas</option>{colecoes.filter(doIdioma).map(c => <option key={c.id} value={c.id}>{c.name} ({IDIOMAS[c.language]})</option>)}</select></label>
          <label className="label">Raridade<select name="raridade" className="field" defaultValue={valores.raridade}><option value="">Todas</option>{unicos('raridade').map(r => <option key={r} value={r}>{raridade(r)}</option>)}</select></label>
          <label className="label">Tipo<select name="tipo" className="field" defaultValue={valores.tipo}><option value="">Todos</option>{unicos('tipo').map(t => <option key={t}>{t}</option>)}</select></label>
          <div className="grid grid-cols-2 gap-2"><label className="label">De R$<input name="min" inputMode="decimal" className="field" defaultValue={valores.min} /></label><label className="label">Até R$<input name="max" inputMode="decimal" className="field" defaultValue={valores.max} /></label></div>
          <div className="col-span-2 flex gap-2 md:col-span-4"><Botao type="submit">Aplicar</Botao><Botao tipo="discreto" onClick={() => rota.push('/buscar')}>Limpar</Botao></div>
        </form>
      </details>
    </div>
  );
}
