import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { Client } from 'pg';
import { expect, test as base, type Page } from '@playwright/test';

/** Chaves do Supabase local, lidas na hora e nunca gravadas em arquivo. Recusa qualquer endereço que não seja desta máquina. */
function chaves() {
  const saida = execFileSync('npx', ['supabase', 'status', '-o', 'env', '--workdir', 'db'], { encoding: 'utf8', shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'ignore'] });
  const v = Object.fromEntries([...saida.matchAll(/^([A-Z_]+)="?([^"\r\n]*)"?/gm)].map(m => [m[1], m[2]]));
  if (!/^(127\.0\.0\.1|localhost)$/.test(new URL(v.API_URL).hostname)) throw new Error('Os testes só rodam contra o Supabase local.');
  return v;
}

export interface Usuario { id: string; email: string; senha: string }
export interface Banco { sql: <T>(texto: string, valores?: unknown[]) => Promise<T[]>; correio: string; criarUsuario: (admin?: boolean) => Promise<Usuario> }

export const test = base.extend<{ usuario: Usuario }, { banco: Banco }>({
  banco: [async ({}, usar) => {
    const v = chaves();
    const api = createClient(v.API_URL, v.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const conexao = new Client({ connectionString: v.DB_URL });
    await conexao.connect();
    const criados: string[] = [];
    await usar({
      sql: async (texto, valores) => (await conexao.query(texto, valores)).rows,
      correio: v.MAILPIT_URL ?? 'http://127.0.0.1:54324',
      criarUsuario: async (admin = false) => {
        const u = { email: `e2e-${randomUUID().slice(0, 8)}@exemplo.test`, senha: randomBytes(18).toString('base64url') };
        const { data, error } = await api.auth.admin.createUser({ email: u.email, password: u.senha, email_confirm: true });
        if (error) throw error;
        criados.push(data.user.id);
        if (admin) await conexao.query('insert into admin_users (user_id) values ($1)', [data.user.id]);
        return { id: data.user.id, ...u };
      },
    });
    for (const id of criados) await api.auth.admin.deleteUser(id);
    await conexao.end();
  }, { scope: 'worker' }],
  usuario: async ({ banco }, usar) => { await usar(await banco.criarUsuario()); },
});

export async function entrar(page: Page, u: Usuario, voltar = '/carteira') {
  await page.goto(`/conta?voltar=${encodeURIComponent(voltar)}`);
  await page.getByLabel('E-mail').fill(u.email);
  await page.getByLabel('Senha').fill(u.senha);
  await page.getByRole('main').getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL(`**${voltar}`);
}

/** Falha se a página registrar erro de JavaScript. */
export function vigiar(page: Page) {
  const erros: string[] = [];
  page.on('pageerror', e => erros.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) erros.push(m.text()); });
  return () => expect(erros).toEqual([]);
}

export async function semRolagemLateral(page: Page) {
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra).toBeLessThanOrEqual(0);
}

export const CHARIZARD = 'pt:sv03.5-199';
export { expect };
