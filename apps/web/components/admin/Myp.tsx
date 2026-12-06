'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { ExternalLink, Trash2 } from 'lucide-react';
import { exigir } from '../../lib/carteiraApi';
import { acabamento, IDIOMAS } from '../../lib/formato';
import { db, ler } from '../../lib/supabase';
import type { CartaLista } from '../../lib/tipos';
import { Busca } from '../Busca';
import { vinculoMypValido } from '../carta/MypPreco';
import { Botao, Osso, Titulo, Vazio } from '../ui';
import { Falha, useConsulta } from './uso';

interface Linha { variant_id: string; external_id: string; url: string; status: string; card_variants: { finish: string; cards: { name: string; number: string; language: string; sets: { name: string } } } }

export function Myp() {
  const [carta, setCarta] = useState<CartaLista | null>(null);
  const [variantes, setVariantes] = useState<{ id: string; finish: string }[]>([]);
  const [falha, setFalha] = useState('');
  const { dados, erro, recarregar } = useConsulta(() => ler<Linha[]>(db.from('source_mappings').select('variant_id,external_id,url,status,card_variants!inner(finish,cards!inner(name,number,language,sets!inner(name)))').eq('source', 'myp_cards').order('variant_id').limit(500)));
  useEffect(() => {
    setVariantes([]);
    if (carta) ler<{ id: string; finish: string }[]>(db.from('card_variants').select('id,finish').eq('card_id', carta.id).order('is_primary', { ascending: false })).then(setVariantes, () => setFalha('Não foi possível ler as variantes.'));
  }, [carta]);
  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const url = String(f.get('url')).trim();
    const id = /\/pokemon\/produto\/(\d{1,10})(?:\/|$)/.exec(url)?.[1] ?? '';
    if (!vinculoMypValido(id, url)) { setFalha('O link deve ter o formato https://mypcards.com/pokemon/produto/NÚMERO/nome.'); return; }
    setFalha('');
    try {
      await exigir(db.from('source_mappings').upsert({ variant_id: f.get('variante'), source: 'myp_cards', external_id: id, url, status: 'approved', confidence: 1, reason: 'Conferido no admin.', reviewed_at: new Date().toISOString() }));
      setCarta(null);
      recarregar();
    } catch (x) { setFalha(x instanceof Error ? x.message : 'Falha ao salvar.'); }
  }
  async function remover(v: string) {
    try { await exigir(db.from('source_mappings').delete().eq('variant_id', v).eq('source', 'myp_cards')); recarregar(); } catch (x) { setFalha(x instanceof Error ? x.message : 'Falha ao remover.'); }
  }
  return (
    <section aria-labelledby="t-myp" className="flex flex-col gap-5">
      <div><Titulo id="t-myp" ajuda="O número do produto do MYP não pode ser deduzido: abra o produto certo no site do MYP e cole o link, ou use o botão de captura na página do produto. O widget só aparece em cartas com vínculo aprovado.">MYP Cards</Titulo>
        <p className="fine mt-1">Mais rápido: instale o botão em <a className="link" href="/capturar">Capturar da Liga e do MYP</a> e clique nele na página do produto no MYP.</p>
        <div className="panel flex flex-col gap-4 p-4">
          {carta ? (
            <form onSubmit={salvar} className="grid gap-3">
              <p className="text-sm"><span className="font-medium">{carta.name}</span> · {carta.set_name} · {carta.number} · {IDIOMAS[carta.language]} <button type="button" className="link ml-2" onClick={() => setCarta(null)}>Trocar</button></p>
              <label className="label">Variante<select name="variante" required className="field">{variantes.map(v => <option key={v.id} value={v.id}>{acabamento(v.finish)}</option>)}</select></label>
              <label className="label">Link do produto no MYP<input name="url" type="url" required className="field" placeholder="https://mypcards.com/pokemon/produto/456815/…" /></label>
              <div><Botao type="submit" disabled={!variantes.length}>Salvar vínculo</Botao></div>
            </form>
          ) : <div className="max-w-md"><Busca rotulo="Buscar carta para vincular ao MYP" aoEscolher={setCarta} /></div>}
          <Falha texto={falha || erro} />
        </div></div>
      {!dados ? <Osso className="h-40" /> : dados.length ? (
        <ul className="panel divide-y divide-line">{dados.map(l => {
          const c = l.card_variants.cards;
          return <li key={l.variant_id} className="flex flex-wrap items-center gap-3 p-3 text-sm"><span className="min-w-0 flex-1">{c.name} · {c.sets.name} · {c.number} · {acabamento(l.card_variants.finish)}<span className="block text-xs text-ink-3">Produto {l.external_id} · {l.status === 'approved' ? 'aprovado' : l.status}</span></span>
            {vinculoMypValido(l.external_id, l.url) && <a className="link inline-flex items-center gap-1" href={l.url} target="_blank" rel="noopener noreferrer">Abrir<ExternalLink size={14} aria-hidden /></a>}
            <button type="button" aria-label={`Remover vínculo de ${c.name}`} className="inline-flex size-10 items-center justify-center rounded-lg text-ink-2 hover:bg-muted hover:text-bad" onClick={() => void remover(l.variant_id)}><Trash2 size={16} aria-hidden /></button></li>;
        })}</ul>
      ) : <Vazio titulo="Nenhum vínculo com o MYP" />}
    </section>
  );
}
