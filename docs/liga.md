# Liga Pokémon

## Acesso

Na primeira consulta, em 03/12/2026, o robots.txt respondeu com desafio de navegador (HTTP 403). O coletor parou e registrou o bloqueio, como manda o briefing. Nas consultas seguintes o robots.txt respondeu normalmente, e a coleta seguiu as regras dele:

- **Ritmo:** o robots.txt pede 360 segundos entre requisições. O cliente lê esse valor e usa o maior entre ele e o de `workers/config/coleta.toml`. O próximo horário permitido fica no banco (`source_state`), compartilhado por fila, rodízio e importações.
- **Rotas proibidas** não são pedidas. A página de histórico está entre elas.
- **Bloqueio** (desafio, 403, 429) encerra a execução como `blocked` em `job_runs` e pausa a fonte por 60 minutos. Nada é contornado.
- **Identificação:** User-Agent genérico por padrão. Se a Liga liberar o coletor por identificação, use `LIGA_USER_AGENT` ou `LIGA_AUTH_HEADER` e `LIGA_AUTH_VALUE` no `.env`.

## Páginas lidas

O layout fica em `workers/config/liga.toml`. Se a Liga mudar a página, ajuste só esse arquivo e rode `python -m workers liga-reprocessar --dia AAAA-MM-DD` para reler as respostas brutas do dia, sem nova requisição.

| Página | Variável na página | O que dá |
|---|---|---|
| Edições | `jsonEditions` | código de cada coleção na Liga e data de lançamento; liga cada coleção do catálogo ao código pela data (até 150 dias de distância) e pelo nome. Também alimenta o calendário com lançamentos anunciados |
| Coleção (`?view=cards/search&card=ed=CODIGO`) | `cardsjson` | todas as cartas da coleção com nome, número e menor, médio e maior preço publicados. Confirma o vínculo de cada carta (nome, número e coleção iguais) e grava o preço de uma vez |
| Carta (`?view=cards/card&card=...&ed=...&num=...`) | `cards_editions`, `cards_stock` | impressões da carta, preço publicado, resumo de vendas dos últimos 3 meses e anúncios de loja com preço, estado, idioma, acabamento e vendedor |

Antes de gravar, a página da carta é conferida: nome, código da coleção e número precisam bater com o catálogo. Página que não bate não gera preço.

### Anúncios

- Só venda direta de loja. Leilão fica de fora: lance não é preço.
- Estados M e NM contam juntos ("NM ou melhor"); depois SP, MP, HP e D.
- Idioma e acabamento vêm do anúncio. Cartas assinadas, alteradas, com erro de impressão ou gigantes não entram.
- Por estado, o PokeDecks guarda menor, médio e maior preço, número de anúncios, de vendedores e a fatia do maior vendedor (usada no selo).

### Vendas

A página da carta publica, por impressão, um resumo das vendas dos últimos 3 meses: menor, médio e maior preço e uma faixa de quantidade ("mais de 10 unidades"). O PokeDecks grava esse resumo como preço vendido, com a faixa. A lista venda por venda exige login e a página de histórico é proibida pelo robots.txt: nenhuma das duas é lida. Por isso o gráfico de preço da Liga é feito das leituras do próprio PokeDecks.

## Mapeamento

1. **Pela coleção:** a página da coleção confirma nome, número e coleção de cada carta. Vínculos assim entram aprovados.
2. **Pela carta:** quando a coleção não foi lida, o link é montado pelo código da coleção e o número, e a primeira leitura confere a página.
3. **Aproximado:** sem correspondência exata, a busca da Liga propõe candidatos (nota mínima 0,74). Ficam pendentes até alguém aprovar no admin. A IA, se ligada, só sugere; quem aprova é o admin.
4. **Cartas japonesas sem nome em inglês:** vale a numeração, se pelo menos 20 cartas da coleção foram comparadas e 95% delas batem.

Links de busca e sugestões pendentes não contam como mapeados. A cobertura aparece em Admin › Coletores.

## Situação em 04/12/2026

- 7 coleções lidas pela página da coleção, com 1.157 de 1.185 cartas mapeadas (97,6%). As demais aparecem como pendentes no admin.
- Coleta no clique testada de ponta a ponta numa carta real: pedido na fila, leitura da página, 4 preços gravados, selo e preço justo recalculados.
- Uma página real (Charizard ex 199/165, coleção 151) está recortada em `workers/tests/fixtures/liga/reais/` e cobre o parser. As outras fixtures são sintéticas e estão marcadas como tal.
- Com 6 minutos por página, uma volta pelas 240 coleções que têm código na Liga leva cerca de 24 horas com a fila ligada; com o computador desligado ou em suspensão, nada é lido. A ordem é: pedidos de quem abriu a carta; coleções com cartas em carteiras ou desejos; coleções mais visitadas na semana; coleções nunca lidas; as mais novas.

