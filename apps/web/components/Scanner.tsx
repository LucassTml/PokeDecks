'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, ImageUp, Square } from 'lucide-react';
import type { Worker } from 'tesseract.js';
import { extrairNumero } from '../lib/numeroCarta';
import { db, ler } from '../lib/supabase';
import type { CartaLista } from '../lib/tipos';
import { ListaCartas } from './Cartas';
import { Botao, Vazio } from './ui';

interface Recorte { x: number; y: number; largura: number; altura: number; tinta: 'escura' | 'clara' }
/** Na câmera, a pessoa encaixa o rodapé da carta na moldura: ler só ela é mais rápido e mais certo do que a imagem inteira. */
const FAIXA: Recorte = { x: 0.06, y: 0.62, largura: 0.88, altura: 0.22, tinta: 'escura' };
/** Na foto, o número fica no rodapé: à esquerda nas coleções recentes, à direita nas antigas, em branco nas cartas de arte completa.
 *  A imagem inteira fica por último, para fotos em que a carta não ocupa tudo. */
const RECORTES_FOTO: Recorte[] = [
  { x: 0, y: 0.88, largura: 0.5, altura: 0.12, tinta: 'escura' },
  { x: 0, y: 0.88, largura: 0.5, altura: 0.12, tinta: 'clara' },
  { x: 0, y: 0.88, largura: 1, altura: 0.12, tinta: 'escura' },
  { x: 0.5, y: 0.88, largura: 0.5, altura: 0.12, tinta: 'escura' },
  { x: 0, y: 0, largura: 1, altura: 1, tinta: 'escura' },
];

