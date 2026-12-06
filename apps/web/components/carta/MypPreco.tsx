'use client';
import { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { botao, Botao } from '../ui';
import { Ajuda } from '../Ajuda';

/** Só um ID numérico com a URL do próprio produto no mypcards.com chega ao widget. */
export function vinculoMypValido(id: string | null | undefined, url: string | null | undefined): boolean {
  if (!id || !url || !/^\d{1,10}$/.test(id)) return false;
  try {
    const u = new URL(url);
    const partes = u.pathname.split('/');
    return u.origin === 'https://mypcards.com' && !u.username && !u.password && partes[1] === 'pokemon' && partes[2] === 'produto' && partes[3] === id;
  } catch {
    return false;
  }
}

/**
 * O mesmo quadro que o script oficial (mypcards.com/js/embed.js) insere, criado direto. O script dentro de um quadro
 * isolado tirava a origem do widget, que ficava em branco; e assim nenhum script externo roda nesta página.
 */
function Widget({ id }: { id: string }) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const [altura, setAltura] = useState<number | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    const medir = (e: MessageEvent) => {
      const valor = e.data?.altura;
      if (e.origin === 'https://mypcards.com' && e.source === quadro.current?.contentWindow && e.data?.tipo === 'myp-widget-altura' && typeof valor === 'number' && valor > 0 && valor <= 2000) setAltura(Math.ceil(valor));
    };
    const prazo = setTimeout(() => setFalhou(true), 10_000);
    window.addEventListener('message', medir);
    return () => { clearTimeout(prazo); window.removeEventListener('message', medir); };
  }, []);
  return (
    <>
      <iframe ref={quadro} title="Consulta de preço no MYP Cards" src={`https://mypcards.com/embed/carta/${id}`} sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerPolicy="strict-origin-when-cross-origin"
        style={{ height: altura ?? 160, maxWidth: 360, colorScheme: 'light dark' }} className="block w-full border-0" />
      {falhou && altura === null && <p role="status" className="sub mt-2">O MYP Cards está indisponível agora. Use o link Abrir no MYP Cards.</p>}
    </>
  );
}

/** Consulta opcional: o preço do MYP não entra no histórico, no selo nem na carteira. */
export function MypPreco({ id, url }: { id: string; url: string }) {
  const [aberto, setAberto] = useState(false);
  return (
    <section aria-label="Preço no MYP Cards" className="panel p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Botao tipo="secundario" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>{aberto ? 'Fechar consulta ao MYP Cards' : 'Consultar preço no MYP Cards'}</Botao>
        <a href={url} target="_blank" rel="noopener noreferrer" className={botao({ tipo: 'discreto' })}>Abrir no MYP Cards<ExternalLink size={15} aria-hidden /></a>
        <Ajuda texto="Consulta direta ao MYP Cards, carregada só quando você pede. Esse valor não entra no histórico, no selo nem na sua carteira." />
      </div>
      {aberto && <div className="mt-3"><p className="fine mb-2">Preço do produto no MYP Cards. Confira idioma, condição e acabamento na oferta.</p><Widget key={id} id={id} /></div>}
    </section>
  );
}

/** Carta sem vínculo com o MYP: busca o produto no site deles (pelo Google, sem robô do PokeDecks) e, para o admin,
 * lembra do botão de captura, que vincula o produto aberto em dois cliques. */
export function SemMyp({ nome, numero, colecao, admin }: { nome: string; numero: string; colecao: string; admin: boolean }) {
  const busca = `https://www.google.com/search?q=${encodeURIComponent(`site:mypcards.com/pokemon/produto "${nome}" ${numero} ${colecao}`)}`;
  return (
    <p className="fine flex flex-wrap items-center gap-x-3 gap-y-1">
      <a href={busca} target="_blank" rel="noopener noreferrer" className="link inline-flex items-center gap-1">Procurar no MYP Cards<ExternalLink size={13} aria-hidden /></a>
      {admin && <span>Abriu o produto certo? Use o botão <a className="link" href="/capturar">Capturar para o PokeDecks</a> para vincular.</span>}
    </p>
  );
}

