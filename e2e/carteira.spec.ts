import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { CHARIZARD, entrar, expect, test, vigiar } from './apoio';

test('comprar, vender, recusar venda sem saldo e excluir', async ({ page, usuario }) => {
  const conferir = vigiar(page);
  await entrar(page, usuario, `/carta/${CHARIZARD}`);
  await page.getByRole('button', { name: 'Adicionar à carteira' }).click();
  const dialogo = page.getByRole('dialog');
  await dialogo.getByLabel('Quantidade').fill('2');
  await dialogo.getByLabel('Preço pago (unidade)').fill('1.500,00');
  await dialogo.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Adicionada à carteira.')).toBeVisible();

  await page.goto('/carteira');
  await expect(page.getByTestId('patrimonio')).toContainText('R$');
  await expect(page.getByText('R$ 3.000,00').first()).toBeVisible();
  await page.getByRole('button', { name: /Vender: Charizard/ }).click();
  await page.getByRole('dialog').getByLabel('Preço de venda (unidade)').fill('2.000,00');
  await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Resumo' })).toContainText('+R$ 500,00');

  await page.getByRole('button', { name: /Vender: Charizard/ }).click();
  await page.getByRole('dialog').getByLabel('Quantidade').fill('5');
  await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('saldo');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();

  await page.getByRole('tab', { name: 'Lançamentos' }).click();
  await page.getByRole('button', { name: /Excluir compra/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('saldo');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: /Excluir venda/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
  await expect(page.getByRole('button', { name: /Excluir venda/ })).toHaveCount(0);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(r.violations.map(v => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`)).toEqual([]);
  conferir();
});

test('adicionar pela busca da carteira com carta graduada', async ({ page, usuario }) => {
  await entrar(page, usuario);
  await page.getByRole('button', { name: 'Adicionar carta' }).click();
  await page.getByRole('combobox', { name: 'Buscar carta para adicionar' }).fill('charizard ex 199/165');
  await page.getByRole('option').filter({ hasText: '199/165' }).first().click();
  const d = page.getByRole('dialog', { name: 'Adicionar à carteira' });
  await d.getByLabel('Preço pago (unidade)').fill('900');
  await d.getByLabel('Carta graduada').check();
  await d.getByLabel('Empresa').fill('PSA');
  await d.getByLabel('Nota', { exact: true }).fill('10');
  await d.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('PSA 10').first()).toBeVisible();
  await expect(page.getByText('Graduada', { exact: true })).toBeVisible();
});

test('exportar e importar CSV sem duplicar', async ({ page, usuario, banco }) => {
  await banco.sql("insert into transactions (id, user_id, variant_id, kind, quantity, unit_brl, day, condition, notes) values (gen_random_uuid(), $1, 'pt:sv03.5-199|holo', 'buy', 3, 1234.56, '2026-01-10', 'NM', '=1+1')", [usuario.id]);
  await entrar(page, usuario);
  const [arquivo] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar CSV' }).click()]);
  const texto = await readFile((await arquivo.path())!, 'utf8');
  expect(texto).toContain('Charizard');
  expect(texto).not.toMatch(/[;,]"?=1\+1/);

  await page.getByLabel('Arquivo CSV').setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from(texto) });
  await expect(page.getByRole('dialog')).toContainText('0 lançamentos novos, 1 já existem');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();

  const novo = 'tipo;carta;colecao;numero;idioma;condicao;quantidade;preco;data\nCompra;Charizard ex;151;199;Português;NM;1;1.000,50;05/02/2026\nCompra;Carta que não existe;151;9999;Português;NM;1;1,00;05/02/2026\n';
  await page.getByLabel('Arquivo CSV').setInputFiles({ name: 'b.csv', mimeType: 'text/csv', buffer: Buffer.from(novo) });
  await expect(page.getByRole('dialog')).toContainText('1 lançamentos novos');
  await expect(page.getByRole('dialog')).toContainText('1 linhas com problema');
  await page.getByRole('dialog').getByRole('button', { name: 'Importar 1' }).click();
  await expect(page.getByText('1 lançamentos importados.')).toBeVisible();
  const [{ n }] = await banco.sql<{ n: string }>('select count(*) as n from transactions where user_id = $1', [usuario.id]);
  expect(Number(n)).toBe(2);
});

test('a carteira de uma pessoa não aparece para outra', async ({ page, banco }) => {
  const [ana, beto] = [await banco.criarUsuario(), await banco.criarUsuario()];
  await banco.sql("insert into transactions (id, user_id, variant_id, kind, quantity, unit_brl, day, condition) values (gen_random_uuid(), $1, 'pt:sv03.5-199|holo', 'buy', 1, 10, '2026-01-10', 'NM')", [ana.id]);
  await entrar(page, beto);
  await expect(page.getByText('Sua carteira está vazia')).toBeVisible();
});

test('marcar cartas na coleção mostra o progresso', async ({ page, usuario }) => {
  await entrar(page, usuario, '/colecao/pt:sv03.5');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('151');
  await expect(page.getByText(/Progresso|Completar/).first()).toBeVisible();
});
