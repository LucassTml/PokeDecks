'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { excluir } from '../../lib/carteiraApi';
import type { DadosCarteira } from '../../lib/carteiraDados';
import { NOME_TIPO } from '../../lib/csv';
import { acabamento, brl, data, num, urlCarta } from '../../lib/formato';
import type { Transacao } from '../../lib/tipos';
import { Dialogo } from '../Dialogo';
import { Botao } from '../ui';

const PASSO = 100;
export function Lancamentos({ dados, aoMudar }: { dados: DadosCarteira; aoMudar: () => void }) {
  const [quantos, setQuantos] = useState(PASSO);
  const [alvo, setAlvo] = useState<Transacao | null>(null);
  const [erro, setErro] = useState('');
  const lista = [...dados.lancamentos].reverse();
  async function confirmar() {
    try { await excluir(alvo!.id); setAlvo(null); aoMudar(); } catch (e) { setErro(e instanceof Error ? e.message : 'Não foi possível excluir.'); }
  }
  return (
    <>
      <div className="panel overflow-x-auto" tabIndex={0} role="region" aria-label="Lançamentos">
        <table className="tabela">
          <thead><tr><th>Data</th><th>Tipo</th><th>Carta</th><th>Estado</th><th className="num">Quantidade</th><th className="num">Unidade</th><th className="num">Total</th><th>Onde e notas</th><th><span className="sr-only">Excluir</span></th></tr></thead>
          <tbody>{lista.slice(0, quantos).map(t => {
            const c = dados.cartas.get(t.variant_id);
            return (
              <tr key={t.id}>
                <td className="whitespace-nowrap">{data(t.day)}</td><td>{NOME_TIPO[t.kind]}</td>
                <td className="min-w-44">{c ? <Link className="link" href={urlCarta(c.carta, t.variant_id)}>{c.nome}</Link> : t.variant_id}<span className="block text-xs text-ink-3">{c && `${c.nomeColecao} ${c.numero} · ${acabamento(c.acabamento)}`}</span></td>
                <td className="whitespace-nowrap">{t.condition}{t.grader && ` · ${t.grader} ${t.grade}`}</td>
                <td className="num">{num(t.quantity)}</td><td className="num">{brl(Number(t.unit_brl))}</td><td className="num">{brl(Number(t.unit_brl) * t.quantity)}</td>
                <td className="max-w-56 text-xs text-ink-2"><span className="line-clamp-2">{[t.store, t.notes].filter(Boolean).join(' · ')}</span></td>
                <td><button type="button" aria-label={`Excluir ${NOME_TIPO[t.kind].toLowerCase()} de ${c?.nome ?? 'carta'} em ${data(t.day)}`} onClick={() => { setErro(''); setAlvo(t); }} className="inline-flex size-10 items-center justify-center rounded-lg text-ink-3 hover:bg-muted hover:text-bad"><Trash2 size={16} aria-hidden /></button></td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      {lista.length > quantos && <div className="mt-3 text-center"><Botao tipo="secundario" onClick={() => setQuantos(quantos + PASSO)}>Mostrar mais</Botao></div>}
      {alvo && (
        <Dialogo titulo="Excluir lançamento" fechar={() => setAlvo(null)}>
          <p className="text-sm">{NOME_TIPO[alvo.kind]} de {num(alvo.quantity)}× {dados.cartas.get(alvo.variant_id)?.nome ?? 'carta'} em {data(alvo.day)}. Esta ação não pode ser desfeita.</p>
          {erro && <p role="alert" className="mt-3 text-sm text-bad">{erro}</p>}
          <div className="mt-4 flex justify-end gap-2"><Botao tipo="discreto" onClick={() => setAlvo(null)}>Cancelar</Botao><Botao tipo="perigo" onClick={confirmar}>Excluir</Botao></div>
        </Dialogo>
      )}
    </>
  );
}
