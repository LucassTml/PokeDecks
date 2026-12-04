import { entrar, expect, test } from './apoio';

test('comprar sem login convida a entrar e mostra as coleções novas com a curva', async ({ page }) => {
  await page.goto('/comprar');
  await expect(page.getByRole('heading', { level: 1, name: 'O que comprar' })).toBeVisible();
  await expect(page.getByText('Entre para ver suas cartas')).toBeVisible();
  const novas = page.locator('section[aria-labelledby="t-novas"]');
  await expect(novas.getByText(/Lançada em \d{2}\/\d{2}\/\d{4}/).first()).toBeVisible();
  await expect(novas.getByText(/Espere: −\d+%|Perto do patamar/).first()).toBeVisible();
});

test('carta da lista de desejos aparece com a situação e o aviso no preço bom', async ({ page, usuario, banco }) => {
  await banco.sql('insert into watchlist (user_id, variant_id) select $1, variant_id from buy_guides where good_brl is not null order by variant_id limit 1', [usuario.id]);
  await entrar(page, usuario, '/comprar');
  const lista = page.locator('section[aria-labelledby="t-meus"]');
  await expect(lista.getByText(/Preço bom agora|Perto do preço bom|Acima do preço bom/)).toBeVisible();
  await expect(lista.getByText(/^Referência: /)).toBeVisible();
  await lista.getByRole('button', { name: 'Avisar no preço bom' }).click();
  await expect(page.getByRole('dialog').getByLabel('Preço em R$')).not.toHaveValue('');
});
