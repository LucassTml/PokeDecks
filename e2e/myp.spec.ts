import { expect, test, type Page } from "@playwright/test";

const embedScript = "https://mypcards.com/js/embed.js";
const cases = [
  { catalog: "pt:sv03.5-199", id: "206072", slug: "charizard-ex" },
  { catalog: "pt:30th-149", id: "456815", slug: "pikachu-ex" },
] as const;

async function visitCard(page: Page, catalog: string) {
  await page.goto(`/carta/${encodeURIComponent(catalog)}`);
  return page.getByRole("button", { name: "Consultar preço no MYP Cards" });
}

test("consulta o produto correto após trocar de carta e só carrega o MYP por solicitação", async ({ page }) => {
  const requestedProducts: string[] = [];
  await page.route(embedScript, route => route.fulfill({
    contentType: "application/javascript",
    body: `const marker = document.querySelector('[data-myp-carta]');
      const product = document.createElement('iframe');
      product.src = 'https://mypcards.com/embed/carta/' + marker.dataset.mypCarta;
      marker.appendChild(product);`,
  }));
  await page.route("https://mypcards.com/embed/carta/*", route => {
    const id = new URL(route.request().url()).pathname.split("/").pop()!;
    requestedProducts.push(id);
    return route.fulfill({ contentType: "text/html", body: `<p>Produto de teste ${id}</p>` });
  });

  for (const [index, card] of cases.entries()) {
    const open = await visitCard(page, card.catalog);
    await expect(open).toBeVisible();
    expect(requestedProducts).toHaveLength(index);
    await open.click();
    const container = page.locator('iframe[title="Consulta de preço no MYP Cards"]');
    await expect(container).toHaveAttribute("sandbox", /^allow-scripts allow-popups allow-popups-to-escape-sandbox$/);
    const widget = container.contentFrame().frameLocator("iframe");
    await expect(widget.getByText(`Produto de teste ${card.id}`)).toBeVisible();
    await expect(page.getByRole("link", { name: "Abrir no MYP Cards" })).toHaveAttribute(
      "href", `https://mypcards.com/pokemon/produto/${card.id}/${card.slug}`,
    );
  }
  expect(requestedProducts).toEqual(cases.map(card => card.id));
});

test("conserva o link do produto quando o carregamento do script falha", async ({ page }) => {
  await page.route(embedScript, route => route.abort());
  const open = await visitCard(page, cases[0].catalog);
  await open.click();
  const frame = page.frameLocator('iframe[title="Consulta de preço no MYP Cards"]');
  await expect(frame.getByText("O MYP Cards está indisponível agora.", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Abrir no MYP Cards" })).toBeVisible();
  await page.getByRole("button", { name: "Fechar consulta ao MYP Cards" }).click();
  await expect(open).toBeVisible();
});