async function criarLeitor(): Promise<Worker> {
  const { createWorker, PSM } = await import('tesseract.js');
  const leitor = await createWorker('eng', 1, { workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', gzip: true });
  await leitor.setParameters({ tessedit_char_whitelist: '0123456789/', tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  return leitor;
}

export function Scanner() {
  const video = useRef<HTMLVideoElement>(null);
  const fluxo = useRef<MediaStream | null>(null);
  const leitor = useRef<Promise<Worker> | null>(null);
  const [ligada, setLigada] = useState(false);
  const [situacao, setSituacao] = useState('');
  const [numero, setNumero] = useState('');
  const [cartas, setCartas] = useState<CartaLista[] | null>(null);

  const desligar = () => { fluxo.current?.getTracks().forEach(t => t.stop()); fluxo.current = null; setLigada(false); };
  useEffect(() => () => { fluxo.current?.getTracks().forEach(t => t.stop()); void leitor.current?.then(l => l.terminate()); }, []);

  async function ler1(origem: CanvasImageSource, largura: number, altura: number, r: Recorte): Promise<string | null> {
    // O OCR acerta mais com letras de uns 50 px: amplia imagens pequenas, sem passar de 2.400 px de largura.
    const escala = Math.min(6, Math.max(1, 3300 / altura), 2400 / (largura * r.largura));
    const tela = document.createElement('canvas');
    tela.width = Math.round(largura * r.largura * escala);
    tela.height = Math.round(altura * r.altura * escala);
    const c = tela.getContext('2d', { willReadFrequently: r.tinta === 'clara' })!;
    c.imageSmoothingQuality = 'high';
    c.filter = r.tinta === 'clara' ? 'none' : 'grayscale(1) contrast(1.6)';
    c.drawImage(origem, largura * r.x, altura * r.y, largura * r.largura, altura * r.altura, 0, 0, tela.width, tela.height);
    if (r.tinta === 'clara') {
      // Número branco sobre arte: só o que é quase branco vira tinta preta, o resto vira fundo.
      const img = c.getImageData(0, 0, tela.width, tela.height), d = img.data;
      for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] > 210 ? 0 : 255;
      c.putImageData(img, 0, 0);
    }
    leitor.current ??= criarLeitor();
    const { data } = await (await leitor.current).recognize(tela);
    return extrairNumero(data.text);
  }
  const procurar = (n: string) => ler<CartaLista[]>(db.rpc('search_cards', { p_query: n, p_limit: 24 }));
  function mostrar(n: string, lista: CartaLista[]) { setNumero(n); setSituacao(`Número lido: ${n}`); setCartas(lista); }
  async function buscar(n: string) {
    setNumero(n);
    try { mostrar(n, await procurar(n)); } catch { setSituacao('A busca está indisponível agora.'); }
  }
  // Enquanto a câmera está ligada, tenta de novo até achar o mesmo número duas vezes: evita aceitar um borrão.
  useEffect(() => {
    if (!ligada) return;
    let vivo = true, vez = 0;
    const vistos = new Map<string, number>();
    (async () => {
      while (vivo) {
        const v = video.current;
        if (v && v.videoWidth) {
          try {
            // Alterna entre número escuro e número branco (cartas de arte completa).
            const n = await ler1(v, v.videoWidth, v.videoHeight, vez++ % 2 ? { ...FAIXA, tinta: 'clara' } : FAIXA);
            if (!vivo) return;
            const vezes = n ? (vistos.get(n) ?? 0) + 1 : 0;
            if (n && vezes >= 2) { desligar(); void buscar(n); return; }
            if (n) { vistos.set(n, vezes); setSituacao(`Parece ser ${n}. Segure firme para confirmar.`); }
          } catch { setSituacao('Não foi possível iniciar a leitura neste navegador. Digite o número.'); desligar(); return; }
        }
        await new Promise(r => setTimeout(r, 350));
      }
    })();
    return () => { vivo = false; };
  }, [ligada]); // eslint-disable-line react-hooks/exhaustive-deps

  async function ligar() {
    setCartas(null);
    // O navegador só libera a câmera em https ou no próprio computador (localhost); pela rede local, use a foto.
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setSituacao('A câmera só funciona com o site aberto no próprio computador do PokeDecks. Daqui, use Enviar foto: no celular, ela abre a câmera.');
      return;
    }
    try {
      fluxo.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } }, audio: false });
      setLigada(true);
      setSituacao('Preparando a leitura…');
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = fluxo.current; void video.current.play(); } });
    } catch { setSituacao('A câmera não está disponível ou não foi autorizada. Envie uma foto ou digite o número.'); }
  }
  async function foto(arquivo: File) {
    setCartas(null);
    setSituacao('Lendo a foto…');
    try {
      const imagem = await createImageBitmap(arquivo);
      // Cada número lido é conferido no catálogo: o primeiro que existe encerra a leitura.
      let primeiro: [string, CartaLista[]] | null = null;
      try {
        for (const r of RECORTES_FOTO) {
          const n = await ler1(imagem, imagem.width, imagem.height, r);
          if (!n || n === primeiro?.[0]) continue;
          const lista = await procurar(n);
          if (lista.length) { mostrar(n, lista); return; }
          primeiro ??= [n, lista];
        }
      } finally { imagem.close(); }
      if (primeiro) mostrar(...primeiro); else setSituacao('Não achei um número no formato 199/165. Aproxime o rodapé da carta ou digite o número.');
    } catch { setSituacao('Não foi possível ler a foto.'); }
  }
  return (
    <div className="flex flex-col gap-4">
      {ligada && (
        <div className="relative mx-auto w-fit overflow-hidden rounded-xl border border-line bg-black">
          <video ref={video} playsInline muted aria-label="Imagem da câmera" className="block max-h-[60dvh] max-w-full" />
          <div aria-hidden className="pointer-events-none absolute rounded-lg border-2 border-white" style={{ left: `${FAIXA.x * 100}%`, top: `${FAIXA.y * 100}%`, width: `${FAIXA.largura * 100}%`, height: `${FAIXA.altura * 100}%` }} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {ligada ? <Botao tipo="secundario" onClick={desligar}><Square size={16} aria-hidden />Parar</Botao> : <Botao onClick={ligar}><Camera size={16} aria-hidden />Usar câmera</Botao>}
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:bg-muted focus-within:outline-2 focus-within:outline-accent sm:min-h-10"><ImageUp size={16} aria-hidden />Enviar foto<input type="file" accept="image/*" className="sr-only" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void foto(f); }} /></label>
      </div>
      <form className="flex items-end gap-2" onSubmit={e => { e.preventDefault(); const n = numero.trim(); if (n) { desligar(); void buscar(n); } }}>
        <label className="label flex-1">Número da carta<input className="field" inputMode="text" placeholder="199/165" value={numero} onChange={e => setNumero(e.target.value)} /></label><Botao tipo="secundario" type="submit">Buscar</Botao>
      </form>
      <p role="status" className="sub min-h-5">{situacao}</p>
      {cartas && (cartas.length ? <ListaCartas cartas={cartas} /> : <Vazio titulo="Nenhuma carta com esse número" texto="Confira o número impresso e tente de novo." />)}
    </div>
  );
}
