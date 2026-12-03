import { randomBytes, randomUUID } from 'node:crypto';
import { entrar, expect, test } from './apoio';

test('criar conta, sair e entrar com senha errada e certa', async ({ page, banco }) => {
  const email = `e2e-${randomUUID().slice(0, 8)}@exemplo.test`, senha = randomBytes(18).toString('base64url');
  await page.goto('/conta');
  await page.getByRole('button', { name: 'Criar conta' }).last().click();
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(senha);
  await page.getByRole('main').getByRole('button', { name: 'Criar conta', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Minha conta' })).toBeVisible();
  await page.getByRole('button', { name: 'Sair' }).click();
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill('senha-errada-123');
  await page.getByRole('main').getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByText('E-mail ou senha incorretos.')).toBeVisible();
  await page.getByLabel('Senha').fill(senha);
  await page.getByRole('main').getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Minha conta' })).toBeVisible();
  await banco.sql('delete from auth.users where email = $1', [email]);
});

test('entrar com código recebido por e-mail', async ({ page, usuario, banco }) => {
  await page.goto('/conta');
  await page.getByRole('button', { name: 'Receber código por e-mail' }).click();
  await page.getByLabel('E-mail').fill(usuario.email);
  await page.getByRole('button', { name: 'Enviar código' }).click();
  await expect(page.getByLabel('Código recebido')).toBeVisible();
  let codigo = '';
  await expect.poll(async () => {
    const lista = await (await fetch(`${banco.correio}/api/v1/search?query=${encodeURIComponent(`to:${usuario.email}`)}`)).json();
    if (!lista.messages?.length) return '';
    const carta = await (await fetch(`${banco.correio}/api/v1/message/${lista.messages[0].ID}`)).json();
    codigo = /\b(\d{6})\b/.exec(carta.Text)?.[1] ?? '';
    return codigo;
  }).toMatch(/^\d{6}$/);
  await page.getByLabel('Código recebido').fill(codigo);
  await page.getByRole('main').getByRole('button', { name: 'Digite o código' }).click();
  await expect(page.getByRole('heading', { name: 'Minha conta' })).toBeVisible();
});

test('o retorno do login só aceita caminho interno', async ({ page, usuario }) => {
  await page.goto('/conta?voltar=//exemplo.test/roubo');
  await page.getByLabel('E-mail').fill(usuario.email);
  await page.getByLabel('Senha').fill(usuario.senha);
  await page.getByRole('main').getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL('**/carteira');
});

test('perfil público mostra cartas sem valores e some quando fica privado', async ({ page, browser, usuario, banco }) => {
  const slug = `e2e-${randomUUID().slice(0, 8)}`;
  await banco.sql("insert into transactions (id, user_id, variant_id, kind, quantity, unit_brl, day, condition, notes) values (gen_random_uuid(), $1, 'pt:sv03.5-199|holo', 'buy', 1, 1234.56, '2026-01-10', 'NM', 'nota secreta')", [usuario.id]);
  await entrar(page, usuario, '/conta');
  await page.getByLabel('Nome exibido').fill('Pessoa de teste');
  await page.getByLabel('Endereço do perfil').fill(slug);
  await page.getByLabel('Deixar meu perfil público').check();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Alterações salvas.')).toBeVisible();

  const anonimo = await browser.newContext();
  const outra = await anonimo.newPage();
  await outra.goto(new URL(`/perfil/${slug}`, page.url()).href);
  await expect(outra.getByRole('heading', { name: /Pessoa de teste/ })).toBeVisible();
  await expect(outra.getByText('Charizard').first()).toBeVisible();
  const html = await outra.content();
  for (const segredo of ['1.234,56', '1234.56', 'nota secreta', usuario.email, usuario.id]) expect(html).not.toContain(segredo);

  await page.getByLabel('Deixar meu perfil público').uncheck();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Alterações salvas.')).toBeVisible();
  await outra.reload();
  await expect(outra.getByRole('heading', { name: /não encontrad/i })).toBeVisible();
  expect(await outra.content()).not.toContain('Charizard');
  await anonimo.close();
});
