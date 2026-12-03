'use client';
import { useEffect, useState } from 'react';
import { dataHora, FONTES, haQuanto } from '../lib/formato';

/** Tempo relativo calculado no navegador: a página em cache não congela o "há 3 h". */
export function Tempo({ valor }: { valor: string }) {
  const [texto, setTexto] = useState(dataHora(valor));
  useEffect(() => {
    const atualizar = () => setTexto(haQuanto(valor));
    atualizar();
    const t = setInterval(atualizar, 60000);
    return () => clearInterval(t);
  }, [valor]);
  return <time dateTime={valor} title={dataHora(valor)}>{texto}</time>;
}

export function Atualizado({ fonte, valor }: { fonte: string | null; valor: string | null }) {
  if (!valor) return <span className="fine">Sem leitura de preço</span>;
  return <span className="fine">{FONTES[fonte ?? ''] ?? fonte} · atualizado <Tempo valor={valor} /></span>;
}
