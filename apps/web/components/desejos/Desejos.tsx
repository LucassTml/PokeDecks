'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Bell, BellOff, Trash2 } from 'lucide-react';
import { exigir } from '../../lib/carteiraApi';
import { cartasDasVariantes, mercadoDasVariantes, type CartaDaCarteira } from '../../lib/carteiraDados';
import { acabamento, brl, dataHora, decimal, IDIOMAS, numeroImpresso, urlCarta } from '../../lib/formato';
import { db, ler } from '../../lib/supabase';
import type { CartaLista, Mercado } from '../../lib/tipos';
import { Busca } from '../Busca';
import { CartaImagem } from '../CartaImagem';
import { DialogoAlerta } from '../DialogoAlerta';
import { useSessao } from '../Sessao';
import { Atualizado } from '../Tempo';
import { Botao, Osso, Selo, Sparkline, Titulo, Variacao, Vazio } from '../ui';

interface Desejo { variant_id: string; target_brl: number | null; created_at: string }
interface Alerta { id: string; variant_id: string; kind: 'below' | 'seal_green' | 'drop_pct'; threshold: number | null; channel: string; active: boolean; armed: boolean; last_fired_at: string | null }
interface Evento { id: number; alert_id: string; fired_at: string; message: string }
interface Dados { desejos: Desejo[]; alertas: Alerta[]; eventos: Evento[]; cartas: Map<string, CartaDaCarteira>; mercado: Map<string, Mercado> }

const CANAIS: Record<string, string> = { email: 'e-mail', telegram: 'Telegram', push: 'notificação do navegador' };
const descrever = (a: Alerta) => (a.kind === 'below' ? `Abaixo de ${brl(Number(a.threshold))}` : a.kind === 'drop_pct' ? `Queda de ${decimal(Number(a.threshold), 0)}% em 7 dias` : 'Selo ficar Confiável');

async function carregar(): Promise<Dados> {
  const [desejos, alertas, eventos] = await Promise.all([
    ler<Desejo[]>(db.from('watchlist').select('variant_id,target_brl,created_at').order('created_at', { ascending: false })),
    ler<Alerta[]>(db.from('alerts').select('id,variant_id,kind,threshold,channel,active,armed,last_fired_at').order('created_at', { ascending: false })),
    ler<Evento[]>(db.from('alert_events').select('id,alert_id,fired_at,message').order('fired_at', { ascending: false }).limit(20)),
  ]);
  const ids = [...new Set([...desejos, ...alertas].map(x => x.variant_id))];
  const [cartas, mercado] = await Promise.all([cartasDasVariantes(ids), mercadoDasVariantes(ids)]);
  return { desejos, alertas, eventos, cartas, mercado };
}

export function Desejos() {
  const { usuario } = useSessao();
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState('');
  const [alertar, setAlertar] = useState<string | null>(null);
  const atualizar = useCallback(() => { carregar().then(d => { setDados(d); }, () => setErro('Não foi possível ler sua lista agora.')); }, []);
  useEffect(atualizar, [atualizar]);
  async function fazer(p: PromiseLike<{ data: unknown; error: { message: string } | null }>) {
    setErro('');
    try { await exigir(p); atualizar(); } catch { setErro('Não foi possível salvar. Tente de novo.'); }
  }
  if (!dados) return erro ? <Vazio titulo="Lista indisponível" texto={erro}><Botao tipo="secundario" onClick={atualizar}>Tentar de novo</Botao></Vazio> : <Osso className="h-72" />;
  const adicionar = (c: CartaLista) => { if (c.variant_id) void fazer(db.from('watchlist').upsert({ user_id: usuario!.id, variant_id: c.variant_id }, { onConflict: 'user_id,variant_id', ignoreDuplicates: true })); };
  const nome = (v: string) => { const c = dados.cartas.get(v); return c ? `${c.nome} · ${c.nomeColecao} · ${c.numero}` : v; };

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="t-desejos">
        <Titulo id="t-desejos">Lista de desejos</Titulo>
        <div className="mb-4 max-w-md"><Busca rotulo="Adicionar carta à lista de desejos" aoEscolher={adicionar} /></div>
        {dados.desejos.length ? (
          <ul className="panel divide-y divide-line">{dados.desejos.map(d => {
            const c = dados.cartas.get(d.variant_id), m = dados.mercado.get(d.variant_id);
            return c && <ItemDesejo key={d.variant_id} carta={c} mercado={m} alvo={d.target_brl} salvar={v => fazer(db.from('watchlist').update({ target_brl: v }).eq('variant_id', d.variant_id))}
              remover={() => fazer(db.from('watchlist').delete().eq('variant_id', d.variant_id))} alertar={() => setAlertar(d.variant_id)} />;
          })}</ul>
        ) : <Vazio titulo="Nenhuma carta na lista" texto="Busque acima ou toque em Lista de desejos na página da carta." />}
      </section>
      <section aria-labelledby="t-alertas">
        <Titulo id="t-alertas" ajuda="Avaliados depois de cada coleta. Cada alerta avisa uma vez e rearma quando a condição deixa de valer.">Alertas</Titulo>
        {dados.alertas.length ? (
          <ul className="panel divide-y divide-line">{dados.alertas.map(a => {
            const c = dados.cartas.get(a.variant_id);
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
                <CartaImagem base={c?.imagem ?? null} nome="" className="w-9 shrink-0" />
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{c ? <Link className="hover:underline" href={urlCarta(c.carta, a.variant_id)}>{c.nome}</Link> : a.variant_id}</p><p className="text-sm text-ink-2">{descrever(a)} · por {CANAIS[a.channel]}</p>
                  <p className="fine">{!a.active ? 'Pausado' : a.armed ? 'Aguardando' : 'Já avisou; rearma quando a condição deixar de valer'}{a.last_fired_at && ` · último aviso ${dataHora(a.last_fired_at)}`}</p></div>
                <button type="button" className="inline-flex size-10 items-center justify-center rounded-lg text-ink-2 hover:bg-muted" aria-label={a.active ? 'Pausar alerta' : 'Reativar alerta'} onClick={() => void fazer(db.from('alerts').update({ active: !a.active }).eq('id', a.id))}>{a.active ? <BellOff size={17} aria-hidden /> : <Bell size={17} aria-hidden />}</button>
                <button type="button" className="inline-flex size-10 items-center justify-center rounded-lg text-ink-2 hover:bg-muted hover:text-bad" aria-label="Excluir alerta" onClick={() => void fazer(db.from('alerts').delete().eq('id', a.id))}><Trash2 size={17} aria-hidden /></button>
              </li>
            );
          })}</ul>
        ) : <Vazio titulo="Nenhum alerta" texto="Crie um alerta na página da carta ou pelo sino na lista acima." />}
      </section>
      {dados.eventos.length > 0 && <section aria-labelledby="t-avisos"><Titulo id="t-avisos">Avisos enviados</Titulo><ul className="panel divide-y divide-line">{dados.eventos.map(e => <li key={e.id} className="p-3 text-sm"><span className="block whitespace-pre-line break-words">{e.message}</span><span className="fine">{dataHora(e.fired_at)}</span></li>)}</ul></section>}
      {erro && <p role="alert" className="text-sm text-bad">{erro}</p>}
      {alertar && <DialogoAlerta nome={nome(alertar)} variante={alertar} sugestao={dados.desejos.find(d => d.variant_id === alertar)?.target_brl ?? dados.mercado.get(alertar)?.price_brl} fechar={() => setAlertar(null)} aoSalvar={atualizar} />}
    </div>
  );
}

