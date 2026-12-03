'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, ImageUp, Square } from 'lucide-react';
import type { Worker } from 'tesseract.js';
import { extrairNumero } from '../lib/numeroCarta';
import { db, ler } from '../lib/supabase';
import type { CartaLista } from '../lib/tipos';
import { ListaCartas } from './Cartas';
import { Botao, Vazio } from './ui';

/** A faixa do número fica no rodapé: ler só ela é mais rápido e mais certo do que a carta inteira. */
const FAIXA = { x: 0.06, y: 0.62, largura: 0.88, altura: 0.22 };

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

  async function ler1(origem: CanvasImageSource, largura: number, altura: number, inteira: boolean): Promise<string | null> {
    const f = inteira ? { x: 0, y: 0, largura: 1, altura: 1 } : FAIXA;
    const escala = Math.min(2.5, 1600 / (largura * f.largura));
    const tela = document.createElement('canvas');
    tela.width = Math.round(largura * f.largura * escala);
    tela.height = Math.round(altura * f.altura * escala);
    const c = tela.getContext('2d')!;
    c.filter = 'grayscale(1) contrast(1.6)';
    c.drawImage(origem, largura * f.x, altura * f.y, largura * f.largura, altura * f.altura, 0, 0, tela.width, tela.height);
    leitor.current ??= criarLeitor();
    const { data } = await (await leitor.current).recognize(tela);
    return extrairNumero(data.text);
  }
  async function buscar(n: string) {
    setNumero(n);
    setSituacao(`Número lido: ${n}`);
    try { setCartas(await ler<CartaLista[]>(db.rpc('search_cards', { p_query: n, p_limit: 24 }))); } catch { setSituacao('A busca está indisponível agora.'); }
  }
  // Enquanto a câmera está ligada, tenta de novo até achar o mesmo número duas vezes: evita aceitar um borrão.
  useEffect(() => {
    if (!ligada) return;
    let vivo = true, ultimo = '';
    (async () => {
      while (vivo) {
        const v = video.current;
        if (v && v.videoWidth) {
          try {
            const n = await ler1(v, v.videoWidth, v.videoHeight, false);
            if (!vivo) return;
            if (n && n === ultimo) { desligar(); void buscar(n); return; }
            if (n) { ultimo = n; setSituacao(`Parece ser ${n}. Segure firme para confirmar.`); }
          } catch { setSituacao('Não foi possível iniciar a leitura neste navegador. Digite o número.'); desligar(); return; }
        }
        await new Promise(r => setTimeout(r, 350));
      }
    })();
    return () => { vivo = false; };
  }, [ligada]); // eslint-disable-line react-hooks/exhaustive-deps

  async function ligar() {
    setCartas(null);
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
      const n = await ler1(imagem, imagem.width, imagem.height, false) ?? await ler1(imagem, imagem.width, imagem.height, true);
      imagem.close();
      if (n) await buscar(n); else setSituacao('Não achei um número no formato 199/165. Aproxime o rodapé da carta ou digite o número.');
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
