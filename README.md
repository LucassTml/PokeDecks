# PokeDecks

**Acesse: https://lucas-nitroan51553.tailef67b5.ts.net**

> [!NOTE]
> O site roda no meu computador de casa e chega à internet por um [Tailscale Funnel](https://tailscale.com/kb/1223/funnel), sem servidor na nuvem. Se o link não abrir, o computador provavelmente está desligado: tente de novo mais tarde. A primeira visita depois de um tempo parado pode levar alguns segundos, porque o site acorda sob demanda.

O PokeDecks responde a uma pergunta simples: **quanto vale a sua carta de Pokémon?** Ele reúne preços de cartas em português e japonês, converte tudo para reais e mostra o histórico de cada uma, junto com um selo que diz o quanto dá para confiar naquele número.

Os preços vêm da Liga Pokémon, do TCGplayer, do Cardmarket e do Yuyu-tei, e o câmbio é o PTAX do Banco Central. Nenhum preço é inventado: quando uma fonte não tem leitura, o campo fica vazio e a página explica o motivo.

| | |
|---|---|
| ![Página inicial com as coleções novas](docs/prints/inicio.png) | ![Busca por "charizard" com preço, selo e variação de cada carta](docs/prints/buscar.png) |
| ![Página da carta com preço da Liga, selo de confiabilidade, preço justo e histórico](docs/prints/carta.png) | ![Índices do mercado com gráfico](docs/prints/mercado.png) |

## Funcionalidades

### Busca e scanner
A busca aceita nome, número impresso (`199/165`) ou coleção, e pode ser filtrada por idioma, raridade, tipo e faixa de preço. No celular, o scanner lê o número da carta pela câmera e abre a página dela direto.

### Página da carta
Cada carta mostra o preço pedido na Liga, o menor anúncio, o preço internacional convertido para reais e o preço por estado de conservação (NM, SP...). A partir de todas as fontes, o site calcula um **preço justo**, uma referência que não depende de um único anúncio. O gráfico de histórico vai de 7 dias até todo o período registrado.

### Selo de confiabilidade
Preço de carta pode enganar: um anúncio solitário ou uma leitura antiga não dizem muito. O selo (**Confiável**, **Atenção** ou **Não confiável**) avalia a idade da leitura, as vendas concluídas, a dispersão dos anúncios e a concentração de vendedores, e lista os motivos da nota. O cálculo é feito por regras e estatística, sem IA.

### Coleções, lacrados e calendário
Todas as coleções em português e japonês, com o valor total de cada uma, produtos lacrados, cartas agrupadas por Pokémon e por ilustrador, e um calendário de lançamentos.

### Mercado
Índices como o Top 100 acompanham o mercado ao longo do tempo. A página também mostra as maiores altas e quedas da semana e oportunidades de compra. É possível comparar duas cartas lado a lado.

### Carteira, desejos e alertas
Com uma conta, você registra as cartas que tem e vê quanto a coleção vale hoje e como o valor mudou, com importação e exportação em CSV. A lista de desejos acompanha as cartas que você quer, e os alertas avisam quando o preço chega onde você quer. A coleção também pode virar uma página pública para mostrar a outras pessoas.

## No celular

O site foi pensado para o celular, com navegação pela barra inferior.

| | | |
|---|---|---|
| ![Página inicial no celular](docs/prints/celular-inicio.png) | ![Busca por "pikachu" no celular](docs/prints/celular-busca.png) | ![Página da carta no celular](docs/prints/celular-carta.png) |

## Como funciona

- **Site:** Next.js 16 com TypeScript e Tailwind. As páginas são geradas no servidor e atualizadas aos poucos, então abrem rápido mesmo com muitos dados.
- **Banco:** Supabase (Postgres). Cada tabela tem regras de acesso (RLS): dados de carteira, desejos e alertas só são vistos pelo próprio dono.
- **Coletores:** workers em Python buscam os preços de cada fonte no ritmo que ela pede (o `robots.txt` da Liga, por exemplo), guardam as respostas brutas e calculam selo, preço justo e índices.
- **Leitura sob demanda:** ao abrir uma carta sem leitura recente, ela entra numa fila e é atualizada assim que possível, com limite por pessoa.

---

O PokeDecks não tem afiliação com The Pokémon Company, Nintendo, Liga Pokémon nem MYP Cards. Os preços são informativos.
