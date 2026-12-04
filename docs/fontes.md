# Fontes do PokeDecks

Cada fonte foi investigada antes da coleta, em 03/12/2026. Detalhes em [TCGdex e PTAX](catalogo.md), [Liga Pokémon](liga.md) e [MYP Cards](myp.md). O ritmo de cada uma fica em `workers/config/coleta.toml`.

| Fonte | O que dá | Como é lida | Limites e lacunas |
|---|---|---|---|
| [TCGdex](https://tcgdex.dev) | catálogo PT e JA (coleções, cartas, variantes, raridade, ilustrador, imagens) e referências TCGplayer (USD) e Cardmarket (EUR) | API REST aberta | sem cota publicada; concorrência configurável (`TCGDEX_CONCURRENCY`). TCG Pocket fica fora. Médias de 1, 7 e 30 dias não viram histórico diário |
| [Banco Central (PTAX)](https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/documentacao) | câmbio de venda de USD, EUR e JPY | API Olinda | cada preço usa a taxa da data da leitura ou do último dia útil antes |
| [Liga Pokémon](https://www.ligapokemon.com.br) | preço pedido no Brasil (menor, médio, maior), anúncios por estado e idioma, resumo de vendas de 3 meses | páginas de coleção e de carta, no ritmo do robots.txt (360 s) | lista venda por venda exige login e a página de histórico é proibida pelo robots.txt: não são lidas. Ver [liga.md](liga.md) |
| [tcgcsv](https://tcgcsv.com) | espelho diário do TCGplayer: preço de mercado em USD, produtos lacrados, cartas japonesas; a imagem do produto serve de reserva quando o TCGdex não tem a foto | JSON por categoria e arquivos diários `.7z` | a fonte pede no máximo 10 mil requisições por dia e limita downloads seguidos de arquivos; o histórico espera 60 s por arquivo e para como "parcial" no limite |
| [Yuyu-tei](https://yuyu-tei.jp) | preço pedido em loja no Japão, em iene | páginas de coleção, robots.txt respeitado, 4 s entre requisições | anúncio não é venda concluída |
| [MYP Cards](https://mypcards.com) | consulta opcional pelo widget oficial | iframe oficial, só no clique e com vínculo aprovado | robots.txt proíbe `/api/` e ClaudeBot: nada é coletado. Ver [myp.md](myp.md) |

## Descartadas ou sem uso

- **SNKRDUNK:** o robots.txt restringe as rotas de anúncio e de API.
- **Cardrush:** o robots.txt não proíbe coletor genérico, mas o Yuyu-tei já cobre o preço pedido japonês. Fica como candidata a segunda fonte.
- **pokemontcg.io:** não foi preciso, porque o TCGdex e o tcgcsv cobrem catálogo e preço internacional.

## Dados que nenhuma fonte dá

- **Vendas individuais no Brasil.** Os sinais do selo que precisam delas usam o resumo de 3 meses da Liga ou ficam desligados, e o selo avisa que a avaliação é parcial.
- **Chances de booster (pull rates).** Nenhuma fonte oficial publica. A tabela é editada no admin com fonte citada; sem ela, "Vale abrir booster?" mostra "sem dados".
- **Preço da carta em português no exterior.** TCGplayer e Cardmarket vendem a impressão em inglês; para cartas PT, a referência internacional é a carta em inglês de mesmo ID, e a tela diz isso.
