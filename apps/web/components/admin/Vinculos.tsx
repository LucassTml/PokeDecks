'use client';
import { useState, type FormEvent } from 'react';
import { ExternalLink } from 'lucide-react';
import { exigir } from '../../lib/carteiraApi';
import { acabamento, buscaLiga, decimal, IDIOMAS, num } from '../../lib/formato';
import { db } from '../../lib/supabase';
import { CartaImagem } from '../CartaImagem';
import { Botao, Osso, Titulo, Vazio } from '../ui';
import { Falha, useConsulta } from './uso';

interface Candidato { url: string; nome: string; numero: string; colecao: string }
interface Linha {
  variant_id: string; url: string | null; confidence: number; reason: string | null; status: string; candidates: Candidato[] | null;
  card_variants: { finish: string; cards: { name: string; name_en: string | null; number: string; image: string | null; language: string; sets: { name: string; liga_code: string | null } } };
}
const PASSO = 25;
const daLiga = (u: string) => /^https:\/\/www\.ligapokemon\.com\.br\//.test(u);

export function Vinculos() {
  const [pagina, setPagina] = useState(0);
  const [situacao, setSituacao] = useState('pending');
  const [erroAcao, setErroAcao] = useState('');
  const { dados, erro, recarregar } = useConsulta(async () => {
    const { data, error, count } = await db.from('source_mappings').select('variant_id,url,confidence,reason,status,candidates,card_variants!inner(finish,cards!inner(name,name_en,number,image,language,sets!inner(name,liga_code)))', { count: 'exact' })
      .eq('source', 'liga').eq('status', situacao).order('confidence', { ascending: false }).order('variant_id').range(pagina * PASSO, (pagina + 1) * PASSO - 1);
    if (error) throw new Error(error.message);
    return { linhas: data as unknown as Linha[], total: count ?? 0 };
  }, [pagina, situacao]);
  async function decidir(l: Linha, status: 'approved' | 'rejected' | 'pending', url: string | null) {
    setErroAcao('');
    if (status === 'approved' && !(url && daLiga(url))) { setErroAcao('Informe um link da Liga Pokémon para aprovar.'); return; }
    try {
      await exigir(db.from('source_mappings').update({ status, url, reviewed_at: new Date().toISOString(), confidence: status === 'approved' ? 1 : l.confidence, reason: status === 'approved' ? 'Aprovado no admin.' : status === 'rejected' ? 'Rejeitado no admin.' : 'Reaberto no admin.' }).eq('variant_id', l.variant_id).eq('source', 'liga'));
      recarregar();
    } catch (e) { setErroAcao(e instanceof Error ? e.message : 'Falha ao salvar.'); }
  }
  return (
    <section aria-labelledby="t-vinc">
      <Titulo id="t-vinc" ajuda="Abra o link, confira nome, coleção, número e acabamento, e então aprove. Um vínculo aprovado aqui nunca é sobrescrito pela coleta." acao={
        <select className="field !w-auto" aria-label="Situação" value={situacao} onChange={e => { setSituacao(e.target.value); setPagina(0); }}><option value="pending">Pendentes</option><option value="automatic">Automáticos</option><option value="approved">Aprovados</option><option value="rejected">Rejeitados</option></select>}>Vínculos da Liga</Titulo>
      <Falha texto={erro || erroAcao} />
      {!dados ? <Osso className="h-72" /> : !dados.linhas.length ? <Vazio titulo="Nada nesta lista" /> : (
        <>
          <p className="sub mb-3">{num(dados.total)} vínculos</p>
          <ul className="panel divide-y divide-line">{dados.linhas.map(l => <Item key={l.variant_id + l.status} l={l} decidir={decidir} />)}</ul>
          <div className="mt-4 flex items-center justify-center gap-3"><Botao tipo="secundario" disabled={!pagina} onClick={() => setPagina(pagina - 1)}>Anterior</Botao><span className="sub">{num(pagina + 1)} de {num(Math.ceil(dados.total / PASSO))}</span><Botao tipo="secundario" disabled={(pagina + 1) * PASSO >= dados.total} onClick={() => setPagina(pagina + 1)}>Próxima</Botao></div>
        </>
      )}
    </section>
  );
}

function Item({ l, decidir }: { l: Linha; decidir: (l: Linha, s: 'approved' | 'rejected' | 'pending', url: string | null) => void }) {
  const [url, setUrl] = useState(l.url ?? '');
  const c = l.card_variants.cards;
  const enviar = (e: FormEvent) => { e.preventDefault(); decidir(l, 'approved', url.trim()); };
  return (
    <li className="flex flex-wrap gap-4 p-4">
      <CartaImagem base={c.image} nome="" className="w-14 shrink-0" />
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-sm font-medium">{c.name}{c.name_en && c.name_en !== c.name && <span className="font-normal text-ink-3"> · {c.name_en}</span>}</p>
        <p className="text-xs text-ink-3">{c.sets.name} · {c.number} · {IDIOMAS[c.language]} · {acabamento(l.card_variants.finish)}</p>
        <p className="mt-1 text-xs text-ink-2">{l.reason} Confiança {decimal(l.confidence * 100, 0)}%.</p>
        {(l.candidates?.length ?? 0) > 0 && <label className="label mt-2 !text-xs">Candidatos<select className="field !h-9 !text-sm" value={url} onChange={e => setUrl(e.target.value)}><option value="">Escolher…</option>{l.candidates!.map(x => <option key={x.url} value={x.url}>{x.nome} {x.numero} {x.colecao}</option>)}</select></label>}
        <form onSubmit={enviar} className="mt-2 flex flex-wrap gap-2">
          <input type="url" aria-label={`Link da Liga para ${c.name}`} className="field !h-10 min-w-48 flex-1 !text-sm" placeholder="https://www.ligapokemon.com.br/…" value={url} onChange={e => setUrl(e.target.value)} />
          <a className="inline-flex min-h-10 items-center gap-1 px-2 text-sm text-accent hover:underline" href={daLiga(url) ? url : buscaLiga(c.name_en || c.name, c.sets.liga_code)} target="_blank" rel="noopener noreferrer">{daLiga(url) ? 'Abrir' : 'Buscar'}<ExternalLink size={14} aria-hidden /></a>
          <Botao type="submit">Aprovar</Botao>
          {l.status === 'rejected' ? <Botao tipo="secundario" onClick={() => decidir(l, 'pending', l.url)}>Reabrir</Botao> : <Botao tipo="perigo" onClick={() => decidir(l, 'rejected', l.url)}>Rejeitar</Botao>}
        </form>
      </div>
    </li>
  );
}
