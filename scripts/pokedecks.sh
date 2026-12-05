#!/usr/bin/env bash
# Versão Linux de scripts/pokedecks.ps1: liga ou desliga o PokeDecks neste computador (banco local no Docker,
# site, fila da Liga e atualização do dia), libera o acesso pela rede e exporta ou importa os dados.
# Uso: ./pokedecks ligar|desligar|status|liberar-rede|exportar|importar [arquivo.tgz]
set -uo pipefail

raiz="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
cd "$raiz"
export PATH="$HOME/.local/bin:$PATH"
pasta="$raiz/.cache"
mkdir -p "$pasta/logs"
registro="$pasta/supabase.log"
python="$raiz/.venv/bin/python"
porta="${POKEDECKS_PORTA:-3010}"   # a 3000 deste computador é do Grafana
site="http://localhost:$porta"
volume='supabase_db_pokedecks'
unidades="$HOME/.config/systemd/user"
# Partes do Supabase que só o site usa: dormem junto com ele. O banco e a caixa de e-mails ficam sempre ligados.
api_do_site='supabase_kong_pokedecks supabase_rest_pokedecks supabase_auth_pokedecks'

dizer() { echo "  $*"; }
avisar() { echo -e "  \e[33m$*\e[0m"; }
falhar() { echo; echo -e "  \e[31m$*\e[0m"; exit 1; }
titulo() { echo; echo -e "  \e[36m$*\e[0m"; echo; }
pronto() { echo -e "  \e[32m$*\e[0m"; }

ip_da_rede() { ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit }}'; }
pid_de() { local f="$pasta/$1.pid"; [[ -f $f ]] && kill -0 "$(cat "$f")" 2>/dev/null && cat "$f"; }
porta_ocupada() { ss -ltn "sport = :$porta" | grep -q LISTEN; }

preparar_docker() {
  command -v docker >/dev/null || falhar 'Docker não encontrado.'
  docker info >/dev/null 2>&1 || falhar 'O Docker não está respondendo. Rode: sudo systemctl start docker'
  dizer 'Docker pronto.'
}

# Computador novo: instala as dependências do site e cria o ambiente Python dos workers.
preparar_dependencias() {
  if [[ ! -d node_modules ]]; then
    command -v npm >/dev/null || falhar 'Node.js não encontrado (esperado em ~/.local/bin).'
    dizer 'Instalando as dependências do site (só na primeira vez)...'
    npm install --no-fund --no-audit || falhar 'npm install falhou.'
  fi
  [[ -x $python ]] && return
  dizer 'Criando o ambiente Python (só na primeira vez)...'
  python3 -m venv .venv || falhar 'Não foi possível criar o ambiente Python.'
  "$python" -m pip install --quiet --disable-pip-version-check -r workers/requirements.txt \
    || { rm -rf .venv; falhar 'A instalação das dependências do Python falhou.'; }
}

# As portas do Supabase (54320 a 54329) ficam expostas em 0.0.0.0 pelo Docker; a regra fecha para outros aparelhos.
regra_banco() { sudo -n iptables "$1" DOCKER-USER ! -s 172.16.0.0/12 -p tcp -m conntrack --ctorigdstport 54320:54329 -j DROP 2>/dev/null; }
conferir_firewall() {
  if systemctl is-enabled --quiet pokedecks-firewall.service 2>/dev/null; then
    systemctl is-active --quiet pokedecks-firewall.service || avisar 'A regra que fecha o banco para a rede não está ativa: sudo systemctl restart pokedecks-firewall'
  else
    avisar 'Falta liberar a rede e fechar o banco para outros aparelhos: ./pokedecks liberar-rede (uma vez, pede a senha do sudo).'
  fi
}

