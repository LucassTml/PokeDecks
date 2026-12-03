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

function Widget({ id }: { id: string }) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const [altura, setAltura] = useState(220);
  const [tema, setTema] = useState<'claro' | 'escuro' | null>(null);
  useEffect(() => {
    const ler = () => setTema(document.documentElement.dataset.theme === 'dark' ? 'escuro' : 'claro');
    const medir = (e: MessageEvent) => {
      const valor = e.data?.altura;
      if (e.source === quadro.current?.contentWindow && e.data?.tipo === 'pokedecks:myp' && typeof valor === 'number' && valor > 0 && valor <= 2000) setAltura(Math.ceil(valor));
    };
    ler();
    window.addEventListener('message', medir);
    window.addEventListener('pokedecks:tema', ler);
    return () => { window.removeEventListener('message', medir); window.removeEventListener('pokedecks:tema', ler); };
  }, []);
  if (!tema) return <div className="osso h-40" />;
  // O script externo só tem acesso a este documento isolado (sandbox sem allow-same-origin).
  const documento = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html{color-scheme:${tema === 'escuro' ? 'dark' : 'light'}}body{margin:0;font:14px system-ui}p{padding:8px;margin:0}</style></head><body>
<div data-myp-carta="${id}" data-myp-tema="${tema}" data-myp-alinhamento="esquerda"></div>
<p id="falha" hidden>O MYP Cards está indisponível agora. Use o link "Abrir no MYP Cards".</p>
<script>
addEventListener('message', function (e) {
  var q = document.querySelector('iframe'), d = e.data;
  if (!q || e.source !== q.contentWindow || !d || d.tipo !== 'myp-widget-altura') return;
  if (typeof d.altura !== 'number' || !isFinite(d.altura) || d.altura < 1 || d.altura > 2000) return;
  q.style.height = Math.ceil(d.altura) + 'px';
  parent.postMessage({ tipo: 'pokedecks:myp', altura: d.altura + 4 }, '*');
});
<\/script>
<script src="https://mypcards.com/js/embed.js" async onerror="document.getElementById('falha').hidden=false"><\/script></body></html>`;
  return <iframe key={tema} ref={quadro} title="Consulta de preço no MYP Cards" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" srcDoc={documento} style={{ height: altura, colorScheme: 'normal' }} className="block w-full border-0" />;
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
