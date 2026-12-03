'use client';
import { useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { exigir } from '../../lib/carteiraApi';
import { acabamento, data, IDIOMAS } from '../../lib/formato';
import { db, ler } from '../../lib/supabase';
import { Botao, Titulo, Vazio } from '../ui';
import { Falha, useConsulta } from './uso';

const ACABAMENTOS = ['normal', 'holo', 'reverse'];
const texto = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const numero = (v: string) => (/^\d+$/.test(v) ? Number(v) : null);

/** Para o que o TCGdex não tem. A importação do catálogo não altera o que foi criado aqui. */
export function Cadastro() {
  const [falha, setFalha] = useState('');
  const [aviso, setAviso] = useState('');
  const { dados, erro, recarregar } = useConsulta(async () => {
    const [colecoes, cartas] = await Promise.all([
      ler<{ id: string; name: string; language: string; release_date: string | null }[]>(db.from('sets').select('id,name,language,release_date').eq('origin', 'manual').order('name')),
      ler<{ id: string; name: string; number: string; set_id: string; language: string }[]>(db.from('cards').select('id,name,number,set_id,language').eq('origin', 'manual').order('updated_at', { ascending: false }).limit(200)),
    ]);
    return { colecoes, cartas };
  });
  async function tentar(passos: () => Promise<void>, ok: string, formulario?: HTMLFormElement) {
    setFalha(''); setAviso('');
    try { await passos(); formulario?.reset(); setAviso(ok); recarregar(); }
    catch (e) { const m = e instanceof Error ? e.message : ''; setFalha(/duplicate key/.test(m) ? 'Já existe um cadastro com esse código.' : /foreign key/.test(m) ? 'Há registros ligados a este item, ou a coleção não existe.' : m || 'Falha ao salvar.'); }
  }
  function colecao(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formulario = e.currentTarget, f = new FormData(formulario), idioma = texto(f, 'idioma'), codigo = texto(f, 'codigo');
    void tentar(async () => { await exigir(db.from('sets').insert({ id: `${idioma}:${codigo}`, tcg_id: codigo, language: idioma, name: texto(f, 'nome'), name_en: texto(f, 'nome_en') || null, release_date: texto(f, 'lancamento') || null, official: numero(texto(f, 'oficial')), total: numero(texto(f, 'oficial')), origin: 'manual' })); }, 'Coleção criada.', formulario);
  }
  function carta(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formulario = e.currentTarget, f = new FormData(formulario), set = texto(f, 'colecao'), n = texto(f, 'numero'), acabamentos = f.getAll('acabamento').map(String);
    const [idioma] = set.split(':');
    if (!acabamentos.length) { setFalha('Marque ao menos um acabamento.'); return; }
    const codigo = `${set.slice(idioma.length + 1)}-${n}`, id = `${idioma}:${codigo}`;
    void tentar(async () => {
      await exigir(db.from('cards').insert({ id, tcg_id: codigo, set_id: set, language: idioma, name: texto(f, 'nome'), name_en: texto(f, 'nome_en') || null, number: n, number_sort: numero(n.replace(/\D/g, '')) ?? 0, rarity: texto(f, 'raridade') || null, illustrator: texto(f, 'ilustrador') || null, category: texto(f, 'categoria'), origin: 'manual', detailed_at: new Date().toISOString() }));
      try { await exigir(db.from('card_variants').insert(acabamentos.map((a, i) => ({ id: `${id}|${a}`, card_id: id, finish: a, is_primary: i === 0 })))); }
      catch (x) { await db.from('cards').delete().eq('id', id); throw x; }
    }, 'Carta criada.', formulario);
  }
  const remover = (tabela: 'sets' | 'cards', id: string) => void tentar(async () => {
    if (tabela === 'cards') await exigir(db.from('card_variants').delete().eq('card_id', id));
    await exigir(db.from(tabela).delete().eq('id', id).eq('origin', 'manual'));
  }, 'Removido.');
  return (
    <div className="flex flex-col gap-8">
      <Falha texto={erro || falha} /><p role="status" className="sub empty:hidden">{aviso}</p>
      <section aria-labelledby="t-cs"><Titulo id="t-cs">Nova coleção</Titulo>
        <form onSubmit={colecao} className="panel grid gap-4 p-4 sm:grid-cols-3">
          <label className="label">Idioma<select name="idioma" className="field"><option value="pt">Português</option><option value="ja">Japonês</option></select></label>
          <label className="label">Código<input name="codigo" required pattern="[A-Za-z0-9.\-]{1,20}" title="Letras, números, ponto ou hífen" className="field" /></label>
          <label className="label">Nome<input name="nome" required maxLength={120} className="field" /></label>
          <label className="label">Nome em inglês<input name="nome_en" maxLength={120} className="field" /></label>
          <label className="label">Lançamento<input name="lancamento" type="date" className="field" /></label>
          <label className="label">Total impresso<input name="oficial" inputMode="numeric" pattern="\d{1,4}" className="field" /></label>
          <div className="sm:col-span-3"><Botao type="submit">Criar coleção</Botao></div>
        </form></section>
      <section aria-labelledby="t-cc"><Titulo id="t-cc">Nova carta</Titulo>
        <form onSubmit={carta} className="panel grid gap-4 p-4 sm:grid-cols-3">
          <label className="label">Coleção (idioma:código)<input name="colecao" required pattern="(pt|ja):[A-Za-z0-9.\-]{1,20}" title="Exemplo: pt:sv03.5" placeholder="pt:sv03.5" className="field" /></label>
          <label className="label">Número<input name="numero" required pattern="[A-Za-z0-9]{1,12}" title="Letras e números" className="field" /></label>
          <label className="label">Nome<input name="nome" required maxLength={120} className="field" /></label>
          <label className="label">Nome em inglês<input name="nome_en" maxLength={120} className="field" /></label>
          <label className="label">Raridade<input name="raridade" maxLength={60} className="field" /></label>
          <label className="label">Ilustrador<input name="ilustrador" maxLength={80} className="field" /></label>
          <label className="label">Categoria<select name="categoria" className="field"><option>Pokémon</option><option>Treinador</option><option>Energia</option></select></label>
          <fieldset className="sm:col-span-2"><legend className="text-sm font-medium">Acabamentos</legend><div className="flex flex-wrap gap-4">{ACABAMENTOS.map(a => <label key={a} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="acabamento" value={a} className="size-4 accent-[var(--accent)]" />{acabamento(a)}</label>)}</div></fieldset>
          <div className="sm:col-span-3"><Botao type="submit">Criar carta</Botao></div>
        </form></section>
      <section aria-labelledby="t-cm"><Titulo id="t-cm">Cadastros manuais</Titulo>
        {dados && dados.colecoes.length + dados.cartas.length > 0 ? (
          <ul className="panel divide-y divide-line text-sm">
            {dados.colecoes.map(s => <li key={s.id} className="flex items-center justify-between gap-3 p-3"><span>Coleção {s.name} · {IDIOMAS[s.language]} · {s.id}{s.release_date && ` · ${data(s.release_date)}`}</span><button type="button" aria-label={`Remover coleção ${s.name}`} className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted hover:text-bad" onClick={() => remover('sets', s.id)}><Trash2 size={16} aria-hidden /></button></li>)}
            {dados.cartas.map(c => <li key={c.id} className="flex items-center justify-between gap-3 p-3"><span>{c.name} · {c.number} · {c.set_id}</span><button type="button" aria-label={`Remover carta ${c.name}`} className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted hover:text-bad" onClick={() => remover('cards', c.id)}><Trash2 size={16} aria-hidden /></button></li>)}
          </ul>
        ) : <Vazio titulo="Nenhum cadastro manual" />}</section>
    </div>
  );
}
