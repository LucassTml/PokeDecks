# Decisões

Escolhas feitas durante o desenvolvimento, com o motivo. Quando o briefing deixava espaço, ficou o padrão mais simples que não inventa dado.

## Arquitetura

- **Supabase local no Docker durante o desenvolvimento.** O mesmo Postgres, a mesma autenticação e a mesma RLS que vão para a nuvem, sem depender de conta externa. Studio, Storage, Realtime e funções de borda ficam desligados porque o projeto não usa.
- **Next com servidor e ISR.** Coleções e cartas são páginas públicas com cache (`revalidate`) e geradas na primeira visita (`generateStaticParams` vazio), para não montar 38 mil páginas no build. Carteira, desejos e admin são componentes do navegador dentro de `Protegida`, lendo o banco com a sessão do usuário: a RLS decide o que cada um vê.
- **Workers em Python com CLI única.** `python -m workers <job>` abre uma linha em `job_runs`, guarda contagens e erro e fecha com `ok`, `partial`, `failed` ou `blocked`. Execuções que ficam "rodando" por mais de um dia (processo derrubado) são marcadas como interrompidas na próxima execução do mesmo job.
- **Uso local com dois cliques.** `Ligar PokeDecks.bat` e `Desligar PokeDecks.bat` chamam `scripts/pokedecks.ps1`. Sem agendador no computador, a janela de atualização roda `python -m workers diario` a cada hora, e ele só executa o que venceu segundo `[agenda]` em `coleta.toml`. A fila pede ao Windows que não suspenda o computador enquanto roda (`--acordado`), porque uma noite em suspensão deixava a Liga 12 horas sem leitura.
- **Rede local.** Um computador da casa serve o site para a rede (`Ligar PokeDecks na rede.bat`). O navegador fala com o banco pelo próprio site, em `/supabase`, que repassa só as rotas de dados e de login, nunca as de administração; o firewall abre só a porta 3000, para a rede privada, e fecha as do Supabase. Motivo: as chaves do Supabase local são públicas e iguais em toda instalação. Pela rede o site é `http`, então o navegador não libera câmera, notificações nem `crypto.randomUUID`; o scanner indica Enviar foto, e os identificadores usam `getRandomValues`. Os dados vão de um computador a outro como cópia fiel do volume do Postgres (`ferramentas\Exportar dados.bat` e `Importar dados.bat`).
- **Resposta bruta guardada.** Cada página baixada vai comprimida para `RAW_DIR`, e `liga-reprocessar --dia` relê um dia inteiro sem nova requisição quando o layout muda.
- **Limites e pesos em TOML.** `workers/config/` tem ritmo das fontes (`coleta.toml`), layout da Liga (`liga.toml`), selo (`selo.toml`), mercado, preço justo e importação (`mercado.toml`), ordem das raridades (`raridade.toml`) e vínculos do MYP (`myp.toml`). O código não tem número mágico de negócio.

## Fontes

