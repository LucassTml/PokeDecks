import { expect, test, type Page } from '@playwright/test';

/** Desenha um cartão sintético (não é imagem de carta real) com o número impresso no lugar indicado. */
async function foto(page: Page, numero: string, o: { fundo: string; tinta: string; largura?: number; altura?: number; x?: number; y?: number }) {
  const dados = await page.evaluate(([numero, o]) => {
    const tela = document.createElement('canvas');
    tela.width = o.largura ?? 600;
    tela.height = o.altura ?? 825;
    const c = tela.getContext('2d')!;
    c.fillStyle = o.fundo;
    c.fillRect(0, 0, tela.width, tela.height);
    c.fillStyle = o.tinta;
    c.font = 'bold 15px Arial';
    c.fillText(numero, o.x ?? 40, o.y ?? 790);
    return tela.toDataURL('image/png').split(',')[1];
  }, [numero, o] as const);
  return { name: 'carta.png', mimeType: 'image/png', buffer: Buffer.from(dados, 'base64') };
}

test('lê o número de fotos com texto escuro, texto branco e carta no meio da imagem', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/scanner');
  const campo = page.getByLabel('Enviar foto');
  const situacao = page.getByRole('status');
  const casos = [
    { numero: '001/165', o: { fundo: '#f4f1e8', tinta: '#222' } },
    { numero: '199/165', o: { fundo: '#1d2238', tinta: '#fff' } },
    { numero: '025/165', o: { fundo: '#ddd', tinta: '#111', largura: 1200, altura: 1000, x: 420, y: 760 } },
  ];
  for (const { numero, o } of casos) {
    await campo.setInputFiles(await foto(page, numero, o));
    await expect(situacao).toHaveText(`Número lido: ${numero}`, { timeout: 40_000 });
    await expect(page.getByRole('textbox', { name: 'Número da carta' })).toHaveValue(numero);
    await expect(page.locator('main a[href^="/carta/"]').first()).toBeVisible();
  }
});

test('avisa quando a foto não tem número', async ({ page }) => {
  await page.goto('/scanner');
  await page.getByLabel('Enviar foto').setInputFiles(await foto(page, '', { fundo: '#888', tinta: '#888' }));
  await expect(page.getByRole('status')).toContainText('Não achei um número', { timeout: 60_000 });
});