ligar_banco() {
  dizer 'Ligando o banco local (na primeira vez o Docker baixa as imagens, e isso demora)...'
  npx supabase start --workdir db >"$registro" 2>&1 || falhar "O banco não ligou. Detalhes em $registro"
  [[ -f .env && -f apps/web/.env.local ]] || npm run -s db:env >/dev/null
  # Aplica migrações novas que tenham chegado com o código.
  npx supabase migration up --workdir db >>"$registro" 2>&1 || falhar "As migrações do banco falharam. Detalhes em $registro"
  # Docker reiniciado recria as cadeias do firewall; a unidade reaplica a regra do banco.
  systemctl is-enabled --quiet pokedecks-firewall.service 2>/dev/null && ! systemctl is-active --quiet pokedecks-firewall.service \
    && sudo -n systemctl restart pokedecks-firewall.service 2>/dev/null
  dizer 'Banco pronto.'
}

# Versão de produção do site, com o banco atrás do próprio site (/supabase). Só refaz quando o código muda.
preparar_build() {
  local id="apps/web/.next/BUILD_ID" marca="$pasta/build.txt" versao
  versao="$(git rev-parse HEAD 2>/dev/null)|$(git status --porcelain -- apps/web 2>/dev/null | tr '\n' ';')"
  if [[ -f $marca && -f $id && "$(cat "$marca")" == "$versao|$(cat "$id")" ]]; then dizer 'Site já preparado.'; return; fi
  dizer 'Preparando o site (1 a 3 minutos, só na primeira vez e quando o código muda)...'
  NEXT_PUBLIC_SUPABASE_PELO_SITE=1 npm run -s build >"$pasta/build.log" 2>&1 || falhar "A preparação do site falhou. Detalhes em $pasta/build.log"
  printf '%s' "$versao|$(cat "$id")" >"$marca"
}

# Porteiro: o systemd segura a porta do site e liga o porteiro na primeira visita. Ele acorda a API do banco e o
# site, mostra a tela "Acordando" e, depois de alguns minutos sem acesso, desliga os dois de novo.
instalar_porteiro() {
  mkdir -p "$unidades"
  cat >"$unidades/pokedecks-porteiro.socket" <<EOF
[Unit]
Description=PokeDecks: porta do site (o porteiro liga o site na primeira visita)

[Socket]
ListenStream=$porta
NoDelay=true

[Install]
WantedBy=sockets.target
EOF
  cat >"$unidades/pokedecks-porteiro.service" <<EOF
[Unit]
Description=PokeDecks: porteiro (acorda o site e a API do banco sob demanda)
Requires=pokedecks-porteiro.socket

[Service]
WorkingDirectory=$raiz
Environment=PATH=$HOME/.local/bin:/usr/local/bin:/usr/bin
Environment=PYTHONUNBUFFERED=1
Environment=POKEDECKS_OCIOSO_MIN=${POKEDECKS_OCIOSO_MIN:-10}
Environment="POKEDECKS_CONTAINERS=$api_do_site"
ExecStart=/usr/bin/python3 $raiz/scripts/porteiro.py
StandardOutput=append:$pasta/logs/porteiro.log
StandardError=append:$pasta/logs/porteiro.log
TimeoutStopSec=40
EOF
  systemctl --user daemon-reload
  systemctl --user enable --now pokedecks-porteiro.socket >/dev/null 2>&1 || falhar 'O systemd não ligou a porta do site.'
  # O site pode ter acabado de ser refeito: um porteiro acordado ainda serviria a versão antiga.
  systemctl --user stop pokedecks-porteiro.service 2>/dev/null
  dizer "Porteiro na porta $porta: o site dorme depois de ${POKEDECKS_OCIOSO_MIN:-10} min sem acesso e acorda na visita seguinte."
}

parar_porteiro() {
  systemctl --user disable --now pokedecks-porteiro.socket >/dev/null 2>&1
  systemctl --user stop pokedecks-porteiro.service >/dev/null 2>&1
}

porteiro_ligado() { systemctl --user is-active --quiet pokedecks-porteiro.socket 2>/dev/null; }

