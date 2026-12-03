'use client';
import { useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { exigir } from '../../lib/carteiraApi';
import { data, decimal, IDIOMAS, raridade } from '../../lib/formato';
import { db, ler } from '../../lib/supabase';
import { Botao, Osso, Titulo, Vazio } from '../ui';
import { Falha, useConsulta } from './uso';

interface Chance { set_id: string; rarity: string; chance: number; source_url: string; source_note: string }
interface Lanc { id: string; language: string; name: string; release_date: string; source_url: string; notes: string | null }
interface Peso { rarity: string; era: string; weight: number }
const texto = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const numero = (v: string) => Number(v.replace(',', '.'));

export function Referencias() {
  const [falha, setFalha] = useState('');
  const [aviso, setAviso] = useState('');
  const { dados, erro, recarregar } = useConsulta(async () => {
    const [chances, lancamentos, pesos] = await Promise.all([
      ler<Chance[]>(db.from('pull_rates').select('set_id,rarity,chance,source_url,source_note').order('set_id').order('chance', { ascending: false })),
      ler<Lanc[]>(db.from('releases').select('id,language,name,release_date,source_url,notes').order('release_date', { ascending: false }).limit(100)),
      ler<Peso[]>(db.from('rarity_ranks').select('rarity,era,weight').order('weight', { ascending: false }).limit(300)),
    ]);
    return { chances, lancamentos, pesos };
  });
  async function tentar(p: PromiseLike<{ data: unknown; error: { message: string } | null }>, ok: string, formulario?: HTMLFormElement) {
    setFalha(''); setAviso('');
    try { await exigir(p); formulario?.reset(); setAviso(ok); recarregar(); } catch (e) { const m = e instanceof Error ? e.message : ''; setFalha(/foreign key/.test(m) ? 'A coleção informada não existe.' : m || 'Falha ao salvar.'); }
  }
  function chance(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formulario = e.currentTarget, f = new FormData(formulario), um = numero(texto(f, 'um_em'));
    if (!(um >= 0.1)) { setFalha('Informe quantos boosters para sair uma carta, por exemplo 45.'); return; }
    void tentar(db.from('pull_rates').upsert({ set_id: texto(f, 'colecao'), rarity: texto(f, 'raridade'), chance: Math.round((1 / um) * 1e6) / 1e6, source_url: texto(f, 'fonte'), source_note: texto(f, 'nota'), updated_at: new Date().toISOString() }), 'Chance salva.', formulario);
  }
  function lancamento(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formulario = e.currentTarget, f = new FormData(formulario);
    void tentar(db.from('releases').insert({ language: texto(f, 'idioma'), name: texto(f, 'nome'), release_date: texto(f, 'dia'), source_url: texto(f, 'fonte'), notes: texto(f, 'nota') || null }), 'Lançamento salvo.', formulario);
  }
  if (!dados) return erro ? <Falha texto={erro} /> : <Osso className="h-72" />;
  return (
    <div className="flex flex-col gap-8">
      <Falha texto={falha} /><p role="status" className="sub empty:hidden">{aviso}</p>
      <section aria-labelledby="t-ch"><Titulo id="t-ch" ajuda="Sem fonte citada, o valor esperado do booster não é calculado. Nunca preencha uma chance estimada por conta própria.">Chances por booster</Titulo>
        <form onSubmit={chance} className="panel grid gap-4 p-4 sm:grid-cols-3">
          <label className="label">Coleção (idioma:código)<input name="colecao" required pattern="(pt|ja):.+" placeholder="pt:sv03.5" className="field" /></label>
          <label className="label">Raridade, como no catálogo<input name="raridade" required maxLength={60} placeholder="Ilustração Rara Especial" className="field" /></label>
          <label className="label">Uma a cada quantos boosters<input name="um_em" required inputMode="decimal" placeholder="45" className="field" /></label>
          <label className="label sm:col-span-2">Link da fonte<input name="fonte" type="url" required pattern="https://.+" className="field" /></label>
          <label className="label">Como foi medido<input name="nota" required maxLength={300} placeholder="Amostra de 8.000 boosters" className="field" /></label>
          <div><Botao type="submit">Salvar chance</Botao></div>
        </form>
        {dados.chances.length ? <ul className="panel mt-3 divide-y divide-line text-sm">{dados.chances.map(c => <li key={c.set_id + c.rarity} className="flex items-center justify-between gap-3 p-3"><span>{c.set_id} · {raridade(c.rarity)} · 1 a cada {decimal(1 / c.chance, 1)} · <a className="link" href={c.source_url} target="_blank" rel="noopener noreferrer">{c.source_note}</a></span><button type="button" aria-label={`Remover chance de ${c.rarity} em ${c.set_id}`} className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted hover:text-bad" onClick={() => void tentar(db.from('pull_rates').delete().match({ set_id: c.set_id, rarity: c.rarity }), 'Removida.')}><Trash2 size={16} aria-hidden /></button></li>)}</ul> : <p className="sub mt-3">Nenhuma chance cadastrada: o valor esperado do booster aparece como “sem dados”.</p>}
      </section>
      <section aria-labelledby="t-la"><Titulo id="t-la">Lançamentos anunciados</Titulo>
        <form onSubmit={lancamento} className="panel grid gap-4 p-4 sm:grid-cols-3">
          <label className="label">Idioma<select name="idioma" className="field"><option value="pt">Português</option><option value="ja">Japonês</option></select></label>
          <label className="label">Nome<input name="nome" required maxLength={120} className="field" /></label>
          <label className="label">Data<input name="dia" type="date" required className="field" /></label>
          <label className="label sm:col-span-2">Link da fonte<input name="fonte" type="url" required pattern="https://.+" className="field" /></label>
          <label className="label">Notas<input name="nota" maxLength={300} className="field" /></label>
          <div><Botao type="submit">Salvar lançamento</Botao></div>
        </form>
        {dados.lancamentos.length ? <ul className="panel mt-3 divide-y divide-line text-sm">{dados.lancamentos.map(l => <li key={l.id} className="flex items-center justify-between gap-3 p-3"><span>{data(l.release_date)} · {l.name} · {IDIOMAS[l.language]} · <a className="link" href={l.source_url} target="_blank" rel="noopener noreferrer">fonte</a>{l.notes && ` · ${l.notes}`}</span><button type="button" aria-label={`Remover ${l.name}`} className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted hover:text-bad" onClick={() => void tentar(db.from('releases').delete().eq('id', l.id), 'Removido.')}><Trash2 size={16} aria-hidden /></button></li>)}</ul> : <Vazio titulo="Nenhum lançamento anunciado" />}
      </section>
      <section aria-labelledby="t-pe"><Titulo id="t-pe" ajuda="Define a ordem de raridade na coleção e na busca. Maior peso aparece primeiro.">Peso das raridades</Titulo>
        <div className="panel max-h-96 overflow-auto" tabIndex={0} role="region" aria-label="Peso das raridades"><table className="tabela"><thead><tr><th>Raridade</th><th>Era</th><th>Peso</th></tr></thead><tbody>{dados.pesos.map(p => (
          <tr key={p.rarity + p.era}><td>{raridade(p.rarity)}{raridade(p.rarity) !== p.rarity && <span className="block text-xs text-ink-3">{p.rarity}</span>}</td><td>{p.era}</td><td><form className="flex gap-1" onSubmit={e => { e.preventDefault(); void tentar(db.from('rarity_ranks').update({ weight: Number(new FormData(e.currentTarget).get('peso')) }).match({ rarity: p.rarity, era: p.era }), 'Peso salvo. A ordem muda na próxima leitura do catálogo.'); }}><input name="peso" type="number" min={0} max={1000} defaultValue={p.weight} aria-label={`Peso de ${p.rarity}`} className="field !h-9 !w-20 !text-sm" /><Botao tipo="discreto" type="submit" className="!min-h-9 !px-2">Salvar</Botao></form></td></tr>
        ))}</tbody></table></div></section>
    </div>
  );
}
