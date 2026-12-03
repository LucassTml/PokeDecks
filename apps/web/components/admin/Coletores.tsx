'use client';
import { AlertTriangle, CircleCheck, Clock, OctagonX } from 'lucide-react';
import { exigir } from '../../lib/carteiraApi';
import { dataHora, decimal, IDIOMAS, num } from '../../lib/formato';
import { db, ler } from '../../lib/supabase';
import { Botao, Osso, Titulo } from '../ui';
import { Falha, useConsulta } from './uso';
import { useState } from 'react';

interface Saude { job: string; last_status: string; last_error: string | null; last_run: string; last_ok: string | null; alert: boolean }
interface Execucao { id: number; job: string; started_at: string; ended_at: string | null; status: string; counts: Record<string, number>; error: string | null }
interface Cobertura { set_id: string; set_name: string; language: string; liga_code: string | null; cards: number; mapped: number; pending: number }
interface Pedido { id: number; variant_id: string; status: string; requested_at: string; priority: number; error: string | null }
const ESTADO: Record<string, { nome: string; icone: typeof CircleCheck; classe: string }> = {
  ok: { nome: 'OK', icone: CircleCheck, classe: 'text-ok' }, partial: { nome: 'Parcial', icone: AlertTriangle, classe: 'text-warn' }, running: { nome: 'Rodando', icone: Clock, classe: 'text-ink-2' },
  failed: { nome: 'Falhou', icone: OctagonX, classe: 'text-bad' }, blocked: { nome: 'Bloqueado', icone: OctagonX, classe: 'text-bad' },
};
function Estado({ valor }: { valor: string }) {
  const e = ESTADO[valor] ?? { nome: valor, icone: Clock, classe: 'text-ink-2' };
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium ${e.classe}`}><e.icone size={14} aria-hidden />{e.nome}</span>;
}
const contagens = (c: Record<string, number>) => Object.entries(c ?? {}).map(([k, v]) => `${k.replaceAll('_', ' ')} ${num(v)}`).join(' · ');

export function Coletores() {
  const { dados, erro, recarregar } = useConsulta(async () => {
    const [saude, execucoes, cobertura, fila] = await Promise.all([
      ler<Saude[]>(db.from('job_health').select('*').order('job')),
      ler<Execucao[]>(db.from('job_runs').select('*').order('id', { ascending: false }).limit(40)),
      ler<Cobertura[]>(db.rpc('mapping_coverage')),
      ler<Pedido[]>(db.from('collection_requests').select('id,variant_id,status,requested_at,priority,error').in('status', ['queued', 'running']).order('priority').order('id').limit(30)),
    ]);
    return { saude, execucoes, cobertura, fila };
  });
  if (erro) return <Falha texto={erro} />;
  if (!dados) return <Osso className="h-72" />;
  const alertas = dados.saude.filter(s => s.alert);
  return (
    <div className="flex flex-col gap-8">
      {alertas.length > 0 && <div role="alert" className="rounded-xl bg-bad-soft p-4 text-sm text-bad"><p className="flex items-center gap-2 font-medium"><OctagonX size={17} aria-hidden />Coletores com duas falhas seguidas</p><ul className="mt-2 list-disc pl-6">{alertas.map(a => <li key={a.job}>{a.job}: {a.last_error}</li>)}</ul></div>}
      <section aria-labelledby="t-saude"><Titulo id="t-saude" acao={<Botao tipo="secundario" onClick={recarregar}>Atualizar</Botao>}>Situação dos coletores</Titulo>
        <div className="panel overflow-x-auto" tabIndex={0} role="region" aria-label="Situação dos coletores"><table className="tabela"><thead><tr><th>Coletor</th><th>Estado</th><th>Última execução</th><th>Último sucesso</th><th>Erro</th></tr></thead>
          <tbody>{dados.saude.map(s => <tr key={s.job}><td className="font-medium">{s.job}</td><td><Estado valor={s.last_status} /></td><td className="whitespace-nowrap">{dataHora(s.last_run)}</td><td className="whitespace-nowrap">{s.last_ok ? dataHora(s.last_ok) : 'Nunca'}</td><td className="max-w-96 text-xs text-ink-2">{s.last_status !== 'ok' && s.last_error}</td></tr>)}</tbody></table></div></section>
      <section aria-labelledby="t-fila"><Titulo id="t-fila" ajuda="Prioridade 0 é pedido de quem abriu a carta. A Liga pede 6 minutos entre consultas.">Fila da Liga ({num(dados.fila.length)}{dados.fila.length === 30 && '+'})</Titulo>
        {dados.fila.length ? <ul className="panel divide-y divide-line">{dados.fila.map(p => <li key={p.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><span className="break-all">{p.variant_id}</span><span className="fine">{p.status === 'running' ? 'em andamento' : `prioridade ${p.priority}`} · {dataHora(p.requested_at)}</span></li>)}</ul> : <p className="sub">A fila está vazia.</p>}</section>
      <Cobertura linhas={dados.cobertura} aoMudar={recarregar} />
      <section aria-labelledby="t-exec"><Titulo id="t-exec">Últimas execuções</Titulo>
        <div className="panel overflow-x-auto" tabIndex={0} role="region" aria-label="Últimas execuções"><table className="tabela"><thead><tr><th>Início</th><th>Coletor</th><th>Estado</th><th>Contagens e erro</th></tr></thead>
          <tbody>{dados.execucoes.map(x => <tr key={x.id}><td className="whitespace-nowrap">{dataHora(x.started_at)}</td><td>{x.job}</td><td><Estado valor={x.status} /></td><td className="text-xs text-ink-2">{contagens(x.counts)}{x.error && <span className="block text-bad">{x.error}</span>}</td></tr>)}</tbody></table></div></section>
    </div>
  );
}

function Cobertura({ linhas, aoMudar }: { linhas: Cobertura[]; aoMudar: () => void }) {
  const [todas, setTodas] = useState(false);
  const [erro, setErro] = useState('');
  const lidas = linhas.filter(l => l.mapped + l.pending > 0);
  const cartas = lidas.reduce((s, l) => s + l.cards, 0), mapeadas = lidas.reduce((s, l) => s + l.mapped, 0);
  const lista = (todas ? linhas : lidas).sort((a, b) => a.set_name.localeCompare(b.set_name, 'pt-BR'));
  async function salvar(id: string, codigo: string) {
    setErro('');
    try { await exigir(db.from('sets').update({ liga_code: codigo.trim() || null, liga_checked: null }).eq('id', id)); aoMudar(); } catch (e) { setErro(e instanceof Error ? e.message : 'Falha ao salvar.'); }
  }
  return (
    <section aria-labelledby="t-cob"><Titulo id="t-cob" ajuda="Só contam vínculos confirmados (nome, coleção e número iguais, ou aprovados aqui). Links de busca e sugestões ficam de fora." acao={<Botao tipo="secundario" aria-pressed={todas} onClick={() => setTodas(!todas)}>{todas ? 'Só coleções já lidas' : 'Todas as coleções'}</Botao>}>Cobertura da Liga</Titulo>
      <p className="sub mb-3">{cartas ? `${num(mapeadas)} de ${num(cartas)} cartas (${decimal((mapeadas / cartas) * 100, 1)}%) nas ${num(lidas.length)} coleções já lidas.` : 'Nenhuma coleção lida ainda.'}</p>
      <div className="panel overflow-x-auto" tabIndex={0} role="region" aria-label="Cobertura da Liga"><table className="tabela"><thead><tr><th>Coleção</th><th>Código na Liga</th><th className="num">Cartas</th><th className="num">Mapeadas</th><th className="num">Pendentes</th></tr></thead>
        <tbody>{lista.map(l => <tr key={l.set_id}><td>{l.set_name} <span className="text-xs text-ink-3">{IDIOMAS[l.language]}</span></td>
          <td><form className="flex gap-1" onSubmit={e => { e.preventDefault(); void salvar(l.set_id, String(new FormData(e.currentTarget).get('codigo'))); }}><input name="codigo" aria-label={`Código de ${l.set_name} na Liga`} className="field !h-9 !w-24 !text-sm" maxLength={20} defaultValue={l.liga_code ?? ''} /><Botao tipo="discreto" type="submit" className="!min-h-9 !px-2">Salvar</Botao></form></td>
          <td className="num">{num(l.cards)}</td><td className="num">{num(l.mapped)} ({decimal((l.mapped / l.cards) * 100, 0)}%)</td><td className="num">{num(l.pending)}</td></tr>)}</tbody></table></div>
      <Falha texto={erro} />
    </section>
  );
}
