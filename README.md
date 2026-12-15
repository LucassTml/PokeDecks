# PokeDecks

**Acesse: https://lucas-nitroan51553.tailef67b5.ts.net**

> [!NOTE]
> O site roda no meu computador de casa e chega à internet por um [Tailscale Funnel](https://tailscale.com/kb/1223/funnel), sem servidor na nuvem. Se o link não abrir, o computador provavelmente está desligado: tente de novo mais tarde. A primeira visita depois de um tempo parado pode levar alguns segundos, porque o site acorda sob demanda.

Preços de cartas de Pokémon TCG em português e japonês, com histórico, selo de confiabilidade, carteira, desejos e alertas. Os dados vêm da Liga Pokémon, do TCGplayer (via tcgcsv), do Cardmarket (via TCGdex), do Yuyu-tei e do câmbio PTAX do Banco Central. O MYP Cards aparece como consulta opcional pelo widget oficial.

Nenhum preço é inventado: sem leitura, o campo fica vazio e a página diz por quê. Detalhes em [docs/fontes.md](docs/fontes.md) e [docs/decisoes.md](docs/decisoes.md).

| Início | Busca |
|---|---|
| ![Página inicial com as coleções novas](docs/prints/inicio.png) | ![Busca por "charizard" com preço, selo e variação de cada carta](docs/prints/buscar.png) |

| Carta | Mercado |
|---|---|
| ![Página da carta com preço da Liga, selo de confiabilidade, preço justo e histórico](docs/prints/carta.png) | ![Índices do mercado com gráfico](docs/prints/mercado.png) |

<p align="center"><img src="docs/prints/celular.png" alt="Página da carta no celular" width="280"></p>

## Estrutura

```
apps/web/      Site: Next.js 16 (App Router, ISR) + TypeScript estrito + Tailwind 4
workers/       Python 3.12: coletores (adapters/), jobs, análise, configuração (config/*.toml) e testes
db/supabase/   Supabase local: config.jsonc, migrações SQL e modelos de e-mail
e2e/           Testes de ponta a ponta (Playwright + axe)
docs/          Fontes, decisões, como rodar, Liga e MYP
scripts/       Geração do .env local e cópia do leitor de imagens do scanner
```

## Uso no dia a dia

Depois da instalação, dê dois cliques em **Ligar PokeDecks.bat**, na pasta do projeto. Ele abre o Docker Desktop se precisar, liga o banco local, aplica migrações novas e abre três janelas minimizadas:

- **site**: http://localhost:3000, que abre sozinho no navegador. É a versão de produção, preparada na primeira vez e quando o código muda (1 a 3 minutos)
- **fila**: lê a Liga no ritmo do robots.txt (6 minutos por página), atendendo primeiro as cartas abertas. Enquanto ela roda, o computador não entra em suspensão (a tela ainda apaga)
- **atualizacao**: câmbio, preços internacionais, Japão, histórico e cálculos, quando vencem; confere de novo a cada hora

Para desligar tudo, dois cliques em **Desligar PokeDecks.bat**. Os dados ficam guardados.

Para usar em outro computador da casa e abrir o site pelos celulares da rede: **Ligar PokeDecks na rede.bat**, mais as ferramentas da pasta `ferramentas` (liberar o firewall, exportar e importar os dados). Passo a passo em [docs/rede-local.md](docs/rede-local.md).

## Rodar do zero

Precisa de Node 22 ou mais novo, Python 3.12 e Docker Desktop ligado. O passo a passo completo, com a carga inicial dos dados, está em [docs/rodar.md](docs/rodar.md). Resumo:

```powershell
npm install
npm run db:start
npm run db:env
py -3.12 -m venv .venv
.venv\Scripts\pip install -r workers/requirements.txt
.venv\Scripts\python -m workers cambio
.venv\Scripts\python -m workers catalogo
.venv\Scripts\python -m workers fichas
.venv\Scripts\python -m workers calculos
npm run dev
```

O site abre em http://localhost:3000. A caixa de e-mail de testes (códigos de login e alertas) fica em http://127.0.0.1:54324.

Para os preços da Liga ao abrir uma carta, deixe o worker da fila rodando num terminal à parte:

```powershell
.venv\Scripts\python -m workers fila
```

## Testes

| Comando | O que cobre | Precisa |
|---|---|---|
| `.venv\Scripts\python -m pytest workers/tests` | parsers com páginas salvas, rede (ritmo, robots, bloqueio), selo, preço justo, índices, curva, carteira, alertas e o banco real (RLS, funções, fila) | Supabase local para os testes do banco; sem ele, esses são pulados |
| `npm test` | formatação, carteira, CSV e análise no site (Vitest) | nada |
| `npm run typecheck` | TypeScript estrito | nada |
| `npm run build` e depois `npm run test:e2e` | busca, coleção, carta, MYP, login, carteira, desejos, admin, celular 375 px, tema escuro e acessibilidade (axe) | Supabase local com o catálogo carregado |

Os testes de ponta a ponta criam usuários temporários no Supabase local e os apagam no fim.

## Jobs

Todo job roda com `python -m workers <job>` e registra a execução em `job_runs`, visível em Admin › Coletores. Dois erros seguidos do mesmo job viram alerta no admin.

| Job | O que faz | Frequência sugerida |
|---|---|---|
| `catalogo`, `especies`, `liga-colecoes` | coleções e cartas do TCGdex, nomes das espécies, códigos das coleções na Liga | semanal, e manual quando sair coleção nova |
| `fichas` | fichas completas e preços TCGplayer/Cardmarket do TCGdex | diária, em rodízio |
| `imagens` | imagem de reserva para cartas sem foto no TCGdex (carta em inglês ou produto do TCGplayer) | semanal |
| `cambio` | PTAX de dólar, euro e iene | diária |
| `internacional`, `lacrados` | preços do TCGplayer e produtos lacrados via tcgcsv | diária |
| `historico` | arquivos diários antigos do tcgcsv (para no limite da fonte e continua depois) | diária, até completar |
| `japao` | preços do Yuyu-tei | diária |
| `liga --prioritarias` | cartas em carteiras, desejos e mais vistas | a cada 6 h |
| `liga` | demais coleções, em rodízio | diária |
| `liga-prioritarias` | põe na fila a página das cartas em carteiras, desejos e mais vistas | diária |
| `fila` | atende os pedidos feitos ao abrir uma carta | processo contínuo |
| `calculos` | métricas, selo, preço justo, índices, curva, carteiras, alertas e notificações | depois de cada coleta |
| `diario` | roda, na ordem, o que está vencido segundo `[agenda]` em `coleta.toml` | ao ligar no próprio computador, e a cada hora |
| `myp`, `equivalentes`, `mapear-llm` | vínculos do MYP conferidos à mão, sugestões JP↔internacional, sugestões da IA | manual |
| `liga-importar`, `liga-reprocessar`, `liga-links` | página da Liga salva por você, reprocessar respostas brutas, sugerir links | manual |

O agendamento no GitHub Actions está em [coleta.yml](.github/workflows/coleta.yml) (fontes abertas e cálculos) e [liga.yml](.github/workflows/liga.yml) (Liga, um processo por vez) e usa o secret `DATABASE_URL`. O [ci.yml](.github/workflows/ci.yml) roda os testes, com o Supabase local, a cada push. Limites, ritmos e pesos ficam em `workers/config/*.toml`, nunca no código.

## Configuração

Todas as variáveis estão em [.env.example](.env.example), com o que cada uma faz. `npm run db:env` preenche as do Supabase local em `.env` (workers) e `apps/web/.env.local` (site) sem apagar valores seus. Funções que dependem de credencial (login com Google, IA, Telegram, push, SMTP real) ficam desligadas e avisam isso na tela enquanto a variável estiver vazia.

## Publicar

Previsto: site na Vercel e banco/autenticação no Supabase. Ainda não foi feito. O roteiro está em [docs/rodar.md](docs/rodar.md#publicar).

---

O PokeDecks não tem afiliação com The Pokémon Company, Nintendo, Liga Pokémon nem MYP Cards. Os preços são informativos.
