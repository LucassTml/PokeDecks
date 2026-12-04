import { expect, test, type Page } from '@playwright/test';

const CARTAS = [
  { rota: '/carta/pt-sv03.5-199', id: '206072', nome: 'charizard-ex' },
  { rota: '/carta/pt-30th-149', id: '456815', nome: 'pikachu-ex' },
] as const;
const botao = (page: Page) => page.getByRole('button', { name: 'Consultar preço no MYP Cards' });

test('consulta o produto certo depois de trocar de carta e só carrega o MYP quando pedido', async ({ page }) => {
  const pedidos: string[] = [];
  await page.route('https://mypcards.com/**', r => {
    const id = new URL(r.request().url()).pathname.split('/').pop()!;
    pedidos.push(id);
    return r.fulfill({ contentType: 'text/html', body: `<p>Produto de teste ${id}</p><script>parent.postMessage({ tipo: 'myp-widget-altura', altura: 190 }, '*')</script>` });
  });
  for (const [i, c] of CARTAS.entries()) {
    await page.goto(c.rota);
    await expect(botao(page)).toBeVisible();
    expect(pedidos).toHaveLength(i);
    await botao(page).click();
    const quadro = page.locator('iframe[title="Consulta de preço no MYP Cards"]');
    await expect(quadro.contentFrame().getByText(`Produto de teste ${c.id}`)).toBeVisible();
    await expect(quadro).toHaveCSS('height', '190px');
    await expect(page.getByRole('link', { name: 'Abrir no MYP Cards' })).toHaveAttribute('href', `https://mypcards.com/pokemon/produto/${c.id}/${c.nome}`);
  }
  expect(pedidos).toEqual(CARTAS.map(c => c.id));
});

test('mantém o link do produto quando o MYP não responde', async ({ page }) => {
  await page.route('https://mypcards.com/**', r => r.abort());
  await page.goto(CARTAS[0].rota);
  await botao(page).click();
  await expect(page.getByText('O MYP Cards está indisponível agora.', { exact: false })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('link', { name: 'Abrir no MYP Cards' })).toBeVisible();
  await page.getByRole('button', { name: 'Fechar consulta ao MYP Cards' }).click();
  await expect(botao(page)).toBeVisible();
});

test('carta sem vínculo não oferece o MYP e mostra as outras fontes', async ({ page }) => {
  await page.route('https://mypcards.com/**', r => r.abort());
  await page.goto('/carta/pt-sv03.5-001');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(botao(page)).toHaveCount(0);
  await expect(page.getByText('Liga Pokémon').first()).toBeVisible();
});
