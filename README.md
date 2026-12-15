# PokeDecks

**Acesse: https://lucas-nitroan51553.tailef67b5.ts.net**

> [!NOTE]
> O site roda no meu computador de casa e chega à internet por um [Tailscale Funnel](https://tailscale.com/kb/1223/funnel), sem servidor na nuvem. Se o link não abrir, o computador provavelmente está desligado: tente de novo mais tarde. A primeira visita depois de um tempo parado pode levar alguns segundos, porque o site acorda sob demanda.

Quanto vale a sua carta de Pokémon? O PokeDecks mostra o preço em reais de cartas em português e japonês, com histórico e um selo que diz o quanto dá para confiar naquele número.

Os preços vêm da Liga Pokémon, do TCGplayer, do Cardmarket e do Yuyu-tei, convertidos pelo câmbio do Banco Central. Nenhum preço é inventado: quando não há leitura, o campo fica vazio e a página explica por quê.

| Início | Busca |
|---|---|
| ![Página inicial com as coleções novas](docs/prints/inicio.png) | ![Busca por "charizard" com preço, selo e variação de cada carta](docs/prints/buscar.png) |

| Carta | Mercado |
|---|---|
| ![Página da carta com preço da Liga, selo de confiabilidade, preço justo e histórico](docs/prints/carta.png) | ![Índices do mercado com gráfico](docs/prints/mercado.png) |

<p align="center"><img src="docs/prints/celular.png" alt="Página da carta no celular" width="280"></p>

## O que dá para fazer

- **Buscar cartas** por nome, número (`199/165`) ou coleção, com filtros de idioma, raridade, tipo e faixa de preço.
- **Escanear uma carta** com a câmera do celular: o site lê o número impresso e abre a página dela.
- **Ver o preço de cada carta**: preço na Liga, menor anúncio, preço internacional convertido, preço por estado (NM, SP...) e um **preço justo** calculado a partir de todas as fontes.
- **Saber se o preço é confiável**: o selo (Confiável, Atenção, Não confiável) considera a idade da leitura, as vendas concluídas, a dispersão dos anúncios e a concentração de vendedores, e explica os motivos.
- **Acompanhar o histórico** de preço em gráfico, de 7 dias até todo o período.
- **Comparar duas cartas** lado a lado.
- **Explorar coleções** em português e japonês, produtos lacrados, cartas por Pokémon e por ilustrador, e o calendário de lançamentos.
- **Acompanhar o mercado**: índices como o Top 100, maiores altas e quedas, e oportunidades de compra.
- **Montar a sua carteira** e ver quanto ela vale hoje e como o valor mudou, com exportação em CSV.
- **Lista de desejos e alertas** de preço, e uma página pública para mostrar a sua coleção.

## Tecnologias

Next.js 16 e TypeScript no site, Supabase (Postgres com RLS) no banco e coletores em Python que respeitam o ritmo pedido por cada fonte.

---

O PokeDecks não tem afiliação com The Pokémon Company, Nintendo, Liga Pokémon nem MYP Cards. Os preços são informativos.
