'use client';
import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { registrar } from '../../lib/carteiraApi';
import type { DadosCarteira } from '../../lib/carteiraDados';
import { gerarCsv, lerCsv, NOME_TIPO, separarNovas } from '../../lib/csv';
import { acabamento, data, decimal, hoje, IDIOMAS, num } from '../../lib/formato';
import { resolverLinhas, type Resolvida } from '../../lib/importacao';
import { Dialogo } from '../Dialogo';
import { Botao } from '../ui';
import { novoId } from '../../lib/id';

interface Previa { novas: Resolvida[]; repetidas: number; erros: string[] }

export function ArquivoCsv({ dados, aoImportar }: { dados: DadosCarteira; aoImportar: () => void }) {
  const campo = useRef<HTMLInputElement>(null);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [estado, setEstado] = useState<'parado' | 'lendo' | 'salvando'>('parado');
  const [aviso, setAviso] = useState('');

  function exportar() {
    const texto = gerarCsv(dados.lancamentos.map(t => {
      const c = dados.cartas.get(t.variant_id);
      return { tipo: NOME_TIPO[t.kind], variante: t.variant_id, carta: c?.nome ?? '', colecao: c?.nomeColecao ?? '', numero: c?.numero ?? '', idioma: c ? IDIOMAS[c.idioma] : '', acabamento: c ? acabamento(c.acabamento) : '', condicao: t.condition,
        quantidade: String(t.quantity), preco: decimal(Number(t.unit_brl), 2).replaceAll('.', ''), data: data(t.day), empresa: t.grader, nota: t.grade, loja: t.store, notas: t.notes };
    }));
    const url = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `pokedecks-carteira-${hoje()}.csv` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function escolher(arquivo: File) {
    setAviso('');
    if (arquivo.size > 2_000_000) { setAviso('O arquivo passa de 2 MB.'); return; }
    setEstado('lendo');
    try {
      const { itens, erros } = lerCsv(await arquivo.text(), hoje());
      const { prontas, erros: semCarta } = itens.length ? await resolverLinhas(itens) : { prontas: [], erros: [] };
      setPrevia({ ...separarNovas(prontas, dados.lancamentos), erros: [...erros, ...semCarta] });
    } catch { setAviso('Não foi possível ler o arquivo.'); }
    setEstado('parado');
  }
  async function confirmar() {
    if (!previa) return;
    setEstado('salvando');
    try {
      // Compras antes de saídas na mesma data: o banco confere o saldo na ordem dos lançamentos.
      const ordem = [...previa.novas].sort((a, b) => a.day.localeCompare(b.day) || Number(a.kind !== 'buy') - Number(b.kind !== 'buy'));
      const total = await registrar(ordem.map(i => ({ id: novoId(), variant_id: i.variant_id, kind: i.kind, quantity: i.quantity, unit_brl: i.unit_brl, day: i.day, condition: i.condition, grader: i.grader, grade: i.grade, store: i.store, notes: i.notes })));
      setPrevia(null);
      setAviso(`${num(total)} lançamentos importados.`);
      aoImportar();
    } catch (e) { setAviso(e instanceof Error ? e.message : 'Não foi possível importar.'); }
    setEstado('parado');
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <input ref={campo} type="file" accept=".csv,text/csv,text/plain" className="sr-only" tabIndex={-1} aria-label="Arquivo CSV" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void escolher(f); }} />
        <Botao tipo="secundario" onClick={() => campo.current?.click()} disabled={estado !== 'parado'}><Upload size={16} aria-hidden />{estado === 'lendo' ? 'Lendo…' : 'Importar CSV'}</Botao>
        <Botao tipo="secundario" onClick={exportar} disabled={!dados.lancamentos.length}><Download size={16} aria-hidden />Exportar CSV</Botao>
      </div>
      <p role="status" className="fine empty:hidden">{!previa && aviso}</p>
      {previa && (
        <Dialogo titulo="Importar CSV" fechar={() => setPrevia(null)}>
          <p className="text-sm">{num(previa.novas.length)} lançamentos novos{previa.repetidas > 0 && `, ${num(previa.repetidas)} já existem e serão ignorados`}{previa.erros.length > 0 && `, ${num(previa.erros.length)} linhas com problema`}.</p>
          {previa.erros.length > 0 && <ul className="mt-3 max-h-48 list-disc overflow-y-auto pl-5 text-sm text-ink-2">{previa.erros.slice(0, 50).map(e => <li key={e}>{e}</li>)}</ul>}
          <p className="fine mt-3">Colunas: tipo, variante, carta, colecao, numero, idioma, acabamento, condicao, quantidade, preco, data, empresa, nota, loja, notas. Exporte sua carteira para ver um exemplo.</p>
          {aviso && <p role="alert" className="mt-3 text-sm text-bad">{aviso}</p>}
          <div className="mt-4 flex justify-end gap-2"><Botao tipo="discreto" onClick={() => setPrevia(null)}>Cancelar</Botao><Botao onClick={confirmar} disabled={!previa.novas.length || estado === 'salvando'}>{estado === 'salvando' ? 'Importando…' : `Importar ${num(previa.novas.length)}`}</Botao></div>
        </Dialogo>
      )}
    </>
  );
}
