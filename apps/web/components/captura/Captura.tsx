'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Bookmark, CheckCircle2, ExternalLink, LoaderCircle, XCircle } from 'lucide-react';
import { db } from '../../lib/supabase';
import { num, urlCarta, urlColecao } from '../../lib/formato';
import type { CartaLista } from '../../lib/tipos';
import { Busca } from '../Busca';
import { vinculoMypValido } from '../carta/MypPreco';
import { useSessao } from '../Sessao';
import { Botao, Titulo } from '../ui';

// Só estes sites podem mandar páginas para a janela de captura.
const ORIGENS = ['https://www.ligapokemon.com.br', 'https://mypcards.com'];
interface Pagina { tipo: 'pokedecks-captura'; url: string; titulo: string; html: string }
interface Resultado { tipo: string; carta?: string; colecao?: string; lacrados?: number; situacao?: string; contagens?: Record<string, number>; erro?: string }

/** O código do botão: abre a janela de captura do PokeDecks e manda a página aberta para ela, por mensagem entre janelas. */
export function codigoDoBotao(site: string) {
  const js = `(()=>{const S=${JSON.stringify(site)};const w=window.open(S+'/capturar?receber=1','pokedecks-captura','width=560,height=720');`
    + `if(!w){alert('Permita janelas do PokeDecks neste site.');return}`
    + `const d={tipo:'pokedecks-captura',url:location.href,titulo:document.title,html:document.documentElement.outerHTML};`
    + `const f=e=>{if(e.origin===S&&e.data==='pokedecks-pronto'){w.postMessage(d,S);removeEventListener('message',f)}};addEventListener('message',f)})()`;
  return `javascript:${encodeURIComponent(js)}`;
}

export function Captura() {
  return useSearchParams().get('receber') ? <Receber /> : <Instrucoes />;
}

function Instrucoes() {
  const link = useRef<HTMLAnchorElement>(null);
  // O React não aceita "javascript:" no href; o endereço do botão entra depois de montar.
  useEffect(() => { link.current?.setAttribute('href', codigoDoBotao(window.location.origin)); }, []);
  return (
    <>
      <h1 className="h1">Capturar da Liga e do MYP</h1>
      <p className="sub mt-1">Um botão na barra de favoritos manda para o PokeDecks a página que você está vendo. Não é robô: é a sua navegação, no seu ritmo, então não espera os 6 minutos da fila.</p>
      <section className="panel mt-6 flex flex-col gap-4 p-5" aria-labelledby="t-instalar">
        <Titulo id="t-instalar">1. Instale o botão</Titulo>
        <p className="text-sm">Arraste o botão abaixo para a barra de favoritos do navegador (no Chrome, Ctrl+Shift+B mostra a barra).</p>
        <p><a ref={link} href="#" onClick={e => e.preventDefault()} className="inline-flex items-center gap-2 rounded-lg border-2 border-dashed border-accent bg-accent-soft px-4 py-2.5 font-medium text-accent"><Bookmark size={17} aria-hidden />Capturar para o PokeDecks</a></p>
        <p className="fine">O botão abre uma janelinha do PokeDecks neste endereço ({typeof window === 'undefined' ? '' : window.location.origin}). Se você usa o PokeDecks por outro endereço (outro computador ou celular), instale o botão a partir dele.</p>
      </section>
      <section className="panel mt-4 flex flex-col gap-3 p-5 text-sm" aria-labelledby="t-usar">
        <Titulo id="t-usar">2. Use na Liga e no MYP</Titulo>
        <ul className="list-disc space-y-1.5 pl-5">
          <li><b>Carta na Liga:</b> grava os anúncios por estado (NM, SP, MP…), o preço geral e o resumo de vendas de 3 meses.</li>
          <li><b>Coleção na Liga</b> (busca "ed=CÓDIGO", ou clicando no nome da coleção): grava o preço de todas as cartas dela de uma vez.</li>
          <li><b>Busca na Liga</b> (por exemplo "Reinado Delta" ou a categoria Blisters): grava os lacrados que aparecem.</li>
          <li><b>Produto no MYP Cards:</b> você escolhe a carta do PokeDecks e o produto fica vinculado. A página da carta passa a mostrar o preço do MYP.</li>
        </ul>
        <p className="fine">Precisa estar com a conta de administrador aberta no PokeDecks. Logado na Liga, a página pode trazer mais dados; o PokeDecks só lê os preços e não guarda a página.</p>
      </section>
    </>
  );
}

function Receber() {
  const { usuario, admin, carregando } = useSessao();
  const [pagina, setPagina] = useState<Pagina | null>(null);
  useEffect(() => {
    const receber = (e: MessageEvent) => {
      const d = e.data as Pagina;
      if (!ORIGENS.includes(e.origin) || d?.tipo !== 'pokedecks-captura' || typeof d.url !== 'string' || !d.url.startsWith(e.origin + '/')) return;
      setPagina(d);
    };
    window.addEventListener('message', receber);
    // Avisa a página de origem que esta janela está pronta para receber (a mensagem não leva dado nenhum).
    window.opener?.postMessage('pokedecks-pronto', '*');
    return () => window.removeEventListener('message', receber);
  }, []);
  if (carregando) return <Estado icone="carregando">Abrindo…</Estado>;
  if (!usuario || !admin) return <Estado icone="erro">Entre no PokeDecks com a conta de administrador, neste navegador, e clique no botão de novo. <Link className="link" href="/conta" target="_blank">Entrar</Link></Estado>;
  if (!pagina) return <Estado icone="carregando">Esperando a página… Se nada acontecer, clique no botão de novo na página da Liga ou do MYP.</Estado>;
  return pagina.url.startsWith('https://mypcards.com/') ? <VincularMyp pagina={pagina} /> : <EnviarLiga pagina={pagina} />;
}