# Roda um comando em segundo plano, numa sessão própria, com registro em .cache/logs/<nome>.log.
abrir() {
  local nome=$1; shift
  if pid_de "$nome" >/dev/null; then dizer "'$nome' já estava rodando."; return; fi
  PYTHONUTF8=1 PYTHONUNBUFFERED=1 setsid nohup bash -c "$*" >>"$pasta/logs/$nome.log" 2>&1 </dev/null &
  echo $! >"$pasta/$nome.pid"
  dizer "'$nome' ligado (registro em .cache/logs/$nome.log)."
}

ligar() {
  titulo 'PokeDecks: ligando para a rede local'
  preparar_dependencias
  preparar_docker
  ligar_banco
  local ip; ip="$(ip_da_rede)"
  # Versão antiga dos atalhos: o site ficava ligado o tempo todo, sem porteiro.
  local pid
  if pid="$(pid_de site)"; then kill -- "-$pid" 2>/dev/null || kill "$pid" 2>/dev/null; rm -f "$pasta/site.pid"; sleep 1; fi
  if ! porteiro_ligado && porta_ocupada; then falhar "A porta $porta está ocupada por outro programa. Use ./pokedecks desligar ou POKEDECKS_PORTA=outra."; fi
  preparar_build
  instalar_porteiro
  # Links dos alertas por e-mail apontam para o endereço que os outros aparelhos usam.
  local endereco=''; [[ -n $ip ]] && endereco="export SITE_URL='http://$ip:$porta';"
  # Se a fila cair (por exemplo, o Docker reiniciou), tenta de novo em 1 minuto. O computador não suspende enquanto ela roda.
  # Sem sessão gráfica ativa, o polkit pode negar o bloqueio da suspensão; aí a fila roda sem ele.
  local acordado=''
  systemd-inhibit --what=sleep --who=PokeDecks --why=teste true 2>/dev/null && acordado="systemd-inhibit --what=sleep --who=PokeDecks --why='Fila da Liga'"
  abrir fila "$endereco while true; do $acordado '$python' -m workers fila; echo 'A fila parou. Nova tentativa em 1 minuto.'; sleep 60; done"
  # Câmbio, preços internacionais, Japão, histórico e cálculos: roda o que venceu e confere de novo a cada hora.
  abrir atualizacao "$endereco while true; do '$python' -m workers diario; echo; echo 'Próxima verificação em 1 hora.'; sleep 3600; done"

  dizer 'Acordando o site pela primeira vez (pode levar um minuto)...'
  local limite=$((SECONDS + 240))
  until curl -sf -o /dev/null --max-time 90 "$site"; do
    ((SECONDS > limite)) && falhar "O site não respondeu. Veja .cache/logs/site.log"
    sleep 2
  done
  echo
  pronto "Pronto: $site"
  if [[ -n $ip ]]; then pronto "Nos outros aparelhos da rede: http://$ip:$porta"
  else avisar 'Não achei o endereço deste computador na rede.'; fi
  conferir_firewall
  dizer 'E-mails de teste (códigos de login e alertas), só neste computador: http://127.0.0.1:54324'
  dizer 'Para desligar tudo: ./pokedecks desligar'
  dizer 'Quando o site acorda e dorme: .cache/logs/porteiro.log'
}

parar_tudo() {
  local nome pid
  parar_porteiro
  for nome in site fila atualizacao; do
    if pid="$(pid_de "$nome")"; then kill -- "-$pid" 2>/dev/null || kill "$pid" 2>/dev/null; dizer "'$nome' parado."; fi
    rm -f "$pasta/$nome.pid"
  done
  # Também para o que foi aberto à mão: workers do PokeDecks e o site desta pasta.
  pkill -f -- "$raiz/.venv/bin/python -m workers" 2>/dev/null
  pkill -f -- "$raiz/node_modules/.bin/next start" 2>/dev/null
  pkill -f -- "$raiz/node_modules/next/dist/bin/next start" 2>/dev/null
  dizer 'Site e coletores parados.'
  if docker info >/dev/null 2>&1; then
    dizer 'Desligando o banco local...'
    npx supabase stop --workdir db >"$registro" 2>&1 || falhar "O banco não desligou. Detalhes em $registro"
  fi
}

