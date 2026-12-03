# Preço incorporado do MYP Cards

Consulta realizada em 03/12/2026. O MYP oferece um trecho de incorporação com um marcador `data-myp-carta` e um script assíncrono. A leitura do script público confirmou que ele aceita IDs numéricos de até dez dígitos, localiza os marcadores no documento e insere um iframe em `/embed/carta/{id}`. O script ajusta a altura do iframe por mensagem e marca o elemento que já processou. [Script do MYP](https://mypcards.com/js/embed.js)

O produto pode agrupar anúncios de idiomas, condições e acabamentos diferentes. A consulta abre o widget do produto e oferece o link para conferir as ofertas. O PokeDecks usa o widget apenas para exibição. O histórico, o selo e a carteira dependem de leituras com moeda, data e variante identificadas.

## Vínculos conferidos

Os produtos abaixo coincidem em nome, coleção e numeração impressa com o catálogo em português. O TCGdex indica acabamento holo nos três casos. O idioma do anúncio individual pode variar no MYP.

| Carta | Catálogo PT | Produto MYP |
| --- | --- | --- |
| Pikachu ex 149/128 · Celebração de 30 Anos | [30th-149](https://api.tcgdex.net/v2/pt/cards/30th-149) | [456815](https://mypcards.com/pokemon/produto/456815/pikachu-ex) |
| Pikachu ex 238/191 · Fagulhas Impetuosas | [sv08-238](https://api.tcgdex.net/v2/pt/cards/sv08-238) | [253484](https://mypcards.com/pokemon/produto/253484/pikachu-ex) |
| Charizard ex 199/165 · 151 | [sv03.5-199](https://api.tcgdex.net/v2/pt/cards/sv03.5-199) | [206072](https://mypcards.com/pokemon/produto/206072/charizard-ex) |

## Navegação e disponibilidade

Apenas uma escolha explícita do colecionador carrega o script. Cada abertura usa um documento isolado para o produto selecionado. A troca de carta desmonta esse documento e mantém separados os marcadores e as mensagens de cada consulta. O link público do produto fica disponível enquanto o preço carrega e em caso de indisponibilidade.

O script respondeu à consulta direta. A solicitação automatizada do iframe de exemplo recebeu uma verificação de navegador do provedor. O teste de integração pode verificar o ID correto, a navegação e o link de contingência com respostas controladas. A exibição das ofertas depende de o MYP atender ao navegador do visitante.
