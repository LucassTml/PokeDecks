"use client";

import { useEffect, useRef, useState } from "react";

export type MypMapping = {
  externalId: string;
  url: string;
};

function validMapping(mapping: MypMapping): boolean {
  if (!/^\d{1,10}$/.test(mapping.externalId)) return false;
  try {
    const url = new URL(mapping.url);
    const segments = url.pathname.split("/");
    return url.origin === "https://mypcards.com" && !url.username && !url.password
      && segments[1] === "pokemon" && segments[2] === "produto"
      && segments[3] === mapping.externalId;
  } catch {
    return false;
  }
}

function ProductWidget({ externalId }: { externalId: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(220);

  useEffect(() => {
    function receiveSize(event: MessageEvent) {
      const value = event.data?.height;
      if (event.source === frame.current?.contentWindow && event.data?.type === "pokedecks:myp-size"
        && typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 2000) {
        setHeight(Math.ceil(value));
      }
    }
    window.addEventListener("message", receiveSize);
    return () => window.removeEventListener("message", receiveSize);
  }, []);

  // O script externo só tem acesso a este documento isolado. O ID já passou pela validação numérica.
  const widget = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>html{color-scheme:light dark}body{margin:0;font:1rem system-ui}p{padding:.5rem}</style></head><body>
<div data-myp-carta="${externalId}" data-myp-alinhamento="esquerda"></div>
<script>
window.addEventListener('message', function (event) {
  var frame = document.querySelector('iframe');
  var data = event.data;
  if (!frame || event.source !== frame.contentWindow || !data || data.tipo !== 'myp-widget-altura') return;
  var height = data.altura;
  if (typeof height !== 'number' || !isFinite(height) || height < 1 || height > 2000) return;
  frame.style.height = Math.ceil(height) + 'px';
  parent.postMessage({type:'pokedecks:myp-size',height:height}, '*');
});
<\/script>
<script src="https://mypcards.com/js/embed.js" async onerror="document.getElementById('falha').hidden=false"><\/script>
<p id="falha" hidden>O MYP Cards está indisponível. Consulte o link do produto abaixo.</p></body></html>`;

  return (
    <iframe
      ref={frame}
      title="Consulta de preço no MYP Cards"
      sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
      srcDoc={widget}
      style={{ border: 0, width: "100%", height, display: "block" }}
    />
  );
}

function MypProduct({ mapping }: { mapping: MypMapping }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="myp-price" aria-label="Preço no MYP Cards">
      <button type="button" className="button secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Fechar consulta ao MYP Cards" : "Consultar preço no MYP Cards"}
      </button>
      {open && (
        <div className="myp-product">
          <p>Preço do produto. Confira idioma, condição e acabamento na oferta.</p>
          <ProductWidget externalId={mapping.externalId} />
          <a href={mapping.url} target="_blank" rel="noopener noreferrer">Abrir no MYP Cards</a>
        </div>
      )}
    </section>
  );
}

export default function MypPrice({ mapping }: { mapping?: MypMapping | null }) {
  if (!mapping || !validMapping(mapping)) return null;
  return <MypProduct key={mapping.externalId} mapping={mapping} />;
}
