'use client';
import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { db } from '../../lib/supabase';
import { Tempo } from '../Tempo';

type Situacao = 'cached' | 'queued' | 'running' | 'done' | 'no_price' | 'pending_match' | 'blocked' | 'failed' | 'limited';
interface Resposta { status?: Situacao; ahead?: number | null; interval_seconds?: number | null; next_at?: string | null; finished_at?: string | null; captured_at?: string | null }

/** Espera estimada: o que falta para a próxima consulta mais um intervalo por pedido à frente. */
export function previsao(r: Resposta, agora = Date.now()): string {
  const proxima = r.next_at ? Math.max(0, (new Date(r.next_at).getTime() - agora) / 1000) : 0;
  const minutos = Math.ceil((proxima + (r.ahead ?? 0) * (r.interval_seconds ?? 0)) / 60);
  return minutos <= 1 ? 'em cerca de 1 min' : minutos < 90 ? `em cerca de ${minutos} min` : `em cerca de ${Math.round(minutos / 60)} h`;
}

const TEXTOS: Partial<Record<Situacao, string>> = {
  running: 'Lendo a página da carta na Liga agora…',
  done: 'Preço da Liga atualizado.',
  no_price: 'A Liga foi consultada e não há anúncio desta carta neste idioma e acabamento.',
  pending_match: 'A página desta carta na Liga ainda precisa ser conferida no admin.',
  failed: 'A Liga não respondeu como esperado. Uma nova consulta será feita mais tarde.',
  limited: 'Há muitos pedidos agora. Tente de novo em alguns minutos.',
};

/** Ao abrir a carta, pede a leitura da Liga e acompanha a fila. A página já mostra o que existe no banco. */
export function ColetaLiga({ carta, variante, aoConcluir }: { carta: string; variante: string; aoConcluir: () => void }) {
  const [r, setR] = useState<Resposta | null>(null);
  const [falhou, setFalhou] = useState(false);
  const concluir = useRef(aoConcluir);
  concluir.current = aoConcluir;

  // A consulta do Supabase só é enviada com then/await: sem isso a visita não era contada.
  useEffect(() => { db.rpc('register_view', { p_card: carta }).then(() => undefined); }, [carta]);
  useEffect(() => {
    let vivo = true;
    let t: ReturnType<typeof setTimeout>;
    let esperava = false;
    const receber = (dados: Resposta) => {
      if (!vivo) return;
      setR(dados);
      const aberto = dados.status === 'queued' || dados.status === 'running';
      if (aberto) {
        esperava = true;
        // Consulta o banco, não a Liga: mais rápido só quando é a vez desta carta.
        t = setTimeout(acompanhar, dados.status === 'running' || (dados.ahead ?? 0) === 0 ? 5000 : 30000);
      } else if (esperava && dados.status === 'done') concluir.current();
    };
    const acompanhar = async () => {
      const { data, error } = await db.rpc('collection_status', { p_variant: variante });
      if (error) { t = setTimeout(acompanhar, 30000); return; }
      receber((data ?? {}) as Resposta);
    };
    db.rpc('request_collection', { p_variant: variante }).then(({ data, error }) => {
      if (!vivo) return;
      if (error) setFalhou(true); else receber((data ?? {}) as Resposta);
    });
    return () => { vivo = false; clearTimeout(t); };
  }, [variante]);

  if (falhou) return <p className="fine">Não foi possível pedir a leitura da Liga agora.</p>;
  if (!r?.status || r.status === 'cached') return null;
  const ultima = r.captured_at ? <> Última leitura: <Tempo valor={r.captured_at} />.</> : <> Ainda não há leitura da Liga para esta carta.</>;
  return (
    <p role="status" className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-xs leading-relaxed text-ink-2">
      <RefreshCw size={14} aria-hidden className={`mt-0.5 shrink-0 ${r.status === 'running' ? 'animate-spin' : ''}`} />
      <span>
        {r.status === 'queued' ? <>Pedido na fila da Liga{r.ahead ? ` (${r.ahead} na frente)` : ''}: leitura prevista {previsao(r)}. A Liga pede intervalo entre consultas.{ultima}</>
          : r.status === 'blocked' ? <>A Liga recusou a coleta e o PokeDecks parou de consultar.{ultima}</>
          : <>{TEXTOS[r.status]}{r.status !== 'done' && r.status !== 'running' && r.captured_at ? ultima : null}</>}
      </span>
    </p>
  );
}
