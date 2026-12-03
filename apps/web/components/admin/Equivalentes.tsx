'use client';
import { useState } from 'react';
import Link from 'next/link';
import { exigir } from '../../lib/carteiraApi';
import { decimal, num, raridade, urlCarta } from '../../lib/formato';
import { db } from '../../lib/supabase';
import { CartaImagem } from '../CartaImagem';
import { Botao, Osso, Titulo, Vazio } from '../ui';
import { Falha, useConsulta } from './uso';

interface Lado { id: string; name: string; number: string; image: string | null; rarity: string | null; illustrator: string | null; sets: { name: string } }
interface Par { ja_card_id: string; pt_card_id: string; confidence: number; reason: string | null; ja: Lado; pt: Lado }
const CAMPOS = 'id,name,number,image,rarity,illustrator,sets(name)';

export function Equivalentes() {
  const [falha, setFalha] = useState('');
  const { dados, erro, recarregar } = useConsulta(async () => {
    const { data, error, count } = await db.from('card_equivalents').select(`ja_card_id,pt_card_id,confidence,reason,ja:cards!card_equivalents_ja_card_id_fkey(${CAMPOS}),pt:cards!card_equivalents_pt_card_id_fkey(${CAMPOS})`, { count: 'exact' })
      .eq('status', 'pending').order('confidence', { ascending: false }).order('ja_card_id').limit(20);
    if (error) throw new Error(error.message);
    return { pares: data as unknown as Par[], total: count ?? 0 };
  });
  async function decidir(p: Par, status: 'approved' | 'rejected') {
    setFalha('');
    try {
      await exigir(db.from('card_equivalents').update({ status, reviewed_at: new Date().toISOString() }).eq('ja_card_id', p.ja_card_id).eq('pt_card_id', p.pt_card_id));
      // Uma carta japonesa tem só uma versão internacional: as outras sugestões saem da lista.
      if (status === 'approved') await exigir(db.from('card_equivalents').update({ status: 'rejected', reviewed_at: new Date().toISOString() }).eq('ja_card_id', p.ja_card_id).eq('status', 'pending'));
      recarregar();
    } catch (e) { setFalha(e instanceof Error ? e.message : 'Falha ao salvar.'); }
  }
  const lado = (l: Lado, idioma: string) => (
    <div className="flex min-w-0 flex-1 gap-3"><CartaImagem base={l.image} nome={l.name} className="w-20 shrink-0 sm:w-24" /><div className="min-w-0 text-xs text-ink-2"><Link className="block text-sm font-medium text-ink hover:underline" href={urlCarta(l.id)} target="_blank">{l.name}</Link><p>{idioma} · {l.sets.name} · {l.number}</p><p>{raridade(l.rarity)}</p><p>{l.illustrator}</p></div></div>
  );
  return (
    <section aria-labelledby="t-eq">
      <Titulo id="t-eq" ajuda="Sugestões por espécie, ilustrador, raridade e data. A arte não é comparada automaticamente: aprove só se for a mesma ilustração.">Equivalentes japonês e internacional</Titulo>
      <Falha texto={erro || falha} />
      {!dados ? <Osso className="h-72" /> : !dados.pares.length ? <Vazio titulo="Nenhuma sugestão pendente" texto="Rode o job equivalentes depois de atualizar o catálogo." /> : (
        <><p className="sub mb-3">{num(dados.total)} sugestões pendentes</p>
          <ul className="grid gap-3">{dados.pares.map(p => (
            <li key={p.ja_card_id + p.pt_card_id} className="panel p-4"><div className="flex flex-col gap-4 sm:flex-row">{lado(p.ja, 'JP')}{lado(p.pt, 'PT-BR')}</div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><p className="fine">{p.reason} Confiança {decimal(p.confidence * 100, 0)}%.</p><span className="flex gap-2"><Botao tipo="perigo" onClick={() => void decidir(p, 'rejected')}>Não é a mesma</Botao><Botao onClick={() => void decidir(p, 'approved')}>Mesma ilustração</Botao></span></div></li>
          ))}</ul></>
      )}
    </section>
  );
}
