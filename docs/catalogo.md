# Catálogo, imagens e referências internacionais

Verificação feita em 03/12/2026, em requisições HTTPS aos serviços de origem.

## TCGdex

As rotas REST consultadas foram `/v2/{pt|ja}/sets`, `/sets/{id}` e `/cards/{id}` sob o prefixo de idioma. A lista da coleção oferece nome, número e, quando presente, a imagem de cada carta. A ficha acrescenta raridade, acabamento, ilustrador e referências de mercado. O identificador local é combinado com o idioma na chave do PokeDecks. A série TCG Pocket é digital e fica fora do catálogo físico. A cobertura brasileira e japonesa acompanha o que cada idioma tem cadastrado na origem. [API REST](https://tcgdex.dev/rest)

O recorte da Liga compreende Caos Ascendente (`pt:me04`), Escuridão Absoluta (`pt:me05`), Reinado Delta (`pt:me06`) e VSTARユニバース (`ja:S12a`). Três coleções adicionais permitem consultar cartas populares e testar o MYP Cards: 151, Fagulhas Impetuosas e Celebração de 30 Anos. A contagem oficial impressa na carta pode diferir da quantidade de itens no catálogo, por exemplo quando a coleção traz cartas secretas.

Em Charizard ex 199/165, a resposta em português incluiu duas fontes, data própria por provedor, variante holo e IDs externos. Em Paras de VSTARユニバース, TCGplayer estava ausente. O TCGdex também informa preços associados a variantes com carimbo ou acabamento próprio. Cada leitura conserva o provedor, produto, acabamento, data, moeda e valor originais. Cardmarket fornece média e mínimo em EUR e, quando disponíveis, médias de 7 e 30 dias. TCGplayer fornece marketPrice em USD e limites de anúncio por acabamento. Médias de períodos diferentes não formam um histórico de cotações diárias. Os campos de mercado representam a referência internacional do produto associado. [Charizard ex](https://api.tcgdex.net/v2/pt/cards/sv03.5-199) · [Integração de preços](https://tcgdex.dev/markets-prices)

A API de imagens devolve a URL base. Para cartas, acrescente `/high.webp` ou `/low.webp`; para logos, `.webp`. Guarde o idioma original ao apresentar a imagem. A fonte pode omitir imagens, ilustrador, raridade e preços. O coletor preserva essas lacunas. As páginas consultadas não especificam uma cota de requisições. A concorrência é configurável e a coleta aplica espera progressiva a erros temporários. [Imagens do TCGdex](https://tcgdex.dev/assets)

O recorte distribuído contém 1.261 fichas. A API retornou ao menos uma cotação para 1.260 e o endereço da imagem para 1.257. As 1.003 cartas em português têm imagem. Quatro japonesas aguardam imagem na origem. As 15 cartas em destaque têm WEBP local validado; as demais apontam para a imagem no próprio TCGdex. Uma carta sem foto recebe um espaço reservado. Se a imagem nacional faltar, a ficha continua identificada como brasileira e preserva o campo de imagem vazio.

## PTAX

A operação `CotacaoMoedaPeriodo` no serviço PTAX v1 do Banco Central respondeu com `moeda`, intervalo de datas no formato americano e filtro por `tipoBoletim eq 'Fechamento'`. A resposta contém `cotacaoVenda` e `dataHoraCotacao`. USD, EUR e JPY são armazenados em reais por unidade de moeda. Cada referência internacional usa a última PTAX de fechamento da data de origem ou de dia útil anterior. A data efetiva do câmbio acompanha a leitura; uma taxa futura nunca é aplicada. Sem taxa válida, a cotação continua em moeda original. [Documentação do BCB](https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/documentacao)