function EnviarLiga({ pagina }: { pagina: Pagina }) {
  const [r, setR] = useState<Resultado | null>(null);
  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data } = await db.auth.getSession();
      const resposta = await fetch('/api/captura', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` }, body: JSON.stringify({ url: pagina.url, html: pagina.html }) })
        .then(x => x.json() as Promise<Resultado>).catch(() => ({ tipo: 'erro', erro: 'O PokeDecks não respondeu.' }));
      if (vivo) setR(resposta);
    })();
    return () => { vivo = false; };
  }, [pagina]);
  if (!r) return <Estado icone="carregando">Lendo a página da Liga…</Estado>;
  if (r.erro) return <Estado icone="erro">{r.erro}</Estado>;
  const precos = r.contagens?.precos ?? 0;
  return (
    <Estado icone="ok">
      {r.tipo === 'carta' && <>Carta atualizada: {num(r.contagens?.anuncios ?? 0)} anúncios um a um (loja, estado, idioma e preço), {num(precos)} preços por estado e o resumo de vendas{(r.contagens?.ocultos ?? 0) > 0 ? `; ${num(r.contagens!.ocultos)} anúncios estão com o preço escondido pela Liga` : ''}. <Link className="link" href={urlCarta(r.carta!)} target="_blank">Ver no PokeDecks</Link></>}
      {r.tipo === 'colecao' && <>Coleção atualizada: {num(precos)} cartas com preço. <Link className="link" href={urlColecao(r.colecao!)} target="_blank">Ver no PokeDecks</Link></>}
      {(r.tipo === 'busca' || r.tipo === 'produto') && <>{r.lacrados ? `${num(r.lacrados)} lacrados gravados.` : 'Nenhum lacrado de coleção conhecida nesta página.'} <Link className="link" href="/lacrados" target="_blank">Ver lacrados</Link></>}
      {r.tipo === 'desconhecida' && <>Esta página da Liga não tem preços que o PokeDecks saiba ler. Use numa carta, numa coleção ou numa busca.</>}
    </Estado>
  );
}

/** Produto do MYP: o número dele vem do endereço; você escolhe a carta e o vínculo fica aprovado. */
function VincularMyp({ pagina }: { pagina: Pagina }) {
  const partes = new URL(pagina.url).pathname.split('/');
  const id = partes[3] ?? '';
  const url = `https://mypcards.com/pokemon/produto/${id}/${partes[4] ?? ''}`.replace(/\/$/, '');
  const [carta, setCarta] = useState<CartaLista | null>(null);
  const [feito, setFeito] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  if (partes[1] !== 'pokemon' || partes[2] !== 'produto' || !vinculoMypValido(id, url))
    return <Estado icone="erro">Abra a página de um produto do MYP Cards (mypcards.com/pokemon/produto/…) e clique no botão de novo.</Estado>;
  const salvar = async () => {
    if (!carta?.variant_id) return;
    const { error } = await db.from('source_mappings').upsert({ variant_id: carta.variant_id, source: 'myp_cards', external_id: id, url, status: 'approved', confidence: 1,
      reason: 'Vinculado pela captura, conferido por quem clicou.', reviewed_at: new Date().toISOString() });
    if (error) setErro(error.message); else setFeito(carta.id);
  };
  if (feito) return <Estado icone="ok">Produto {id} do MYP vinculado. A página da carta já mostra o preço do MYP. <Link className="link" href={urlCarta(feito)} target="_blank">Ver a carta</Link></Estado>;
  return (
    <section className="flex flex-col gap-4">
      <h1 className="h2">Vincular produto do MYP</h1>
      <p className="text-sm">{pagina.titulo.replace(/\s*[-|–].*MYP.*$/i, '')} <a className="link inline-flex items-center gap-1" href={url} target="_blank" rel="noopener noreferrer">produto {id}<ExternalLink size={13} aria-hidden /></a></p>
      <p className="fine">Confira nome, coleção, número, idioma e acabamento antes de vincular: o MYP pode juntar versões diferentes no mesmo produto.</p>
      {carta ? (
        <div className="panel flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
          <span><b>{carta.name}</b> · {carta.set_name} · {carta.number}</span>
          <span className="flex gap-2"><Botao tipo="secundario" onClick={() => setCarta(null)}>Trocar</Botao><Botao onClick={salvar}>Vincular</Botao></span>
        </div>
      ) : <Busca rotulo="Qual carta do PokeDecks é este produto?" aoEscolher={setCarta} />}
      {erro && <p role="alert" className="text-sm text-bad">{erro}</p>}
    </section>
  );
}

function Estado({ icone, children }: { icone: 'ok' | 'erro' | 'carregando'; children: React.ReactNode }) {
  const Icone = icone === 'ok' ? CheckCircle2 : icone === 'erro' ? XCircle : LoaderCircle;
  return (
    <p role="status" className="panel flex items-start gap-3 p-5 text-sm">
      <Icone size={20} aria-hidden className={`mt-0.5 shrink-0 ${icone === 'ok' ? 'text-ok' : icone === 'erro' ? 'text-bad' : 'animate-spin text-ink-3'}`} />
      <span>{children}</span>
    </p>
  );
}