desligar() {
  titulo 'PokeDecks: desligando'
  parar_tudo
  echo; pronto 'Pronto. Os dados ficam guardados para a próxima vez.'
}

status() {
  titulo 'PokeDecks: situação'
  local nome
  if ! porteiro_ligado; then dizer 'site: desligado'
  elif systemctl --user is-active --quiet pokedecks-porteiro.service; then dizer 'site: acordado (dorme sozinho sem acessos)'
  else dizer 'site: dormindo (acorda na próxima visita)'; fi
  for nome in fila atualizacao; do
    if pid_de "$nome" >/dev/null; then dizer "$nome: rodando"; else dizer "$nome: parado"; fi
  done
  if docker ps --format '{{.Names}}' | grep -q "^supabase_db_pokedecks$"; then dizer 'banco: ligado'; else dizer 'banco: desligado'; fi
  dizer "site: http://$(ip_da_rede):$porta"
}

# Abre o site para a rede no firewalld e instala a unidade que fecha as portas do banco (54320 a 54329) para outros aparelhos.
liberar_rede() {
  titulo 'PokeDecks: liberando o acesso pela rede local'
  dizer 'O sudo vai pedir a sua senha.'
  sudo -v || falhar 'Sem sudo, nada foi alterado.'
  if systemctl is-active --quiet firewalld; then
    local zona; zona="$(sudo firewall-cmd --get-zone-of-interface="$(ip -4 route get 1.1.1.1 | awk '{for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit }}')" 2>/dev/null || sudo firewall-cmd --get-default-zone)"
    sudo firewall-cmd --quiet --permanent --zone="$zona" --add-port="$porta/tcp" && sudo firewall-cmd --quiet --reload
    dizer "Liberado no firewalld (zona $zona): o site, porta $porta."
  fi
  sudo tee /etc/systemd/system/pokedecks-firewall.service >/dev/null <<EOF
[Unit]
Description=PokeDecks: portas do banco local (54320-54329) só para este computador
After=docker.service firewalld.service
PartOf=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/bin/sh -c 'iptables -C DOCKER-USER ! -s 172.16.0.0/12 -p tcp -m conntrack --ctorigdstport 54320:54329 -j DROP 2>/dev/null || iptables -I DOCKER-USER ! -s 172.16.0.0/12 -p tcp -m conntrack --ctorigdstport 54320:54329 -j DROP'
ExecStop=/bin/sh -c 'iptables -D DOCKER-USER ! -s 172.16.0.0/12 -p tcp -m conntrack --ctorigdstport 54320:54329 -j DROP 2>/dev/null || true'

[Install]
WantedBy=docker.service
EOF
  sudo systemctl daemon-reload && sudo systemctl enable --now pokedecks-firewall.service >/dev/null 2>&1 && sudo systemctl restart pokedecks-firewall.service
  dizer 'Fechado: banco, API e e-mails de teste (portas 54320 a 54329) para qualquer outro aparelho.'
  echo; pronto 'Pronto. Para desfazer: sudo systemctl disable --now pokedecks-firewall e sudo firewall-cmd --permanent --remove-port='"$porta"'/tcp'
}

imagem_do_banco() {
  local img; img="$(docker images --format '{{.Repository}}:{{.Tag}}' | grep -m1 'supabase/postgres:')"
  if [[ -z $img ]]; then
    dizer 'Baixando as imagens do banco (só na primeira vez)...' >&2
    ligar_banco >&2; npx supabase stop --workdir db >"$registro" 2>&1
    img="$(docker images --format '{{.Repository}}:{{.Tag}}' | grep -m1 'supabase/postgres:')"
  fi
  [[ -n $img ]] || falhar 'Imagem do banco não encontrada.'
  echo "$img"
}

