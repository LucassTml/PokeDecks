'use client';
import { useState, type FormEvent } from 'react';
import { db } from '../lib/supabase';
import { Dialogo } from './Dialogo';
import { Botao } from './ui';
import { useSessao } from './Sessao';

export function DialogoAlerta({ nome, variante, sugestao, fechar, aoSalvar }: { nome: string; variante: string; sugestao?: number | null; fechar: () => void; aoSalvar?: () => void }) {
  const { usuario } = useSessao();
  const [tipo, setTipo] = useState('below');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const limite = tipo === 'seal_green' ? null : Number(String(f.get('limite')).replace(/\./g, '').replace(',', '.'));
    if (limite !== null && !(limite > 0 && (tipo !== 'drop_pct' || limite < 100))) { setErro('Informe um valor válido.'); return; }
    setSalvando(true);
    const { error } = await db.from('alerts').insert({ user_id: usuario!.id, variant_id: variante, kind: tipo, threshold: limite, channel: f.get('canal') });
    if (error) { setErro('Não foi possível criar o alerta.'); setSalvando(false); return; }
    aoSalvar?.();
    fechar();
  }
  return (
    <Dialogo titulo="Criar alerta" fechar={fechar}>
      <form onSubmit={salvar} className="grid gap-4">
        <p className="sub -mt-2">{nome}</p>
        <label className="label">Avisar quando
          <select className="field" value={tipo} onChange={e => setTipo(e.target.value)}>
            <option value="below">O preço ficar abaixo de um valor</option>
            <option value="drop_pct">O preço cair uma porcentagem em 7 dias</option>
            <option value="seal_green">O selo ficar Confiável</option>
          </select></label>
        {tipo !== 'seal_green' && <label className="label">{tipo === 'below' ? 'Preço em R$' : 'Queda em %'}<input key={tipo} name="limite" inputMode="decimal" required className="field" placeholder={tipo === 'below' ? '0,00' : '10'} defaultValue={tipo === 'below' && sugestao ? sugestao.toFixed(2).replace('.', ',') : ''} /></label>}
        <label className="label">Canal
          <select name="canal" className="field"><option value="email">E-mail</option><option value="telegram">Telegram</option><option value="push">Notificação do navegador</option></select></label>
        <p className="fine">Telegram e notificação do navegador precisam ser ligados em Minha conta. Cada alerta avisa uma vez e rearma quando a condição deixa de valer.</p>
        {erro && <p role="alert" className="text-sm text-bad">{erro}</p>}
        <div className="flex justify-end gap-2"><Botao tipo="discreto" onClick={fechar}>Cancelar</Botao><Botao type="submit" disabled={salvando}>{salvando ? 'Salvando…' : 'Criar alerta'}</Botao></div>
      </form>
    </Dialogo>
  );
}
