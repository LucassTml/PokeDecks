import { CHARIZARD, entrar, expect, test } from './apoio';

test('desejo com preço-alvo, alerta criado, pausado e excluído', async ({ page, usuario }) => {
  await entrar(page, usuario, `/carta/${CHARIZARD}`);
  await page.getByRole('button', { name: 'Lista de desejos' }).click();
  await expect(page.getByText('Na sua lista de desejos.')).toBeVisible();
  await page.getByRole('button', { name: 'Criar alerta' }).click();
  await page.getByRole('dialog').getByLabel('Preço em R$').fill('1.000,00');
  await page.getByRole('dialog').getByRole('button', { name: 'Criar alerta' }).click();
  await expect(page.getByText('Alerta criado.')).toBeVisible();

  await page.goto('/desejos');
  await page.getByLabel('Preço-alvo', { exact: true }).fill('1.200,50');
  await page.getByRole('button', { name: /Salvar preço-alvo/ }).click();
  await expect(page.getByText(/Falta cair \d+% para o alvo/)).toBeVisible();
  await expect(page.getByText('Abaixo de R$ 1.000,00 · por e-mail')).toBeVisible();
  await page.getByRole('button', { name: 'Pausar alerta' }).click();
  await expect(page.getByText('Pausado')).toBeVisible();
  await page.getByRole('button', { name: 'Excluir alerta' }).click();
  await expect(page.getByText('Nenhum alerta', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Remover Charizard/ }).click();
  await expect(page.getByText('Nenhuma carta na lista')).toBeVisible();
});
