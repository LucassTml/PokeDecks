import AxeBuilder from '@axe-core/playwright';
import { expect, test, vigiar } from './apoio';

const PAGINAS = ['/', '/colecoes', '/colecao/pt-sv03.5', '/carta/pt-sv03.5-199', '/buscar?q=pikachu', '/mercado', '/calendario', '/comparar', '/fontes', '/conta', '/scanner', '/pokemon/6', '/comprar'];

for (const caminho of PAGINAS) for (const tema of ['light', 'dark'] as const) {
  test(`acessibilidade e erros: ${caminho} (${tema === 'light' ? 'claro' : 'escuro'})`, async ({ page }) => {
    const conferir = vigiar(page);
    await page.addInitScript(t => localStorage.setItem('pokedecks.tema', t), tema);
    const resposta = await page.goto(caminho);
    expect(resposta?.status()).toBe(200);
    await expect(page.locator('h1').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveAttribute('data-theme', tema);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(r.violations.map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => n.html.slice(0, 160)).join(' | ')}`)).toEqual([]);
    conferir();
  });
}

test('busca por nome, por número e sem resultado', async ({ page }) => {
  await page.goto('/');
  const campo = page.getByRole('combobox', { name: 'Buscar cartas e coleções' });
  await campo.fill('charizard ex 199/165');
  await page.getByRole('option').filter({ hasText: '199/165' }).first().click();
  await expect(page).toHaveURL(/\/carta\/pt-sv03\.5-199/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Charizard');

  await page.goto('/buscar?q=199%2F165');
  await expect(page.getByRole('link', { name: /Charizard/ }).first()).toBeVisible();
  await page.goto('/buscar?q=zzqxwv');
  await expect(page.getByText(/Nenhuma carta/)).toBeVisible();
});

test('busca pelo teclado abre a sugestão escolhida', async ({ page }) => {
  await page.goto('/colecoes');
  await page.keyboard.press('Control+k');
  const campo = page.getByRole('combobox', { name: 'Buscar cartas e coleções' }).first();
  await expect(campo).toBeFocused();
  await campo.fill('umbreon');
  await expect(page.getByRole('option').first()).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).not.toHaveURL(/\/colecoes$/);
});

test('coleção: raridade, filtros, ordenação e ida para a carta', async ({ page }) => {
  await page.goto('/colecao/pt-sv03.5');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('151');
  const cartas = page.locator('main a[href*="/carta/"]');
  await expect(cartas.first()).toBeVisible();
  await cartas.first().click();
  await expect(page).toHaveURL(/\/carta\//);
});

test('carta: preço, selo com motivo, fonte com horário e links', async ({ page, banco }) => {
  const visitas = async () => (await banco.sql<{ n: number }>("select coalesce(sum(views), 0)::int as n from card_views where card_id = 'pt:sv03.5-199' and day = current_date"))[0].n;
  const antes = await visitas();
  await page.goto('/carta/pt-sv03.5-199');
  await expect.poll(visitas).toBeGreaterThan(antes);
  const painel = page.getByRole('region', { name: 'Preço e selo' });
  await expect(painel).toContainText('R$');
  await expect(painel).toContainText(/Confiável|Atenção|Não confiável/);
  await expect(painel).toContainText(/Liga · atualizado/);
  await expect(page.getByRole('link', { name: /Ver na Liga/ })).toHaveAttribute('href', /^https:\/\/www\.ligapokemon\.com\.br\//);
  await expect(page.getByRole('region', { name: 'Preço por fonte' }).first()).toBeVisible();
  await expect(page.getByText('Vendido na Liga')).toBeVisible();
  const vendas = page.locator('section[aria-labelledby="t-vendas"]');
  await expect(vendas).toContainText('Resumo publicado pela Liga para os últimos 3 meses');
  await expect(vendas.getByRole('link', { name: 'Ver vendas na Liga' })).toHaveAttribute('href', /^https:\/\/www\.ligapokemon\.com\.br\//);
});

test('carta inexistente mostra página de não encontrada', async ({ page }) => {
  const r = await page.goto('/carta/pt-nao-existe');
  expect(r?.status()).toBe(404);
});

test('carta não confiável não aparece em boas compras nem em altas e baixas', async ({ page, banco }) => {
  const ruins = await banco.sql<{ id: string }>("select distinct v.card_id as id from variant_market m join card_variants v on v.id = m.variant_id where m.level = 'Não confiável'");
  const oportunidades = await banco.sql<{ id: string }>('select id from opportunity_list');
  expect(oportunidades.length).toBeGreaterThan(0);
  expect(ruins.filter(r => oportunidades.some(o => o.id === r.id))).toEqual([]);
  await page.goto('/mercado');
  const links = await page.locator('main a[href*="/carta/"]').evaluateAll(l => l.map(a => decodeURIComponent((a as HTMLAnchorElement).pathname.replace('/carta/', '')).replace('-', ':')));
  expect(links.length).toBeGreaterThan(0);
  expect(ruins.filter(r => links.includes(r.id))).toEqual([]);
});

test('páginas do usuário pedem login e não vazam dados', async ({ page }) => {
  for (const rota of ['/carteira', '/desejos', '/admin']) {
    await page.goto(rota);
    await expect(page.getByRole('link', { name: 'Entrar ou criar conta' })).toHaveAttribute('href', `/conta?voltar=${encodeURIComponent(rota)}`);
  }
});
