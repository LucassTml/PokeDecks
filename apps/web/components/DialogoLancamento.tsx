'use client';
import { useState, type FormEvent } from 'react';
import { acabamento, CONDICOES, hoje, NOME_CONDICAO } from '../lib/formato';
import { registrar } from '../lib/carteiraApi';
import type { Transacao } from '../lib/tipos';
import { Dialogo } from './Dialogo';
import { Botao } from './ui';
import { novoId } from '../lib/id';

const TITULOS = { buy: 'Adicionar à carteira', sell: 'Registrar venda', trade: 'Registrar troca' } as const;

export function DialogoLancamento({ nome, variantes, inicial, tipo = 'buy', condicaoInicial = 'NM', graduada, sugestao, fechar, aoSalvar }: {
  nome: string; variantes: { id: string; finish: string }[]; inicial?: string; tipo?: Transacao['kind']; condicaoInicial?: string;
  graduada?: { empresa: string; nota: string }; sugestao?: number | null; fechar: () => void; aoSalvar?: () => void;
}) {
  const [id] = useState(() => novoId());
  const [grad, setGrad] = useState(Boolean(graduada?.empresa));
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const texto = (k: string) => String(f.get(k) ?? '').trim();
    const preco = Number(texto('preco').replace(/\./g, '').replace(',', '.'));
    if (!texto('preco') || !Number.isFinite(preco) || preco < 0) { setErro('Informe um preço válido, por exemplo 1.234,56.'); return; }
    setSalvando(true);
    setErro('');
    try {
      await registrar([{
        id, variant_id: texto('variante'), kind: tipo, quantity: Number(texto('quantidade')), unit_brl: Math.round(preco * 100) / 100, day: texto('data'),
        condition: texto('condicao'), grader: grad ? texto('empresa') : '', grade: grad ? texto('nota') : '', store: texto('loja'), notes: texto('notas'),
      }]);
      aoSalvar?.();
      fechar();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível salvar.');
      setSalvando(false);
    }
  }

  return (
    <Dialogo titulo={TITULOS[tipo]} fechar={fechar}>
      <form onSubmit={salvar} className="grid gap-4">
        <p className="sub -mt-2">{nome}</p>
        <label className="label">Variante
          <select name="variante" className="field" defaultValue={inicial ?? variantes[0]?.id}>{variantes.map(v => <option key={v.id} value={v.id}>{acabamento(v.finish)}</option>)}</select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="label">Quantidade<input name="quantidade" type="number" inputMode="numeric" min={1} max={100000} step={1} defaultValue={1} required className="field" /></label>
          <label className="label">{tipo === 'buy' ? 'Preço pago (unidade)' : tipo === 'sell' ? 'Preço de venda (unidade)' : 'Valor na troca (unidade)'}
            <input name="preco" inputMode="decimal" required placeholder="0,00" defaultValue={sugestao != null ? sugestao.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''} className="field" /></label>
          <label className="label">Condição
            <select name="condicao" className="field" defaultValue={condicaoInicial}>{CONDICOES.map(c => <option key={c} value={c}>{c} · {NOME_CONDICAO[c]}</option>)}</select></label>
          <label className="label">Data<input name="data" type="date" max={hoje()} defaultValue={hoje()} required className="field" /></label>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={grad} onChange={e => setGrad(e.target.checked)} className="size-4 accent-[var(--accent)]" />Carta graduada</label>
        {grad && (
          <div className="grid grid-cols-2 gap-3">
            <label className="label">Empresa<input name="empresa" required maxLength={20} placeholder="PSA" defaultValue={graduada?.empresa} className="field" /></label>
            <label className="label">Nota<input name="nota" required maxLength={10} placeholder="10" defaultValue={graduada?.nota} className="field" /></label>
            <p className="fine col-span-2">Carta graduada entra no custo, mas não no valor estimado: as fontes cotam cartas sem graduação.</p>
          </div>
        )}
        <label className="label">{tipo === 'buy' ? 'Onde comprou' : 'Onde saiu'} (opcional)<input name="loja" maxLength={120} className="field" /></label>
        <label className="label">Notas (opcional)<textarea name="notas" maxLength={1000} rows={2} className="field" /></label>
        {erro && <p role="alert" className="text-sm text-bad">{erro}</p>}
        <div className="flex justify-end gap-2"><Botao tipo="discreto" onClick={fechar}>Cancelar</Botao><Botao type="submit" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</Botao></div>
      </form>
    </Dialogo>
  );
}
