'use client';
import { useCallback, useEffect, useState } from 'react';

/** Consulta simples com estado de erro e recarga, usada só nas telas do admin. */
export function useConsulta<T>(ler: () => Promise<T>, chaves: unknown[] = []) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState('');
  const [vez, setVez] = useState(0);
  const recarregar = useCallback(() => setVez(v => v + 1), []);
  useEffect(() => {
    let vivo = true;
    ler().then(d => { if (vivo) { setDados(d); setErro(''); } }, e => { if (vivo) setErro(e instanceof Error ? e.message : 'Falha ao ler.'); });
    return () => { vivo = false; };
  }, [vez, ...chaves]); // eslint-disable-line react-hooks/exhaustive-deps
  return { dados, erro, recarregar };
}
export const Falha = ({ texto }: { texto: string }) => (texto ? <p role="alert" className="my-2 text-sm text-bad">{texto}</p> : null);