# Cópia fiel do banco inteiro num arquivo .tgz em backup/ (o mesmo formato do Windows).
exportar() {
  titulo 'PokeDecks: exportando os dados'
  preparar_docker
  docker volume inspect "$volume" >/dev/null 2>&1 || falhar 'Não há banco do PokeDecks neste computador.'
  local img nome; img="$(imagem_do_banco)"
  dizer 'O PokeDecks precisa ficar desligado durante a cópia.'
  parar_tudo
  mkdir -p backup
  nome="pokedecks-dados-$(date +%Y-%m-%d-%H%M).tgz"
  dizer "Copiando o banco para backup/$nome (alguns minutos)..."
  docker run --rm --user root -v "$volume:/dados:ro" -v "$raiz/backup:/saida" --entrypoint tar "$img" --numeric-owner -czf "/saida/$nome" -C /dados . \
    || falhar 'A cópia falhou.'
  echo; pronto "Pronto: backup/$nome ($(du -m "backup/$nome" | cut -f1) MB)"
  dizer 'Para voltar a usar o PokeDecks: ./pokedecks ligar'
}

importar() {
  titulo 'PokeDecks: importando os dados'
  local arquivo="${1:-$(ls -t backup/pokedecks-dados-*.tgz 2>/dev/null | head -1)}"
  [[ -n $arquivo && -f $arquivo ]] || falhar 'Nenhum arquivo pokedecks-dados-*.tgz na pasta backup.'
  arquivo="$(readlink -f "$arquivo")"
  dizer "Arquivo: $arquivo"
  # Clonado sem o Git LFS, o arquivo é só um ponteiro de texto: baixa o conteúdo de verdade.
  if (($(stat -c %s "$arquivo") < 1024)) && grep -q git-lfs "$arquivo"; then
    dizer 'Baixando o arquivo de dados do GitHub (Git LFS)...'
    git lfs pull --include 'backup/*'
    (($(stat -c %s "$arquivo") >= 1024)) || falhar 'O arquivo de dados não veio do GitHub. Rode: git lfs install && git lfs pull'
  fi
  preparar_dependencias
  preparar_docker
  local img; img="$(imagem_do_banco)"
  parar_tudo
  if docker volume inspect "$volume" >/dev/null 2>&1; then
    avisar 'Os dados atuais do PokeDecks neste computador serão substituídos pelos do arquivo.'
    read -rp '  Digite SUBSTITUIR para continuar: ' resposta
    [[ $resposta == SUBSTITUIR ]] || falhar 'Nada foi alterado.'
    docker volume rm "$volume" >/dev/null || falhar 'Não foi possível apagar o banco atual.'
  fi
  docker volume create "$volume" >/dev/null
  dizer 'Restaurando o banco (alguns minutos)...'
  docker run --rm --user root -v "$volume:/dados" -v "$(dirname "$arquivo"):/entrada:ro" --entrypoint tar "$img" \
    --numeric-owner -xzpf "/entrada/$(basename "$arquivo")" -C /dados \
    || { docker volume rm "$volume" >/dev/null; falhar 'A restauração falhou; nada foi mantido.'; }
  echo; pronto 'Pronto: dados restaurados.'
  dizer 'Agora use: ./pokedecks ligar'
}

case "${1:-}" in
  ligar) ligar ;;
  desligar) desligar ;;
  status) status ;;
  liberar-rede) liberar_rede ;;
  exportar) exportar ;;
  importar) importar "${2:-}" ;;
  *) echo "Uso: $0 ligar|desligar|status|liberar-rede|exportar|importar [arquivo.tgz]"; exit 1 ;;
esac
