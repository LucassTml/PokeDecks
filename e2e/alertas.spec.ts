import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { entrar, expect, test } from './apoio';

// Roda os jobs de verdade (Python dos workers) contra o Supabase local e lê o e-mail na caixa de testes.
const python = path.join(process.cwd(), '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const job = (nome: string) => execFileSync(python, ['-m', 'workers', nome], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });

interface Lista { messages: { ID: string; Subject: string }[] }

test('alerta de preço chega uma vez por e-mail, com o link da carta', async ({ page, usuario, banco }) => {
  test.skip(!existsSync(python), 'Ambiente Python dos workers (.venv) não encontrado.');
  test.setTimeout(90_000);
  await entrar(page, usuario, '/carta/pt-sv03.5-199');
  await page.getByRole('button', { name: 'Criar alerta' }).click();
  await page.getByRole('dialog').getByLabel('Preço em R$').fill('1.000.000,00');
  await page.getByRole('dialog').getByRole('button', { name: 'Criar alerta' }).click();
  await expect(page.getByText('Alerta criado.')).toBeVisible();

  const caixa = async () => (await (await fetch(`${banco.correio}/api/v1/search?query=${encodeURIComponent(`to:${usuario.email}`)}`)).json()) as Lista;
  expect(job('alertas')).toMatch(/alertas: ok .*'disparados': [1-9]/);
  job('notificar');
  await expect.poll(async () => (await caixa()).messages.length).toBe(1);
  const [aviso] = (await caixa()).messages;
  expect(aviso.Subject).toBe('PokeDecks: Charizard ex');
  const corpo = ((await (await fetch(`${banco.correio}/api/v1/message/${aviso.ID}`)).json()) as { Text: string }).Text;
  expect(corpo).toMatch(/^Charizard ex 199\/165 · 151 · Holo\r?\n/);
  expect(corpo).toContain('no seu limite de R$ 1.000.000,00 ou abaixo dele');
  expect(corpo).toMatch(/\/carta\/pt-sv03\.5-199\s*$/);

  // A condição continua valendo: o alerta não repete até deixar de valer.
  job('alertas');
  job('notificar');
  expect((await caixa()).messages).toHaveLength(1);
  const [evento] = await banco.sql<{ n: number }>('select count(*)::int as n from alert_events e join alerts a on a.id = e.alert_id where a.user_id = $1', [usuario.id]);
  expect(evento.n).toBe(1);
});
