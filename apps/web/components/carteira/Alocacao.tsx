'use client';
import { useState } from 'react';
import type { CartaDaCarteira } from '../../lib/carteiraDados';
import { brl, decimal, IDIOMAS, raridade } from '../../lib/formato';
import { Titulo } from '../ui';

const GRUPOS = { colecao: 'Coleção', idioma: 'Idioma', raridade: 'Raridade' } as const;
type Grupo = keyof typeof GRUPOS;

export function Alocacao({ itens }: { itens: { carta: CartaDaCarteira; valor: number }[] }) {
  const [grupo, setGrupo] = useState<Grupo>('colecao');
  const nome = (c: CartaDaCarteira) => (grupo === 'colecao' ? `${c.nomeColecao} (${IDIOMAS[c.idioma]})` : grupo === 'idioma' ? { pt: 'Português', ja: 'Japonês' }[c.idioma] : raridade(c.raridade));
  const somas = new Map<string, number>();
  for (const i of itens) somas.set(nome(i.carta), (somas.get(nome(i.carta)) ?? 0) + i.valor);
  const total = [...somas.values()].reduce((a, b) => a + b, 0);
  const ordem = [...somas].sort((a, b) => b[1] - a[1]);
  const linhas = ordem.length > 7 ? [...ordem.slice(0, 6), ['Outras', ordem.slice(6).reduce((s, [, v]) => s + v, 0)] as [string, number]] : ordem;
  if (!total) return null;
  return (
    <section aria-labelledby="t-alocacao" className="panel p-4 sm:p-5">
      <Titulo id="t-alocacao" ajuda="Parte do valor estimado em cada grupo. Cartas sem preço e graduadas ficam de fora." acao={
        <div role="group" aria-label="Agrupar por" className="flex gap-1">{(Object.keys(GRUPOS) as Grupo[]).map(g => <button key={g} type="button" className="chip !px-2.5 !text-xs" aria-pressed={g === grupo} onClick={() => setGrupo(g)}>{GRUPOS[g]}</button>)}</div>}>Alocação</Titulo>
      <ul className="grid gap-3">{linhas.map(([rotulo, valor]) => (
        <li key={rotulo}>
          <div className="mb-1 flex justify-between gap-3 text-sm"><span className="min-w-0 truncate">{rotulo}</span><span className="shrink-0 text-ink-2">{decimal((valor / total) * 100, 1)}% · {brl(valor)}</span></div>
          <div className="h-2 rounded-full bg-muted" aria-hidden><div className="h-full rounded-full bg-accent" style={{ width: `${(valor / total) * 100}%` }} /></div>
        </li>
      ))}</ul>
    </section>
  );
}
