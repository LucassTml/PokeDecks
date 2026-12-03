import Link from 'next/link';
import { db } from '../../lib/supabase';
import { Tempo } from '../Tempo';

const NOMES: Record<string, string> = { liga_sob_demanda: 'Liga', internacional: 'TCGplayer', fichas: 'TCGdex e Cardmarket', japao: 'Yuyu-tei', cambio: 'Câmbio PTAX', metricas: 'Selo e preço justo' };
export interface SituacaoJob { job: string; status: string; last_run: string | null; last_ok: string | null }

export async function SituacaoFontes() {
  const { data } = await db.rpc('source_status');
  const jobs = ((data ?? []) as SituacaoJob[]).filter(j => j.job in NOMES && j.last_run);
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
