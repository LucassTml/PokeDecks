# Liga Pokémon

Em 03/12/2026 às 18h56 UTC, `GET https://www.ligapokemon.com.br/robots.txt` devolveu HTTP 403, com `Cf-Mitigated: challenge` e o título HTML “Just a moment...”. A investigação parou nessa resposta. A execução produziu zero páginas de carta, zero associações verificadas e zero preços da Liga. O próximo job consulta as regras novamente. [robots.txt da Liga](https://www.ligapokemon.com.br/robots.txt)

O recorte de validação usa os códigos TCGdex `pt/me04`, `pt/me05`, `pt/me06` e `ja/S12a`. A meta de 90% exige dividir o número de cartas distintas com correspondência confirmada pelo total de cartas do recorte. Links de busca e sugestões pendentes ficam fora do numerador.

A busca para o colecionador usa o nome codificado na query `?view=cards/search&card=...`. A existência de resultados depende da Liga. A própria operadora descreve os preços do seu aplicativo como preços de lojas. A presença de uma API pública, histórico de vendas, contagem de vendedores, horários da fonte e preços de produtos lacrados permanece por verificar. [LigaPkm no Google Play](https://play.google.com/store/apps/details?id=br.com.ligapokemon)

## Leitura e mapeamento

O adaptador guarda a resposta HTTP em gzip antes da leitura dos campos. Confere o robots.txt, espera entre consultas, respeita o intervalo informado pela fonte e interrompe a execução em bloqueios. Um erro de layout também impede a gravação de preços. A data de coleta identifica o instante em que o PokeDecks leu a página.

Na busca, o parser extrai links de cartas e tenta identificar o nome e a numeração no próprio resultado. A correspondência automática exige nome, número, coleção, idioma e acabamento compatíveis e um único resultado exato. A busca aproximada apenas propõe um vínculo para revisão. O admin deve confirmar se a URL corresponde à impressão, ao idioma e ao acabamento em questão antes de associar preços à variante. Quando uma página reúne vários idiomas ou acabamentos sem filtro estável, use o link apenas para consulta externa.

A leitura de preços reconhece campos de mínimo, médio e máximo em reais, quando explicitamente identificados na página, e ofertas agregadas BRL de um único produto em JSON-LD. Esses formatos têm testes locais. O layout atual da Liga Pokémon ainda precisa de validação em uma resposta legítima de carta. Os identificadores de preço também têm precedente no código publicado para a plataforma LigaMagic. [Exemplo de parser da plataforma Liga](https://github.com/fenexomega/ligamagic-card-price-searcher/blob/master/main.py)

A fixture de bloqueio contém somente o título e o cabeçalho observados, retirando os identificadores efêmeros do desafio. As fixtures de ofertas e resultados são exemplos sintéticos exclusivos dos testes. Para validar a cobertura operacional, aguarde uma coleta permitida, confira uma amostra com a página original, preserve a resposta gzip e revise as correspondências no admin. O arquivo de configuração `workers/liga.toml` concentra os limites de acesso e de correspondência.
