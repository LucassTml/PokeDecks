# Preço incorporado do MYP Cards

O MYP Cards oferece um trecho de incorporação: um marcador `data-myp-carta` e o script `https://mypcards.com/js/embed.js`, que troca o marcador por um iframe de `https://mypcards.com/embed/carta/{id}` e ajusta a altura por mensagem. [Script do MYP](https://mypcards.com/js/embed.js)

O robots.txt do MYP proíbe `/api/` e o agente ClaudeBot. Por isso o PokeDecks não coleta nada do MYP: o widget é só uma consulta, carregada pelo navegador de quem pede.

## Como o PokeDecks usa

- O botão "Consultar preço no MYP Cards" aparece só em cartas com vínculo aprovado no admin (Admin › MYP). Sem clique, nada do MYP é carregado.
- O clique mostra o quadro oficial `https://mypcards.com/embed/carta/{id}` num iframe direto. O script não é usado: dentro de um documento isolado, o quadro ficava em branco, e o iframe direto dispensa liberar script de terceiro na política de segurança do site (só `frame-src https://mypcards.com`).
- A altura vem da mensagem `myp-widget-altura` que o quadro envia, aceita só da origem `https://mypcards.com` e do próprio iframe.
- Se o quadro não responder em 10 segundos, aparece "O MYP Cards está indisponível agora", e o link "Abrir no MYP Cards" continua lá. As demais fontes da página não dependem do MYP.
- Trocar de carta desmonta o quadro anterior; cada carta abre o próprio produto.
- O valor do MYP não entra no histórico, no selo nem na carteira: o produto do MYP pode reunir idiomas, estados e acabamentos diferentes.

## Vincular pelo botão de captura

O mesmo botão de `/capturar`, clicado na página de um produto do MYP (`mypcards.com/pokemon/produto/NÚMERO/nome`), abre a janela do PokeDecks com o número do produto; você escolhe a carta e o vínculo entra aprovado. O PokeDecks não abre nem lê a página do MYP: o número vem do endereço que você estava vendo. Cartas sem vínculo mostram "Procurar no MYP Cards", uma busca no Google restrita aos produtos do MYP.

## Vínculos conferidos

Os produtos abaixo coincidem em nome, coleção e numeração impressa com o catálogo em português. Ficam em `workers/config/myp.toml` e entram no banco com `python -m workers myp`. Novos vínculos são feitos no admin, conferindo a página do produto.

| Carta | Catálogo PT | Produto MYP |
| --- | --- | --- |
| Pikachu ex 149/128 · Celebração de 30 Anos | [30th-149](https://api.tcgdex.net/v2/pt/cards/30th-149) | [456815](https://mypcards.com/pokemon/produto/456815/pikachu-ex) |
| Pikachu ex 238/191 · Fagulhas Impetuosas | [sv08-238](https://api.tcgdex.net/v2/pt/cards/sv08-238) | [253484](https://mypcards.com/pokemon/produto/253484/pikachu-ex) |
| Charizard ex 199/165 · 151 | [sv03.5-199](https://api.tcgdex.net/v2/pt/cards/sv03.5-199) | [206072](https://mypcards.com/pokemon/produto/206072/charizard-ex) |

## Testes

- No navegador do app, em 04/12/2026, o quadro real abriu com o preço do produto na carta Charizard ex 199/165.
- `e2e/myp.spec.ts` simula o MYP (a rede é interceptada): confere o ID certo ao navegar entre duas cartas com vínculo, a altura enviada pelo quadro e a mensagem de indisponibilidade quando o MYP não responde. Carta sem vínculo não mostra o botão.