function ItemDesejo({ carta, mercado, alvo, salvar, remover, alertar }: { carta: CartaDaCarteira; mercado: Mercado | undefined; alvo: number | null; salvar: (v: number | null) => void; remover: () => void; alertar: () => void }) {
  const [texto, setTexto] = useState(alvo == null ? '' : decimal(Number(alvo), 2));
  const [invalido, setInvalido] = useState(false);
  const preco = mercado?.price_brl ?? null;
  const diferenca = preco != null && alvo ? preco / Number(alvo) - 1 : null;
  function enviar(e: FormEvent) {
    e.preventDefault();
    const n = texto.trim() ? Number(texto.replace(/\./g, '').replace(',', '.')) : null;
    const ruim = n !== null && !(n > 0);
    setInvalido(ruim);
    if (!ruim) salvar(n);
  }
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 p-3 sm:p-4">
      <CartaImagem base={carta.imagem} nome="" className="w-11 shrink-0" />
      <div className="min-w-0 flex-1 basis-44"><Link className="block truncate text-sm font-medium hover:underline" href={urlCarta(carta.carta, carta.variante)}>{carta.nome}</Link><p className="truncate text-xs text-ink-3">{carta.nomeColecao} · {numeroImpresso(carta.numero, carta.oficial)} · {IDIOMAS[carta.idioma]} · {acabamento(carta.acabamento)}</p><div className="mt-1"><Selo nivel={mercado?.level ?? null} /></div></div>
      <span className="hidden sm:block"><Sparkline pontos={mercado?.sparkline} /></span>
      <div className="min-w-28 text-right text-sm"><span className="block font-semibold">{brl(preco)}</span><Variacao valor={mercado?.change_7} periodo="7 d" /><span className="block">{mercado && <Atualizado fonte={mercado.source} valor={mercado.captured_at} />}</span></div>
      <form onSubmit={enviar} className="flex items-end gap-2">
        <label className="label !text-xs">Preço-alvo<input inputMode="decimal" placeholder="0,00" className="field !h-10 !w-28" value={texto} aria-invalid={invalido} onChange={e => setTexto(e.target.value)} /></label>
        <Botao tipo="secundario" type="submit" aria-label={`Salvar preço-alvo de ${carta.nome}`}>Salvar</Botao>
      </form>
      <p className="w-full text-xs text-ink-2 sm:w-40">{invalido ? 'Informe um valor válido.' : diferenca == null ? (alvo ? 'Sem cotação para comparar' : 'Sem alvo definido') : diferenca <= 0 ? 'Já está no preço-alvo' : `Falta cair ${decimal((1 - Number(alvo) / preco!) * 100, 0)}% para o alvo`}</p>
      <div className="ml-auto flex"><button type="button" className="inline-flex size-10 items-center justify-center rounded-lg text-ink-2 hover:bg-muted" aria-label={`Criar alerta para ${carta.nome}`} onClick={alertar}><Bell size={17} aria-hidden /></button>
        <button type="button" className="inline-flex size-10 items-center justify-center rounded-lg text-ink-2 hover:bg-muted hover:text-bad" aria-label={`Remover ${carta.nome} da lista`} onClick={remover}><Trash2 size={17} aria-hidden /></button></div>
    </li>
  );
}
