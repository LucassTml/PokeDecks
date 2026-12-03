import { CHARIZARD, entrar, expect, semRolagemLateral, test } from './apoio';

const PAGINAS = ['/', '/colecoes', '/colecao/pt%3Asv03.5', `/carta/${encodeURIComponent(CHARIZARD)}`, '/buscar?q=pikachu', '/mercado', '/calendario', '/comparar', '/fontes', '/conta', '/scanner', '/pokemon/6'];

for (const tema of ['light', 'dark'] as const) test(`375 px sem rolagem lateral (${tema === 'light' ? 'claro' : 'escuro'})`, async ({ page }) => {
  await page.addInitScript(t => localStorage.setItem('pokedecks.tema', t), tema);
  for (const caminho of PAGINAS) {
    await page.goto(caminho);
    await page.waitForLoadState('networkidle');
    await test.step(caminho, () => semRolagemLateral(page));
  }
});

test('carteira, desejos e admin no celular', async ({ page, banco }) => {
  const u = await banco.criarUsuario(true);
  await banco.sql("insert into transactions (id, user_id, variant_id, kind, quantity, unit_brl, day, condition) values (gen_random_uuid(), $1, 'pt:sv03.5-199|holo', 'buy', 1, 10, '2026-01-10', 'NM')", [u.id]);
  await banco.sql("insert into watchlist (user_id, variant_id, target_brl) values ($1, 'pt:sv03.5-199|holo', 100)", [u.id]);
  await entrar(page, u);
  await expect(page.getByTestId('patrimonio')).toBeVisible();
  await semRolagemLateral(page);
  await page.getByRole('tab', { name: 'Lançamentos' }).click();
  await semRolagemLateral(page);
  for (const rota of ['/desejos', '/admin', '/conta']) {
    await page.goto(rota);
    await page.waitForLoadState('networkidle');
    await test.step(rota, () => semRolagemLateral(page));
  }
});

test('navegação inferior e menu levam às páginas', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Atalhos' }).getByRole('link', { name: 'Mercado' }).click();
  await expect(page).toHaveURL(/\/mercado/);
  await page.getByRole('button', { name: 'Abrir menu' }).click();
  await page.locator('#menu').getByRole('link', { name: 'Comparar' }).click();
  await expect(page).toHaveURL(/\/comparar/);
});
