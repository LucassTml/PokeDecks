'use client';
import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Botao } from '../ui';

/** Texto opcional escrito por IA a partir dos números já calculados. Nunca calcula nem estima preço. */
export function Explicacao({ variante }: { variante: string }) {
  const [estado, setEstado] = useState<{ texto?: string; erro?: string; carregando?: boolean }>({});
  async function pedir() {
    setEstado({ carregando: true });
    try {
      const r = await fetch('/api/explicar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ variante }) });
      const j = await r.json() as { texto?: string; erro?: string };
      setEstado(r.ok ? { texto: j.texto } : { erro: j.erro ?? 'Não foi possível gerar a explicação.' });
    } catch { setEstado({ erro: 'Não foi possível gerar a explicação.' }); }
  }
  return (
    <section aria-label="Explicação da variação" className="panel p-4 sm:p-5">
      <Botao tipo="secundario" disabled={estado.carregando} onClick={pedir}><Sparkles size={16} aria-hidden />{estado.carregando ? 'Escrevendo…' : 'Explicar a variação do preço'}</Botao>
      {estado.texto && <><p className="mt-3 text-sm leading-relaxed">{estado.texto}</p><p className="fine mt-2">Texto gerado por IA a partir dos dados desta página. Pode conter erros; os números oficiais são os das tabelas.</p></>}
      {estado.erro && <p role="alert" className="mt-3 text-sm text-ink-2">{estado.erro}</p>}
    </section>
  );
}