## Login da Liga

A lista venda por venda aparece na Liga só para quem entra com uma conta, e a página de histórico de preços (`?view=cards/pricehistory`) é proibida a coletores pelo robots.txt. O PokeDecks não pede nem guarda senha da Liga e não lê essas páginas: entrar com a conta de alguém para copiar em lote o que a Liga mostra só a quem tem login seria contornar o controle de acesso dela, e guardar senhas de outro site é um risco para quem as fornece. A página da carta mostra o resumo público de 3 meses e o link "Ver vendas na Liga", que abre a carta na Liga para quem quiser ver a lista com a própria conta.

Se a Liga autorizar o PokeDecks, o caminho é ela liberar o coletor: uma regra no robots.txt para o agente do PokeDecks (`LIGA_USER_AGENT`) ou uma credencial de integração (`LIGA_AUTH_HEADER` e `LIGA_AUTH_VALUE`). O cliente já respeita a regra por agente e envia a credencial. Com a liberação, falta só o leitor dessas páginas, que precisa de uma página real salva para teste.

## Velocidade da leitura ao abrir a carta (05/12/2026)

O limite é o robots.txt: 6 minutos entre páginas, e ele é respeitado. O que dá para melhorar é quantas páginas cada carta custa e quando ela é lida:

- **Uma página por carta.** Sem vínculo, o link é montado pelo código da coleção e o número e conferido na leitura; a busca na coleção só entra se o link montado não for desta carta. Antes eram duas ou três (coleção inteira, busca e carta): até 18 minutos.
- **Leitura vale 24 horas** (antes 6): quem abre a carta de novo no mesmo dia vê os preços por estado na hora.
- **Leitura antecipada das coleções novas:** uma vez por dia, as 60 cartas mais valiosas das coleções em português dos últimos 18 meses entram na fila (`liga_novas_*` em `coleta.toml`). Quando alguém abre, já está lido.

## Lacrados

A busca da Liga (`?view=cards/search&card=NOME`) lista também produtos (`?view=prod/view&pcode=...`) com menor, médio e maior preço. A fila busca pelo nome de cada coleção nova em português a cada 48 horas e grava os produtos cujo nome traz o nome da coleção: caixas de booster, Treinador Avançado, blisters, boosters, boxes e latas. Sem prefixo no nome, o produto é o nacional; "(ING)", "(JAP)" e outros são importados. Acessórios (dados, sleeves, broches) ficam de fora. Recorte real em `workers/tests/fixtures/liga/produtos.html`.

## Captura pelo navegador (botão "Capturar para o PokeDecks")

Para o que você mesmo abre na Liga, sem esperar a fila: em `/capturar` (menu, conta de administrador) há um botão para arrastar à barra de favoritos. Clicado numa página da Liga, ele abre uma janela do PokeDecks e manda a página por mensagem entre janelas (`postMessage`, aceita só das origens da Liga e do MYP). O site repassa ao job `liga-capturar`, que usa os mesmos leitores da fila:

| Página aberta | O que grava |
|---|---|
| Carta (`?view=cards/card&...&ed=...&num=...`) | cada anúncio de loja (loja, cidade, nota, loja física, estado, idioma, acabamento, graduada, preço), o resumo por estado, o preço geral e as vendas de 3 meses; confere nome, coleção e número antes |
| Coleção (`?view=cards/search&card=ed=CÓDIGO`) | menor, médio e maior preço de todas as cartas |
| Busca ou categoria | os lacrados listados |
| Produto (`?view=prod/view`) | o produto, quando a página publica o preço em JSON-LD |

Nenhuma requisição à Liga sai do PokeDecks nesse caminho: é a navegação de uma pessoa. A página não é guardada; só os preços lidos. Só administradores podem mandar páginas (`/api/captura` confere `is_admin`). Teste de ponta a ponta em `e2e/captura.spec.ts`, com a Liga simulada.

### Anúncios um a um

A página da carta traz cada anúncio (`cards_stock`) e as lojas (`cards_stores`). A fila e a captura guardam os da última leitura em `liga_listings` (só a impressão aberta, sem leilão) e a página da carta mostra a tabela "Anúncios na Liga". Telefones e coordenadas das lojas não são guardados. Alguns anúncios vêm com o preço embaralhado por CSS: o PokeDecks só conta quantos são (`liga_listing_reads.hidden`) e não tenta decifrar. Cada captura fica também em `~/.cache/pokedecks/raw/liga_captura/`, só neste computador, para reprocessar quando o leitor aprender campos novos.
