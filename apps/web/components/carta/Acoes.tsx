'use client';
import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { Bell, Heart, Plus } from 'lucide-react';
import { db } from '../../lib/supabase';
import type { CartaLista, Variante } from '../../lib/tipos';
import { DialogoAlerta } from '../DialogoAlerta';
import { DialogoLancamento } from '../DialogoLancamento';
import { useSessao } from '../Sessao';
import { Botao } from '../ui';

export function Acoes({ carta, variantes, variante, preco }: { carta: CartaLista; variantes: Variante[]; variante: string; preco: number | null }) {
  const { usuario } = useSessao();
  const rota = useRouter();
  const caminho = usePathname();
  const [dialogo, setDialogo] = useState<'carteira' | 'alerta' | null>(null);
  const [desejada, setDesejada] = useState(false);
  const [aviso, setAviso] = useState('');
  const nome = `${carta.name} · ${carta.set_name} · ${carta.number}`;

  useEffect(() => {
    setDesejada(false);
    if (usuario) db.from('watchlist').select('variant_id').eq('variant_id', variante).then(({ data }) => setDesejada(Boolean(data?.length)));
  }, [usuario, variante]);

  const entrar = () => rota.push(`/conta?voltar=${encodeURIComponent(caminho)}`);
  async function alternarDesejo() {
    if (!usuario) return entrar();
    const { error } = desejada
      ? await db.from('watchlist').delete().eq('variant_id', variante)
      : await db.from('watchlist').insert({ user_id: usuario.id, variant_id: variante });
    if (error) { setAviso('Não foi possível salvar.'); return; }
    setDesejada(!desejada);
    setAviso(desejada ? 'Removida da lista de desejos.' : 'Na sua lista de desejos.');
  }
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Botao onClick={() => (usuario ? setDialogo('carteira') : entrar())}><Plus size={16} aria-hidden />Adicionar à carteira</Botao>
        <Botao tipo="secundario" aria-pressed={desejada} onClick={alternarDesejo}><Heart size={16} aria-hidden className={desejada ? 'fill-current text-accent' : ''} />{desejada ? 'Na lista de desejos' : 'Lista de desejos'}</Botao>
        <Botao tipo="secundario" onClick={() => (usuario ? setDialogo('alerta') : entrar())}><Bell size={16} aria-hidden />Criar alerta</Botao>
      </div>
      <p role="status" className="fine mt-1 min-h-4">{aviso}</p>
      {dialogo === 'carteira' && <DialogoLancamento nome={nome} variantes={variantes} inicial={variante} fechar={() => setDialogo(null)} aoSalvar={() => setAviso('Adicionada à carteira.')} />}
      {dialogo === 'alerta' && <DialogoAlerta nome={nome} variante={variante} sugestao={preco} fechar={() => setDialogo(null)} aoSalvar={() => setAviso('Alerta criado.')} />}
    </div>
  );
}
