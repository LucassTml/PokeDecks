import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { db } from '../../../../lib/supabase';

// O servidor de imagens da Liga leva 4 segundos ou mais por foto. Cada foto de lacrado é baixada uma vez, guardada em
// disco e servida daqui com cache longo no navegador: a página abre rápido e a Liga não recebe uma consulta por visita.
const PASTA = process.env.LACRADOS_IMAGENS ?? path.join(process.cwd(), '.cache', 'lacrados');
const ORIGEM = /^https:\/\/repositorio\.sbrauble\.com\/[\w./-]+\.(jpe?g|png|webp)$/i;
const TIPOS: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const CACHE = 'public, max-age=2592000, immutable';
const baixando = new Map<string, Promise<Buffer | null>>();

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  if (!/^liga:\d{1,9}$/.test(id)) return new Response(null, { status: 404 });
  const { data } = await db.from('sealed_products').select('image').eq('id', id).maybeSingle();
  const origem = data?.image as string | undefined;
  if (!origem || !ORIGEM.test(origem)) return new Response(null, { status: 404 });
  const extensao = origem.split('.').pop()!.toLowerCase();
  const arquivo = path.join(PASTA, `${id.slice(5)}.${extensao}`);
  const corpo = await readFile(arquivo).catch(() => null) ?? await baixar(origem, arquivo);
  if (!corpo) return Response.redirect(origem, 302);    // a Liga não respondeu agora: o navegador tenta direto
  return new Response(new Uint8Array(corpo), { headers: { 'Content-Type': TIPOS[extensao], 'Cache-Control': CACHE } });
}

function baixar(origem: string, arquivo: string): Promise<Buffer | null> {
  // Duas visitas ao mesmo tempo esperam o mesmo download.
  if (!baixando.has(arquivo)) {
    baixando.set(arquivo, (async () => {
      try {
        const resposta = await fetch(origem, { signal: AbortSignal.timeout(30000) });
        const tipo = resposta.headers.get('content-type') ?? '';
        if (!resposta.ok || !tipo.startsWith('image/')) return null;
        const corpo = Buffer.from(await resposta.arrayBuffer());
        if (corpo.length > 5_000_000) return null;
        await mkdir(PASTA, { recursive: true });
        await writeFile(`${arquivo}.parcial`, corpo);
        await rename(`${arquivo}.parcial`, arquivo);
        return corpo;
      } catch {
        return null;
      } finally {
        baixando.delete(arquivo);
      }
    })());
  }
  return baixando.get(arquivo)!;
}
