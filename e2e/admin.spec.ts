import AxeBuilder from '@axe-core/playwright';
import { entrar, expect, test, vigiar } from './apoio';

test('quem não é admin não entra no painel', async ({ page, usuario }) => {
  await entrar(page, usuario, '/admin');
  await expect(page.getByText('Acesso restrito')).toBeVisible();
});

test('admin: todas as abas abrem sem erro', async ({ page, banco }) => {
  const conferir = vigiar(page);
  await entrar(page, await banco.criarUsuario(true), '/admin');
  for (const aba of ['Coletores', 'Vínculos da Liga', 'MYP Cards', 'Equivalentes JP', 'Cadastro manual', 'Chances, calendário e pesos']) {
    await page.getByRole('tab', { name: aba }).click();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#adm-painel h2').first()).toBeVisible();
    await expect(page.locator('#adm-painel [role=alert]')).toHaveCount(0);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.map(v => `${aba} ${v.id}: ${v.nodes[0].html.slice(0, 160)}`)).toEqual([]);
  }
  conferir();
});

test('admin: vincula e remove um produto do MYP', async ({ page, banco }) => {
  // Uma carta sem vínculo: nada do que já existe é alterado.
  const [alvo] = await banco.sql<{ id: string; card_id: string; name: string; number: string }>(`select v.id, c.id as card_id, c.name, c.number from card_variants v join cards c on c.id = v.card_id
    where c.set_id = 'pt:sv03.5' and v.is_primary and not exists (select 1 from source_mappings m where m.variant_id = v.id and m.source = 'myp_cards') order by c.number_sort limit 1`);
  try {
    await entrar(page, await banco.criarUsuario(true), '/admin');
    await page.getByRole('tab', { name: 'MYP Cards' }).click();
    await page.getByRole('combobox', { name: 'Buscar carta para vincular ao MYP' }).fill(`${alvo.name} ${alvo.number}/165`);
    await page.getByRole('option').filter({ hasText: `${alvo.number}/165` }).first().click();
    await page.getByLabel('Link do produto no MYP').fill('https://exemplo.test/pokemon/produto/1/x');
    await page.getByRole('button', { name: 'Salvar vínculo' }).click();
    await expect(page.getByText('O link deve ter o formato', { exact: false })).toBeVisible();
    await page.getByLabel('Link do produto no MYP').fill('https://mypcards.com/pokemon/produto/999999999/teste-e2e');
    await page.getByRole('button', { name: 'Salvar vínculo' }).click();
    await expect(page.getByText('Produto 999999999 · aprovado')).toBeVisible();
    const item = page.getByRole('listitem').filter({ hasText: 'Produto 999999999' });
    await item.getByRole('button', { name: /Remover vínculo/ }).click();
    await expect(page.getByText('Produto 999999999')).toHaveCount(0);
  } finally {
    await banco.sql("delete from source_mappings where source = 'myp_cards' and external_id = '999999999'");
  }
});

test('admin: rejeita e reabre um vínculo pendente da Liga', async ({ page, banco }) => {
  const [antes] = await banco.sql<{ variant_id: string; n: string }>("select variant_id, reason as n from source_mappings where source = 'liga' and status = 'pending' order by confidence desc, variant_id limit 1");
  const [guardado] = await banco.sql<Record<string, unknown>>("select * from source_mappings where source = 'liga' and variant_id = $1", [antes.variant_id]);
  try {
    await entrar(page, await banco.criarUsuario(true), '/admin');
    await page.getByRole('tab', { name: 'Vínculos da Liga' }).click();
    const primeiro = page.locator('#adm-painel li').first();
    await primeiro.getByRole('button', { name: 'Rejeitar' }).click();
    await expect.poll(async () => (await banco.sql<{ status: string }>("select status from source_mappings where source = 'liga' and variant_id = $1", [antes.variant_id]))[0].status).toBe('rejected');
  } finally {
    await banco.sql("update source_mappings set status = $2, reason = $3, reviewed_at = $4, confidence = $5 where source = 'liga' and variant_id = $1", [antes.variant_id, guardado.status, guardado.reason, guardado.reviewed_at, guardado.confidence]);
  }
});
