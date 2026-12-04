'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { CAMPOS_GUIA } from '../../lib/dados';
import { db, ler } from '../../lib/supabase';
import type { GuiaCompra } from '../../lib/tipos';
import { DialogoAlerta } from '../DialogoAlerta';
import { useSessao } from '../Sessao';
import { Botao, botao, Osso, Vazio } from '../ui';
import { ItemGuia, ORDEM } from './Guia';

interface Desejo { variant_id: string; target_brl: number | null }

/** As cartas da lista de desejos com o preço bom de cada uma, da melhor situação para a pior. */
export function MeusDesejos() {
  const { usuario, carregando } = useSessao();
  const [itens, setItens] = useState<{ guia: GuiaCompra; alvo: number | null }[] | null>(null);
  const [erro, setErro] = useState(false);
  const [alertar, setAlertar] = useState<GuiaCompra | null>(null);
  const carregar = useCallback(async () => {
    try {
      const desejos = await ler<Desejo[]>(db.from('watchlist').select('variant_id,target_brl'));
      const guias = desejos.length ? await ler<GuiaCompra[]>(db.from('buy_list').select(CAMPOS_GUIA).in('variant_id', desejos.map(d => d.variant_id))) : [];
      const alvo = new Map(desejos.map(d => [d.variant_id, d.target_brl]));
      setItens(guias.map(g => ({ guia: g, alvo: alvo.get(g.variant_id) ?? null }))
        .sort((a, b) => ORDEM.indexOf(a.guia.status) - ORDEM.indexOf(b.guia.status) || (b.guia.current_brl ?? 0) - (a.guia.current_brl ?? 0)));
    } catch { setErro(true); }
  }, []);
  useEffect(() => { if (usuario) void carregar(); }, [usuario, carregar]);

  if (carregando) return <Osso className="h-40" />;
  if (!usuario) return <Vazio titulo="Entre para ver suas cartas" texto="Com a conta, as cartas da sua lista de desejos aparecem aqui com o preço bom de cada uma."><Link href="/conta?voltar=%2Fcomprar" className={botao()}>Entrar ou criar conta</Link></Vazio>;
  if (erro) return <Vazio titulo="Lista indisponível" texto="Não foi possível ler sua lista agora."><Botao tipo="secundario" onClick={() => { setErro(false); void carregar(); }}>Tentar de novo</Botao></Vazio>;
  if (!itens) return <Osso className="h-40" />;
  if (!itens.length) return <Vazio titulo="Nenhuma carta na lista de desejos" texto="Na página de qualquer carta, use Lista de desejos. Ela aparece aqui com o preço bom para comprar."><Link href="/buscar" className={botao()}>Buscar cartas</Link></Vazio>;
  return (
    <>
      <ul className="panel divide-y divide-line">{itens.map(({ guia, alvo }) => (
        <ItemGuia key={guia.variant_id} g={guia} alvo={alvo}
          acao={guia.good_brl != null && <Botao tipo="discreto" className="!min-h-9 !px-2 text-xs" onClick={() => setAlertar(guia)}><Bell size={14} aria-hidden />Avisar no preço bom</Botao>} />
      ))}</ul>
      {alertar && <DialogoAlerta nome={alertar.name} variante={alertar.variant_id} sugestao={alertar.good_brl} fechar={() => setAlertar(null)} />}
    </>
  );
}
