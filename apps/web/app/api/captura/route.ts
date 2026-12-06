import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

// Página da Liga aberta no navegador de quem usa o PokeDecks e mandada pelo botão "Capturar para o PokeDecks".
// Nenhuma consulta à Liga sai daqui: o worker lê a página recebida com o mesmo leitor da fila. Só administradores.
const Pedido = z.object({ url: z.string().url().max(2000), html: z.string().min(1000).max(6_000_000) });
const RAIZ = process.cwd();
const LIGA = /^https:\/\/www\.ligapokemon\.com\.br\/\?/;

async function ambiente(): Promise<NodeJS.ProcessEnv> {
  // O DATABASE_URL dos workers fica no .env da raiz, que o site não carrega.
  const texto = await readFile(path.join(RAIZ, '.env'), 'utf8').catch(() => '');
  const extra = Object.fromEntries(texto.split('\n').map(l => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)).filter(m => m !== null).map(m => [m![1], m![2].replace(/^['"]|['"]$/g, '')]));
  return { ...process.env, ...extra, PYTHONUTF8: '1' };
}

async function eAdmin(pedido: Request): Promise<boolean> {
  const token = pedido.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return false;
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false },
  });
  const { data } = await db.rpc('is_admin');
  return data === true;
}

export async function POST(pedido: Request) {
  if (!(await eAdmin(pedido))) return Response.json({ erro: 'Entre no PokeDecks com uma conta de administrador para capturar páginas.' }, { status: 403 });
  const corpo = Pedido.safeParse(await pedido.json().catch(() => null));
  if (!corpo.success || !LIGA.test(corpo.data.url)) return Response.json({ erro: 'A página precisa ser da Liga Pokémon.' }, { status: 400 });
  const pasta = await mkdtemp(path.join(tmpdir(), 'pokedecks-captura-'));
  try {
    const arquivo = path.join(pasta, 'pagina.html');
    await writeFile(arquivo, corpo.data.html);
    const env = await ambiente();
    // O worker termina com código 1 quando a página não confere; a mensagem dele vai para a tela do mesmo jeito.
    const saida = await new Promise<string>((ok, falha) => execFile(
      path.join(RAIZ, '.venv/bin/python'), ['-m', 'workers', 'liga-capturar', '--arquivo', arquivo, '--url', corpo.data.url],
      { cwd: RAIZ, env, timeout: 90_000, maxBuffer: 2_000_000 },
      (erro, stdout, stderr) => (erro && !stdout ? falha(new Error(stderr || erro.message)) : ok(stdout))));
    const linha = saida.split('\n').find(l => l.startsWith('RESULTADO '));
    if (!linha) {
      const motivo = saida.split('\n').find(l => l.startsWith('liga-capturar: falhou'))?.replace('liga-capturar: falhou. ', '');
      return Response.json({ erro: motivo || 'A página não pôde ser lida.' }, { status: 422 });
    }
    return Response.json(JSON.parse(linha.slice('RESULTADO '.length)));
  } catch {
    return Response.json({ erro: 'O leitor de páginas não respondeu.' }, { status: 500 });
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}