- **Liga: ritmo do robots.txt.** O robots.txt da Liga pede 360 segundos entre requisições. O cliente lê o robots.txt, adota o maior entre esse valor e o da configuração e guarda o horário da próxima requisição no banco (`source_state`), para que fila, rodízio e importações dividam o mesmo ritmo. Rotas proibidas não são pedidas.
- **Liga: uma página por coleção.** Com 6 minutos por página, ler carta por carta levaria dias. A página da coleção traz preço de todas as cartas e confirma o vínculo (nome, número e coleção iguais) de uma vez. A página da carta, lida quando alguém a abre, acrescenta anúncios por estado e idioma e o resumo de vendas.
- **Liga: vendas.** A página da carta publica um resumo das vendas dos últimos 3 meses (menor, médio e maior preço e uma faixa de quantidade, como "mais de 10 unidades"). A lista venda por venda exige login e a página de histórico é proibida pelo robots.txt: nenhuma das duas é lida. Por isso o histórico de preço da Liga nasce das leituras do PokeDecks, e os sinais do selo que precisam de vendas individuais usam o resumo de 3 meses ou ficam desligados (avaliação parcial).
- **Liga: o que não é preço da carta.** Leilão (o lance não é preço), cartas assinadas, alteradas, com erro de impressão ou gigantes ficam de fora. "M" e "NM" contam juntas como "NM ou melhor".
- **Liga: sem login.** O PokeDecks não pede nem guarda a senha da Liga de ninguém. A lista venda por venda é só para quem entra na Liga, e a página de histórico é proibida pelo robots.txt; usar o login de alguém para coletar isso em lote seria contornar o acesso da Liga. A carta leva o link para a pessoa ver na própria Liga. Com autorização formal da Liga, a liberação entra por `LIGA_USER_AGENT` ou `LIGA_AUTH_*` (ver [liga.md](liga.md#login-da-liga)).
- **Liga: prioridade do rodízio.** Coleções com cartas em carteiras ou desejos vêm antes, depois as mais visitadas na semana, depois as nunca lidas. A visita à carta (`register_view`) alimenta essa ordem.
- **Liga: bloqueio.** Desafio de navegador, 403 ou 429 param a execução, registram `blocked` em `job_runs` e pausam a fonte por 60 minutos. Nada é contornado. O site mostra a data da última leitura boa.
- **Liga: coleta no clique.** Abrir uma carta chama `request_collection`, que põe a variante numa fila (`collection_requests`). Leitura com menos de 6 horas é reaproveitada; cada pessoa (ou IP) faz no máximo 10 pedidos por hora, e a fila de pedidos de visitantes tem teto de 100. Um único worker atende a fila, porque o ritmo com a Liga precisa ser global, não por visitante. A página acompanha o pedido e mostra a posição.
- **TCGplayer pelo tcgcsv.** O tcgcsv é um espelho diário do TCGplayer, com produtos lacrados e cartas japonesas, e o robots.txt permite. Os arquivos diários antigos alimentam os gráficos com dado real. A fonte limita quem baixa muitos arquivos em sequência: o job espera 60 s entre arquivos, guarda um a cada 7 dias desde fev/2024 e todos dos últimos 30 dias, e para como "parcial" no primeiro 429, continuando depois.
- **Cartas em português usam o preço da carta em inglês** no TCGplayer e no Cardmarket, porque essas lojas vendem a impressão internacional. O vínculo existe só quando a mesma carta (mesmo ID no TCGdex) existe em inglês, e a tela diz "preço da carta em inglês".
- **Japão pelo Yuyu-tei.** É preço pedido em loja, em iene. SNKRDUNK foi descartado porque o robots.txt restringe as rotas de anúncio.
- **MYP Cards só pelo widget oficial.** O robots.txt do MYP proíbe `/api/` e o agente ClaudeBot, então nada do MYP é coletado. O PokeDecks mostra o quadro oficial `https://mypcards.com/embed/carta/{id}` em um iframe direto, só depois do clique em "Consultar preço no MYP Cards" e só para vínculos aprovados no admin. O script `embed.js` não é carregado: dentro de um documento isolado o quadro ficava em branco, e o iframe direto dispensa liberar script de terceiro na política de segurança. A altura vem da mensagem que o próprio quadro envia, aceita só da origem do MYP e do próprio iframe. O valor não entra no histórico, no selo nem na carteira.
- **TCG Pocket fora do catálogo.** As séries A, B e P-A do TCGdex são do jogo digital.
- **Chances de booster só com fonte.** A tabela de chances é editada no admin e exige a fonte citada. Sem chances cadastradas, "Vale abrir booster?" mostra "sem dados", nunca uma estimativa.

## Dados e cálculo

- **Selo.** Nota de 0 a 100 por regras (lançamento recente, liquidez, distância entre anúncios e vendas, dispersão, salto sem volume, concentração de vendedores, diferença internacional, idade do dado, tamanho do histórico). Verde a partir de 75, amarelo a partir de 45. Sinal sem dado é desligado e a avaliação aparece como parcial. Carta "Não confiável" não entra em boas compras, altas e baixas nem rankings.
- **Preço justo.** Mediana ponderada das vendas dos últimos 90 dias (meia-vida de 14 dias). Com menos de 3 vendas, completa com o preço internacional convertido. Sem vendas individuais, usa a média vendida em 3 meses publicada pela Liga. A tela diz qual caso se aplica.
- **Câmbio.** Cada preço em moeda estrangeira usa a PTAX de venda da data da leitura ou do último dia útil antes dela. Sem taxa, o preço fica na moeda original.
- **Carteira.** Custo médio por variante, condição e graduação. Venda acima do que se tem, venda antes da compra e data futura são recusadas no banco. "No dia" e as variações por período somam o ganho de cada posição, descontando compras e somando vendas; a primeira cotação de uma carta não conta como ganho (senão adicionar uma carta antiga pareceria valorização). O percentual usa como base o valor no início do período mais as compras feitas nele.
- **Índices.** Encadeados, base 100: cada dia compara só cartas com preço nos dois dias, para que carta nova não mova o índice.

## Segurança e privacidade

- **RLS em tudo que é do usuário.** Carteira, desejos, alertas e preferências só são lidos pelo dono. Lançamentos da carteira entram só por funções (`record_transactions`, `delete_transaction`) que conferem saldo e data. O perfil público passa por `public_profile`, que omite valores e notas quando o dono escolhe.
- **Permissões explícitas.** O Postgres dá `EXECUTE` em toda função nova para `PUBLIC`; a migração `20261203000014_permissoes.sql` retira isso e cada função recebe permissão nomeada. Tabelas novas não são expostas automaticamente pela API (`auto_expose_new_tables: false`).
- **Coletores sem dado pessoal.** O User-Agent padrão é genérico (`card-catalog-client/1.0`) e nenhuma requisição leva nome ou e-mail. A fonte que exigir identificação recebe o que você configurar em `{FONTE}_USER_AGENT` ou `{FONTE}_AUTH_*`.
- **Scanner sem envio de imagem.** O número da carta é lido no próprio navegador (tesseract.js servido pelo PokeDecks). A foto não sai do aparelho.

## Site

- **Endereços com hífen.** `/carta/pt-sv03.5-199` em vez de `pt:sv03.5-199`: o dois-pontos quebrava o cache em disco do Next no Windows e deixa o endereço feio quando copiado. Endereços antigos com dois-pontos continuam funcionando.
- **E-mail de login com código.** Os modelos de e-mail em português (`db/supabase/templates`) mostram o código de 6 dígitos, para entrar sem depender do link aberto no mesmo navegador.
- **IA em três lugares.** Sugestão de vínculo (para revisão no admin), busca em linguagem natural (a frase vira filtros, e a consulta é a busca normal) e texto explicativo de variação. Provedor por `LLM_PROVIDER`, desligado sem chave, com a busca normal de reserva. Nunca calcula nem estima preço.
- **Gráficos.** Lightweight Charts, com atribuição na página de fontes. Verde e vermelho só para alta e baixa; verde, amarelo e vermelho só para o selo, sempre com ícone e texto.
