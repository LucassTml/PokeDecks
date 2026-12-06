import type { Page } from '@playwright/test';
import { entrar, expect, test } from './apoio';

// A Liga e o MYP são simulados: nenhuma requisição sai para os sites de verdade.
const BUSCA_LIGA = 'https://www.ligapokemon.com.br/?view=cards%2Fsearch&card=teste+sem+produtos';
const PRODUTO_MYP = 'https://mypcards.com/pokemon/produto/999001/carta-de-teste';
const pagina = (titulo: string) => `<!doctype html><html><head><title>${titulo}</title></head><body><main>${'<p>conteúdo</p>'.repeat(120)}</main></body></html>`;

async function clicarNoBotao(page: Page, origem: string) {
  // O mesmo código que o botão da barra de favoritos roda, gerado pela página /capturar.
  await page.goto('/capturar');
  const codigo = await page.getByRole('link', { name: 'Capturar para o PokeDecks' }).getAttribute('href');
  expect(codigo).toMatch(/^javascript:/);
  await page.goto(origem);
  const janela = page.waitForEvent('popup');
  await page.evaluate(js => new Function(js)(), decodeURIComponent(codigo!.slice('javascript:'.length)));
  return janela;
}

test.beforeEach(async ({ page }) => {
  await page.route('https://www.ligapokemon.com.br/**', r => r.fulfill({ contentType: 'text/html', body: pagina('Busca - LigaPokemon') }));
  await page.route('https://mypcards.com/**', r => r.fulfill({ contentType: 'text/html', body: pagina('Carta de Teste (001/165) - MYP Cards') }));
});

test('sem conta de administrador, a janela de captura pede para entrar', async ({ page, usuario }) => {
  await entrar(page, usuario, '/capturar');
  const janela = await clicarNoBotao(page, BUSCA_LIGA);
  await expect(janela.getByText('Entre no PokeDecks com a conta de administrador')).toBeVisible();
});

test('admin: a página da Liga chega ao leitor e a resposta aparece na janela', async ({ page, banco }) => {
  await entrar(page, await banco.criarUsuario(true), '/capturar');
  const janela = await clicarNoBotao(page, BUSCA_LIGA);
  // Busca sem produtos: o leitor roda de ponta a ponta e não grava nada.
  await expect(janela.getByText('Nenhum lacrado de coleção conhecida nesta página.')).toBeVisible({ timeout: 30_000 });
});

test('admin: produto do MYP é vinculado à carta escolhida', async ({ page, banco }) => {
  const [alvo] = await banco.sql<{ id: string; name: string; number: string }>(`select v.id, c.name, c.number from card_variants v join cards c on c.id = v.card_id
    where c.set_id = 'pt:sv03.5' and v.is_primary and not exists (select 1 from source_mappings m where m.variant_id = v.id and m.source = 'myp_cards') order by c.number_sort limit 1`);
  try {
    await entrar(page, await banco.criarUsuario(true), '/capturar');
    const janela = await clicarNoBotao(page, PRODUTO_MYP);
    await expect(janela.getByRole('heading', { name: 'Vincular produto do MYP' })).toBeVisible();
    await janela.getByRole('combobox', { name: 'Qual carta do PokeDecks é este produto?' }).fill(`${alvo.name} ${alvo.number}/165`);
    await janela.getByRole('option').first().click();
    await janela.getByRole('button', { name: 'Vincular' }).click();
    await expect(janela.getByText('Produto 999001 do MYP vinculado.')).toBeVisible();
    const [vinculo] = await banco.sql<{ external_id: string; url: string; status: string }>(`select external_id, url, status from source_mappings where variant_id = $1 and source = 'myp_cards'`, [alvo.id]);
    expect(vinculo).toEqual({ external_id: '999001', url: PRODUTO_MYP, status: 'approved' });
  } finally {
    await banco.sql(`delete from source_mappings where variant_id = $1 and source = 'myp_cards'`, [alvo.id]);
  }
});
