import Link from 'next/link';
import { db } from '../../lib/supabase';
import { Tempo } from '../Tempo';

const NOMES: Record<string, string> = { liga_sob_demanda: 'Liga', liga_colecao: 'Liga', liga: 'Liga', internacional: 'TCGplayer', fichas: 'TCGdex e Cardmarket', japao: 'Yuyu-tei', cambio: 'Câmbio PTAX', metricas: 'Selo e preço justo' };
export interface SituacaoJob { job: string; status: string; last_run: string | null; last_ok: string | null }

export async function SituacaoFontes() {
  const { data } = await db.rpc('source_status');
  // Vários coletores leem a Liga: vale a leitura mais recente de qualquer um deles.
  const porNome = new Map<string, SituacaoJob>();
  for (const j of (data ?? []) as SituacaoJob[]) {
    const nome = NOMES[j.job], atual = porNome.get(nome);
    if (nome && j.last_run && (!atual || j.last_run > atual.last_run!)) porNome.set(nome, { ...j, last_ok: [j.last_ok, atual?.last_ok].filter(Boolean).sort().at(-1) ?? null });
    else if (nome && atual && (j.last_ok ?? '') > (atual.last_ok ?? '')) atual.last_ok = j.last_ok;
  }
  const jobs = [...porNome.values()];
  if (!jobs.length) return null;
  return (
    <section aria-label="Atualização das fontes" className="border-t border-line pt-4">
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-3">
        {jobs.map(j => <li key={j.job}>{NOMES[j.job]}: {j.last_ok ? <Tempo valor={j.last_ok} /> : 'ainda sem leitura'}{j.status === 'blocked' && ' · fonte recusou a última coleta'}{j.status === 'failed' && ' · última execução falhou'}</li>)}
        <li><Link className="link" href="/fontes">Fontes e metodologia</Link></li>
      </ul>
    </section>
  );
}
