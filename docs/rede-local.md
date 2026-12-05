# PokeDecks em outro computador, para a rede local

Um computador da casa vira o servidor: roda o Docker, o banco, a fila da Liga e o site. Celulares e outros computadores da mesma rede abrem o site pelo navegador, em `http://IP-DO-SERVIDOR:3000`.

> Rode o PokeDecks em um computador por vez. Com dois ligados, a Liga recebe o dobro de consultas do mesmo endereço, acima do ritmo que o robots.txt dela pede. Depois de passar para o servidor, use **Desligar PokeDecks.bat** neste computador.

## 1. Instalar no servidor (uma vez)

1. [Git para Windows](https://git-scm.com/download/win)
2. [Node.js](https://nodejs.org) 22 ou mais novo (versão LTS)
3. [Python 3.12](https://www.python.org/downloads/): na instalação, marque **Add python.exe to PATH**
4. [Docker Desktop](https://www.docker.com/products/docker-desktop/): reinicie o computador se ele pedir. Em Settings › General, marque **Start Docker Desktop when you sign in** para ele abrir sozinho

## 2. Baixar o projeto

O repositório é privado. Num terminal, na pasta onde quer guardar o projeto:

```powershell
git clone https://github.com/LucassTml/PokeDecks.git
```

O Git abre o navegador para você entrar na sua conta do GitHub. Depois, a pasta `PokeDecks` tem tudo; os próximos passos são dois cliques nos arquivos dela.

## 3. Restaurar os dados

O repositório traz em `backup\` a cópia mais recente do banco (`pokedecks-dados-AAAA-MM-DD-HHMM.tgz`), guardada no GitHub pelo Git LFS, que vem com o Git para Windows. Ela tem o catálogo, preços, histórico, leituras da Liga, contas e carteiras.

No servidor, depois de clonar: dois cliques em `ferramentas\Importar dados.bat`. Na primeira vez ele instala as dependências e baixa as imagens do Docker, e isso demora. Sem restaurar, o servidor começa vazio: o catálogo e o histórico levam algumas horas, e a primeira volta pela Liga, cerca de um dia.

Para mandar uma cópia mais nova ao GitHub (no computador que tem os dados):

1. Dois cliques em `ferramentas\Exportar dados.bat`. Ele desliga o PokeDecks e grava o arquivo novo em `backup\`.
2. Apague de `backup\` as cópias antigas, para o repositório não crescer à toa.
3. Num terminal na pasta do projeto: `git add -A backup`, `git commit -m "Cópia dos dados"` e `git push`.

No servidor, `git pull` traz a cópia nova; rode de novo o Importar dados.bat, que pede confirmação antes de substituir o banco de lá. O GitHub guarda 1 GB de arquivos LFS na conta gratuita, umas 14 cópias do tamanho atual contando as antigas do histórico.

Se você configurou e-mail, Telegram ou chave da IA no `.env`, copie esse arquivo à parte: ele não vai para o GitHub. Os demais valores o servidor gera sozinho.

## 4. Liberar a rede (uma vez)

No servidor, dois cliques em `ferramentas\Liberar acesso pela rede.bat`. O Windows pede permissão de administrador. Ele:

- abre a porta 3000 (o site) só para aparelhos da mesma rede, e só quando a rede está como **Privada**;
- fecha as portas 54320 a 54329 (banco, API e caixa de e-mails de teste) para qualquer outro aparelho. O banco continua acessível só pelo próprio servidor.

Se avisar que a rede está como **Pública**: Configurações › Rede e Internet › Wi-Fi (ou Ethernet) › sua rede › Tipo de perfil de rede › **Privada**.

Para desfazer, num PowerShell como administrador: `Remove-NetFirewallRule -Group PokeDecks`.

## 5. Ligar

No servidor, dois cliques em **Ligar PokeDecks na rede.bat**. Na primeira vez ele instala o que falta e prepara a versão de produção do site (alguns minutos); depois, cerca de um minuto. No fim aparece:

```
Pronto: http://localhost:3000
Nos outros aparelhos da rede: http://192.168.0.20:3000
```

Abra esse segundo endereço no celular ou em outro computador. Para desligar, **Desligar PokeDecks.bat**.

Dicas:

- **Endereço fixo:** o IP pode mudar quando o roteador reinicia. Na página do roteador, reserve o IP para o servidor (DHCP reservado / IP fixo para o MAC dele).
- **Ligar sozinho:** aperte Win+R, digite `shell:startup` e coloque ali um atalho para `Ligar PokeDecks na rede.bat`. O servidor precisa ter um usuário conectado, porque o Docker Desktop roda na sessão dele.
- **Sem suspensão:** enquanto a fila roda, o Windows não suspende o computador. A tela ainda pode apagar.
- **Código novo:** `git pull` na pasta do projeto, depois Desligar e Ligar na rede. O site é refeito sozinho quando o código muda.

## Contas pela rede

- Cada pessoa cria a conta em **Entrar › Criar conta**, com e-mail e senha. No banco local não há confirmação por e-mail.
- O login por código manda o código para a caixa de testes, que só abre no servidor (`http://127.0.0.1:54324`). Para os outros aparelhos, use senha, ou configure um SMTP de verdade no `.env`.
- Para tornar uma conta administradora, veja [rodar.md](rodar.md#6-conta-de-administrador).

## O que muda pela rede

Pelo endereço `http://IP:3000`, o navegador não considera a página segura (não é https nem o próprio computador), e por isso:

- **Câmera do scanner:** só funciona no próprio servidor. Nos outros aparelhos, use **Enviar foto**: no celular, o botão abre a câmera do mesmo jeito.
- **Notificações no navegador:** não funcionam. Os alertas por e-mail e Telegram seguem normais.
- **Entrar com Google:** não funciona pela rede.

## Como funciona

- O servidor roda a versão de produção do site (`next start`), construída com `NEXT_PUBLIC_SUPABASE_PELO_SITE=1`. Nesse modo, o navegador fala com o banco pelo próprio site, em `/supabase`, e o site repassa só as rotas de dados (`/rest/v1`) e de login (entrar, sair, criar conta, código). As rotas de administração do login ficam de fora.
- Assim, só a porta 3000 precisa estar aberta na rede. As chaves do Supabase local são as mesmas em toda instalação, e por isso as portas do banco ficam fechadas para os outros aparelhos.
- Não abra a porta 3000 no roteador para a internet. O site não tem https nem foi preparado para acesso de fora.

## Linux: o site dorme quando ninguém usa

No Linux (`./pokedecks ligar`), o site não fica ligado o tempo todo. O systemd segura a porta 3010 e, na primeira visita, liga o **porteiro** (`scripts/porteiro.py`), que:

1. liga a API do banco (Kong, PostgREST e login, no Docker) e o servidor Next numa porta interna (3011, só neste computador);
2. mostra a tela "Acordando o PokeDecks…" a quem abriu uma página, e recarrega sozinha quando o site responde (cerca de 2 a 5 segundos);
3. repassa cada requisição com o IP de quem chamou, para o limite de pedidos da Liga continuar valendo por pessoa;
4. depois de 10 minutos sem nenhum acesso, desliga o Next e a API e sai. A porta volta para o systemd.

O banco (Postgres) e a caixa de e-mails de teste ficam sempre ligados: a fila da Liga e a atualização do dia gravam neles com ou sem visitas. Dormindo, o PokeDecks gasta cerca de 230 MB (banco e e-mails) mais a fila; acordado, uns 300 MB a mais.

- Tempo até dormir: `POKEDECKS_OCIOSO_MIN=20 ./pokedecks ligar`
- Situação: `./pokedecks status` (acordado ou dormindo); registro em `.cache/logs/porteiro.log`
- As unidades ficam em `~/.config/systemd/user/pokedecks-porteiro.{socket,service}` e saem com `./pokedecks desligar`
