# Como rodar

Passo a passo para subir o PokeDecks do zero numa máquina Windows, com PowerShell. Em Linux ou macOS, troque `.venv\Scripts\python` por `.venv/bin/python`.

## 1. Requisitos

- Node 22 ou mais novo
- Python 3.12
- Docker Desktop ligado (o Supabase local roda em contêineres)

## 2. Dependências

```powershell
npm install
py -3.12 -m venv .venv
.venv\Scripts\pip install -r workers/requirements.txt
```

Opcionais: `workers/requirements-llm.txt` (sugestões de vínculo pela IA) e `workers/requirements-push.txt` (notificação no navegador).

## 3. Banco local

```powershell
npm run db:start
npm run db:env
```

O primeiro `db:start` baixa as imagens do Supabase e aplica todas as migrações de `db/supabase/migrations`. Portas: API 54321, Postgres 54322, caixa de e-mail 54324 (SMTP 54325). O `db:env` grava a conexão do banco e o SMTP local em `.env` e a URL e a chave pública em `apps/web/.env.local`, sem apagar valores que você já tenha posto.

Depois de puxar migrações novas: `npm run db:migrate`.

## 4. Carga inicial

Cada comando registra a execução em `job_runs`. A ordem importa: o câmbio vem antes dos preços, e o catálogo antes de tudo que fala de cartas.

```powershell
.venv\Scripts\python -m workers cambio
.venv\Scripts\python -m workers catalogo
.venv\Scripts\python -m workers especies
.venv\Scripts\python -m workers fichas --limite 30000
.venv\Scripts\python -m workers liga-colecoes
.venv\Scripts\python -m workers internacional
.venv\Scripts\python -m workers japao
.venv\Scripts\python -m workers myp
.venv\Scripts\python -m workers calculos
```

- `fichas` lê a ficha de cada carta no TCGdex (raridade, ilustrador e preços TCGplayer/Cardmarket). Sem `--limite`, lê 1.500 por vez, em rodízio.
- `internacional` baixa os preços atuais do TCGplayer pelo tcgcsv. `historico` baixa os arquivos diários antigos: a fonte limita downloads seguidos, então o job para como "parcial" e continua de onde parou na próxima execução. Rode-o quando quiser gráficos com mais de alguns dias.
- `japao` lê o Yuyu-tei para as coleções japonesas.
- `liga-colecoes` liga cada coleção ao código dela na Liga. A leitura de preços da Liga acontece pela fila (abaixo) ou pelo `liga`, no ritmo que o robots.txt da Liga pede: 6 minutos entre páginas.

## 5. Site e fila

Atalho: **Ligar PokeDecks.bat** faz este passo inteiro (e liga o banco e o Docker), e **Desligar PokeDecks.bat** desliga tudo. O que eles fazem está em `scripts/pokedecks.ps1`. À mão:

Em dois terminais:

```powershell
npm run dev
```

```powershell
.venv\Scripts\python -m workers fila
```

O site abre em http://localhost:3000. A fila atende os pedidos feitos ao abrir uma carta e, quando está vazia, segue o rodízio das coleções. Só um processo de fila roda por vez; um segundo recusa iniciar.

## 6. Conta de administrador

Crie uma conta pelo site (o código de acesso chega em http://127.0.0.1:54324) e, no banco local, promova o e-mail que você usou:

```powershell
docker exec -i supabase_db_pokedecks psql -U postgres -c "insert into public.admin_users (user_id) select id from auth.users where email = 'SEU_EMAIL'"
```

O menu Admin aparece no próximo carregamento: coletores, cobertura da Liga, vínculos pendentes, MYP, equivalentes JP↔internacional, cadastro manual e referências (chances de booster, lançamentos).

## 7. Testes

```powershell
.venv\Scripts\python -m pytest workers/tests
npm test
npm run typecheck
npm run build
npm run test:e2e
```

Os testes do banco (`workers/tests/test_banco.py`) rodam contra o Supabase local dentro de uma transação desfeita no fim; sem o banco ligado, são pulados. Os testes de ponta a ponta sobem o build de produção na porta 3100, criam usuários temporários e os apagam no fim. Eles precisam do catálogo carregado (passo 4), porque abrem coleções e cartas reais.

## 8. Variáveis opcionais

Veja [.env.example](../.env.example). Sem a variável, a função correspondente fica desligada e a tela diz isso:

- Login com Google: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (Supabase) e `NEXT_PUBLIC_GOOGLE_LOGIN=1` (site).
- IA: `ANTHROPIC_API_KEY` (e, se quiser, `LLM_MODEL`). Usada só para sugerir vínculos, converter uma frase em filtros e explicar uma variação. Nunca calcula preço.
- Alertas: SMTP real (`SMTP_*`), Telegram (`TELEGRAM_BOT_TOKEN`) e push (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`).
- Liga: `LIGA_USER_AGENT`, `LIGA_AUTH_HEADER` e `LIGA_AUTH_VALUE`, caso a Liga libere o coletor por identificação. O ritmo nunca fica abaixo do que o robots.txt pede.

## Publicar

Ainda não foi feito. O roteiro previsto:

1. Criar um projeto no Supabase e aplicar as migrações: `npx supabase link --workdir db` e `npx supabase db push --workdir db`. Copiar para o projeto os modelos de e-mail de `db/supabase/templates`.
2. Criar o projeto na Vercel com raiz no repositório, comando de build `npm run build` e as variáveis `NEXT_PUBLIC_*` do projeto Supabase.
3. No GitHub, criar o secret `DATABASE_URL` (conexão do Supabase, com SSL) e os opcionais (`SMTP_*`, `TELEGRAM_BOT_TOKEN`, `VAPID_*`, `ANTHROPIC_API_KEY`, `SITE_URL`). Depois, crie a variável do repositório `COLETA_ATIVA` com valor `1`: só então os workflows `coleta.yml` e `liga.yml` passam a rodar os jobs agendados. Sem ela, os agendamentos ficam parados, e a execução manual continua disponível.
4. A fila da Liga pede um processo contínuo. No começo, o `liga.yml` a atende de 30 em 30 minutos; depois, um worker dedicado (Railway ou Fly.io) rodando `python -m workers fila`. Com o worker dedicado no ar, a execução agendada percebe e sai sem fazer nada.
