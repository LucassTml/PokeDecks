# Liga ou desliga o PokeDecks neste computador: banco local (Docker), site, fila da Liga e atualização do dia.
# Atalhos na pasta do projeto: "Ligar PokeDecks.bat", "Ligar PokeDecks na rede.bat" e "Desligar PokeDecks.bat".
# Em ferramentas\: liberar o acesso pela rede e exportar ou importar os dados. Passo a passo em docs\rede-local.md.
param(
  [Parameter(Mandatory = $true)][ValidateSet('ligar', 'desligar', 'liberar-rede', 'exportar', 'importar')][string]$Acao,
  [switch]$Rede,                                  # ligar: versão de produção aberta para a rede local
  [string]$Arquivo,                               # importar: arquivo .tgz (padrão: o mais novo em backup\)
  [string]$Volume = 'supabase_db_pokedecks',      # importar: volume de destino; outro nome serve para conferir um arquivo
  [switch]$Elevado                                # liberar-rede: já reaberto como administrador
)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz
$pasta = Join-Path $raiz '.cache'
New-Item -ItemType Directory -Force $pasta | Out-Null
$estado = Join-Path $pasta 'processos.json'
$registro = Join-Path $pasta 'supabase.log'
$python = Join-Path $raiz '.venv\Scripts\python.exe'
$porta = 3000
$site = "http://localhost:$porta"
$volumeReal = 'supabase_db_pokedecks'
$shell = if (Get-Command pwsh -ErrorAction SilentlyContinue) { 'pwsh' } else { 'powershell' }

function Dizer([string]$texto) { Write-Host "  $texto" }
function Avisar([string]$texto) { Write-Host "  $texto" -ForegroundColor Yellow }
function Falhar([string]$texto) { Write-Host ''; Write-Host "  $texto" -ForegroundColor Red; exit 1 }
function Titulo([string]$texto) { Write-Host ''; Write-Host "  $texto" -ForegroundColor Cyan; Write-Host '' }
function DockerPronto { try { docker info *> $null; return $LASTEXITCODE -eq 0 } catch { return $false } }
function PortaOcupada { [bool](Get-NetTCPConnection -LocalPort $porta -State Listen -ErrorAction SilentlyContinue) }

function LerProcessos {
  if (-not (Test-Path $estado)) { return @() }
  $lista = Get-Content $estado -Raw | ConvertFrom-Json
  @($lista) | ForEach-Object { $_ } | Where-Object { Get-Process -Id $_.pid -ErrorAction SilentlyContinue }
}

# A conexão com o roteador (a que tem gateway). VPNs e adaptadores virtuais ficam de fora.
function ConexaoDaRede { Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1 }
function IpDaRede { $c = ConexaoDaRede; if ($c) { @($c.IPv4Address)[0].IPAddress } }
function AvisarSeRedePublica {
  $c = ConexaoDaRede
  if ($c -and (Get-NetConnectionProfile -InterfaceIndex $c.InterfaceIndex -ErrorAction SilentlyContinue).NetworkCategory -eq 'Public') {
    Avisar "A rede '$($c.InterfaceAlias)' está marcada como Pública no Windows, e assim o firewall bloqueia os outros aparelhos."
    Avisar 'Mude para Privada em Configurações > Rede e Internet > (sua rede) > Tipo de perfil de rede.'
  }
}

# Abre uma janela minimizada com o título "PokeDecks - <nome>". O comando vai codificado para não sofrer com aspas e espaços.
function Abrir([string]$nome, [string]$comando, [string]$modo = '') {
  $titulo = "PokeDecks - $nome"
  $script = "`$Host.UI.RawUI.WindowTitle = '$titulo'; `$env:PYTHONUTF8 = '1'; Set-Location -LiteralPath '$raiz'; $comando"
  $codificado = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($script))
  $janela = Start-Process -FilePath $shell -ArgumentList "-NoProfile -ExecutionPolicy Bypass -NoExit -EncodedCommand $codificado" -WindowStyle Minimized -PassThru
  Dizer "Janela '$titulo' aberta, minimizada na barra de tarefas."
  [pscustomobject]@{ nome = $nome; pid = $janela.Id; modo = $modo }
}

function PrepararDocker {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Falhar 'Docker não encontrado. Instale o Docker Desktop (docs\rede-local.md).' }
  if (-not (DockerPronto)) {
    $app = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
    if (-not (Test-Path $app)) { Falhar 'Abra o Docker Desktop e rode de novo.' }
    Dizer 'Abrindo o Docker Desktop...'
    Start-Process $app
    $limite = (Get-Date).AddMinutes(4)
    while (-not (DockerPronto)) {
      if ((Get-Date) -gt $limite) { Falhar 'O Docker não ficou pronto em 4 minutos. Abra o Docker Desktop e rode de novo.' }
      Start-Sleep -Seconds 3
    }
  }
  Dizer 'Docker pronto.'
}

# Computador novo: instala as dependências do site e cria o ambiente Python dos workers.
function PrepararDependencias {
  if (-not (Test-Path (Join-Path $raiz 'node_modules'))) {
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Falhar 'Node.js não encontrado. Instale o Node 22 ou mais novo (docs\rede-local.md).' }
    Dizer 'Instalando as dependências do site (só na primeira vez)...'
    npm install --no-fund --no-audit
    if ($LASTEXITCODE) { Falhar 'npm install falhou.' }
  }
  if (Test-Path $python) { return }
  Dizer 'Criando o ambiente Python (só na primeira vez)...'
  if (Get-Command py -ErrorAction SilentlyContinue) { py -3.12 -m venv .venv; if ($LASTEXITCODE) { py -3 -m venv .venv } }
  elseif (Get-Command python -ErrorAction SilentlyContinue) { python -m venv .venv }
  else { Falhar 'Python não encontrado. Instale o Python 3.12 pelo python.org e rode de novo.' }
  if (-not (Test-Path $python)) { Falhar 'Não foi possível criar o ambiente Python. Instale o Python 3.12 e rode de novo.' }
  & $python -m pip install --quiet --disable-pip-version-check -r workers\requirements.txt
  if ($LASTEXITCODE) { Remove-Item .venv -Recurse -Force; Falhar 'A instalação das dependências do Python falhou.' }
}

function LigarBanco {
  Dizer 'Ligando o banco local (na primeira vez o Docker baixa as imagens, e isso demora)...'
  npx supabase start --workdir db *> $registro
  if ($LASTEXITCODE) { Falhar "O banco não ligou. Detalhes em $registro" }
  if (-not (Test-Path '.env') -or -not (Test-Path 'apps\web\.env.local')) { npm run -s db:env | Out-Null }
  # Aplica migrações novas que tenham chegado com o código.
  npx supabase migration up --workdir db *>> $registro
  if ($LASTEXITCODE) { Falhar "As migrações do banco falharam. Detalhes em $registro" }
  Dizer 'Banco pronto.'
}

# Versão de produção do site (o modo de desenvolvimento leva segundos por página), com o banco atrás do próprio
# site, o que serve tanto para este computador quanto para a rede. Só refaz quando o código muda.
function PrepararBuild {
  $id = Join-Path $raiz 'apps\web\.next\BUILD_ID'
  $marca = Join-Path $pasta 'build.txt'
  $cabeca = try { (git rev-parse HEAD 2>$null) } catch { '' }
  $mudancas = try { (git status --porcelain -- apps/web 2>$null) -join ';' } catch { '' }
  $versao = "$cabeca|$mudancas"
  if ((Test-Path $marca) -and (Test-Path $id) -and (Get-Content $marca -Raw) -eq "$versao|$(Get-Content $id -Raw)") {
    Dizer 'Site já preparado.'
    return
  }
  Dizer 'Preparando o site (1 a 3 minutos, só na primeira vez e quando o código muda)...'
  $env:NEXT_PUBLIC_SUPABASE_PELO_SITE = '1'
  npm run -s build *> (Join-Path $pasta 'build.log')
  $falhou = $LASTEXITCODE
  Remove-Item Env:NEXT_PUBLIC_SUPABASE_PELO_SITE
  if ($falhou) { Falhar "A preparação do site falhou. Detalhes em $pasta\build.log" }
  Set-Content $marca "$versao|$(Get-Content $id -Raw)" -NoNewline
}

function Ligar {
  Titulo $(if ($Rede) { 'PokeDecks: ligando para a rede local' } else { 'PokeDecks: ligando' })
  PrepararDependencias
  PrepararDocker
  LigarBanco

  $modo = if ($Rede) { 'rede' } else { 'local' }
  $ip = IpDaRede
  $processos = @(LerProcessos)
  $siteAberto = $processos | Where-Object { $_.nome -eq 'site' }
  if ($siteAberto -and $siteAberto.modo -and $siteAberto.modo -ne $modo) {
    Falhar "O site já está ligado no modo $($siteAberto.modo). Use Desligar PokeDecks.bat e ligue de novo."
  }
  if ($siteAberto) { Dizer 'O site já estava no ar.' }
  elseif (PortaOcupada) {
    if ($Rede) { Falhar "A porta $porta está ocupada por outro programa. Use Desligar PokeDecks.bat (ou feche o programa) e rode de novo." }
    Dizer "O site já estava no ar em $site."
  }
  else {
    PrepararBuild
    $processos += Abrir 'site' "npx next start apps/web -p $porta" $modo
  }

  # Links dos alertas por e-mail apontam para o endereço que os outros aparelhos usam.
  $endereco = if ($Rede -and $ip) { "`$env:SITE_URL = 'http://${ip}:$porta'; " } else { '' }
  if ($processos | Where-Object { $_.nome -eq 'fila' }) { Dizer 'A fila da Liga já estava rodando.' }
  else {
    # Se a fila cair (por exemplo, o Docker reiniciou), tenta de novo em 1 minuto.
    $processos += Abrir 'fila' "${endereco}while (`$true) { & '$python' -m workers fila --acordado; Write-Host 'A fila parou. Nova tentativa em 1 minuto; feche a janela para encerrar.'; Start-Sleep -Seconds 60 }"
  }
  if (-not ($processos | Where-Object { $_.nome -eq 'atualizacao' })) {
    # Câmbio, preços internacionais, Japão, histórico e cálculos: roda o que venceu e confere de novo a cada hora.
    $processos += Abrir 'atualizacao' "${endereco}while (`$true) { & '$python' -m workers diario; Write-Host ''; Write-Host 'Próxima verificação em 1 hora.'; Start-Sleep -Seconds 3600 }"
  }
  $processos | ConvertTo-Json | Set-Content $estado

  Dizer 'Esperando o site responder (a primeira página pode levar um minuto)...'
  $limite = (Get-Date).AddMinutes(4)
  while ($true) {
    try { Invoke-WebRequest $site -UseBasicParsing -TimeoutSec 90 | Out-Null; break }
    catch {
      if ((Get-Date) -gt $limite) { Falhar "O site não respondeu. Veja a janela 'PokeDecks - site'." }
      Start-Sleep -Seconds 2
    }
  }
  Start-Process $site
  Write-Host ''
  Write-Host "  Pronto: $site" -ForegroundColor Green
  if ($Rede) {
    if ($ip) { Write-Host "  Nos outros aparelhos da rede: http://${ip}:$porta" -ForegroundColor Green }
    else { Avisar 'Não achei o endereço deste computador na rede. Confira se ele está conectado ao roteador.' }
    if (-not (Get-NetFirewallRule -Group 'PokeDecks' -ErrorAction SilentlyContinue)) {
      Avisar 'Falta liberar o acesso no firewall: rode uma vez ferramentas\Liberar acesso pela rede.bat.'
    }
    AvisarSeRedePublica
  }
  else { Dizer 'E-mails de teste (códigos de login e alertas): http://127.0.0.1:54324' }
  Dizer 'Para desligar tudo, use "Desligar PokeDecks.bat".'
}

function PararTudo {
  foreach ($p in LerProcessos) { taskkill /T /F /PID $p.pid *> $null; Dizer "Janela '$($p.nome)' fechada." }
  Remove-Item $estado -ErrorAction SilentlyContinue
  # Também para o que foi aberto à mão: workers do PokeDecks e o site desta pasta.
  foreach ($p in Get-CimInstance Win32_Process -Filter "Name like 'python%' or Name = 'node.exe'") {
    $linha = [string]$p.CommandLine
    if ($linha -match '-m workers' -or ($p.Name -eq 'node.exe' -and $linha -like "*$raiz*" -and $linha -match 'next')) {
      taskkill /T /F /PID $p.ProcessId *> $null
    }
  }
  Dizer 'Site e coletores parados.'
  if (DockerPronto) {
    Dizer 'Desligando o banco local...'
    npx supabase stop --workdir db *> $registro
    if ($LASTEXITCODE) { Falhar "O banco não desligou. Detalhes em $registro" }
  }
}

function Desligar {
  Titulo 'PokeDecks: desligando'
  PararTudo
  Write-Host ''
  Write-Host '  Pronto. Os dados ficam guardados para a próxima vez.' -ForegroundColor Green
  Dizer 'O Docker Desktop continua aberto; feche-o se quiser liberar memória.'
}

# Firewall: abre só o site (porta 3000) para a rede privada e fecha as portas do banco para qualquer outro aparelho.
function LiberarRede {
  Titulo 'PokeDecks: liberando o acesso pela rede local'
  $admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if (-not $admin) {
    Dizer 'O Windows vai pedir permissão de administrador para mudar o firewall.'
    try { $p = Start-Process $shell -Verb RunAs -Wait -PassThru -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" liberar-rede -Elevado" }
    catch { Falhar 'Sem a permissão de administrador, nada foi alterado.' }
    exit $p.ExitCode
  }
  Remove-NetFirewallRule -Group 'PokeDecks' -ErrorAction SilentlyContinue
  New-NetFirewallRule -Group 'PokeDecks' -DisplayName 'PokeDecks - site na rede local' -Direction Inbound -Protocol TCP `
    -LocalPort $porta -Action Allow -Profile Private -RemoteAddress LocalSubnet | Out-Null
  # As portas do Supabase (API 54321, Postgres 54322, e-mails 54324...) continuam abertas para este computador.
  New-NetFirewallRule -Group 'PokeDecks' -DisplayName 'PokeDecks - banco só neste computador' -Direction Inbound -Protocol TCP `
    -LocalPort 54320-54329 -Action Block -Profile Any | Out-Null
  Dizer "Liberado: o site (porta $porta) para aparelhos da mesma rede privada."
  Dizer 'Fechado: banco, API e e-mails de teste (portas 54320 a 54329) para qualquer outro aparelho.'
  AvisarSeRedePublica
  Write-Host ''
  Write-Host '  Pronto. Para desfazer: Remove-NetFirewallRule -Group PokeDecks (como administrador).' -ForegroundColor Green
  if ($Elevado) { Read-Host '  Pressione Enter para fechar' | Out-Null }
}

function ImagemDoBanco {
  $imagem = docker images --format '{{.Repository}}:{{.Tag}}' | Where-Object { $_ -match 'supabase/postgres:' } | Select-Object -First 1
  if (-not $imagem) {
    Dizer 'Baixando as imagens do banco (só na primeira vez)...'
    LigarBanco
    npx supabase stop --workdir db *> $registro
    $imagem = docker images --format '{{.Repository}}:{{.Tag}}' | Where-Object { $_ -match 'supabase/postgres:' } | Select-Object -First 1
  }
  if (-not $imagem) { Falhar 'Imagem do banco não encontrada.' }
  $imagem
}
function VolumeExiste([string]$nome) { docker volume inspect $nome *> $null; $LASTEXITCODE -eq 0 }

# Cópia fiel do banco inteiro (catálogo, preços, leituras da Liga, contas e carteiras) num arquivo .tgz.
function Exportar {
  Titulo 'PokeDecks: exportando os dados'
  PrepararDocker
  if (-not (VolumeExiste $volumeReal)) { Falhar 'Não há banco do PokeDecks neste computador.' }
  $imagem = ImagemDoBanco
  Dizer 'O PokeDecks precisa ficar desligado durante a cópia.'
  PararTudo
  $destino = Join-Path $raiz 'backup'
  New-Item -ItemType Directory -Force $destino | Out-Null
  $nome = "pokedecks-dados-$(Get-Date -Format 'yyyy-MM-dd-HHmm').tgz"
  Dizer "Copiando o banco para backup\$nome (alguns minutos)..."
  docker run --rm --user root -v "${volumeReal}:/dados:ro" -v "${destino}:/saida" --entrypoint tar $imagem --numeric-owner -czf "/saida/$nome" -C /dados .
  if ($LASTEXITCODE) { Falhar 'A cópia falhou.' }
  $tamanho = [math]::Round((Get-Item (Join-Path $destino $nome)).Length / 1MB)
  Write-Host ''
  Write-Host "  Pronto: backup\$nome ($tamanho MB)" -ForegroundColor Green
  Dizer 'Para mandar ao GitHub: apague de backup\ as cópias antigas e rode git add -A backup, git commit e git push.'
  Dizer 'No outro computador, depois do git pull, rode ferramentas\Importar dados.bat (docs\rede-local.md).'
  Dizer 'Para voltar a usar o PokeDecks aqui, use Ligar PokeDecks.bat.'
}

function Importar {
  Titulo 'PokeDecks: importando os dados'
  if (-not $Arquivo) {
    $Arquivo = Get-ChildItem (Join-Path $raiz 'backup') -Filter 'pokedecks-dados-*.tgz' -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
  }
  if (-not $Arquivo -or -not (Test-Path $Arquivo)) { Falhar 'Nenhum arquivo pokedecks-dados-*.tgz na pasta backup.' }
  $Arquivo = (Resolve-Path $Arquivo).Path
  Dizer "Arquivo: $Arquivo"
  # Clonado sem o Git LFS, o arquivo é só um ponteiro de texto: baixa o conteúdo de verdade.
  if ((Get-Item $Arquivo).Length -lt 1024 -and (Get-Content $Arquivo -Raw) -match 'git-lfs') {
    Dizer 'Baixando o arquivo de dados do GitHub (Git LFS)...'
    git lfs pull --include 'backup/*'
    if ($LASTEXITCODE -or (Get-Item $Arquivo).Length -lt 1024) { Falhar 'O arquivo de dados não veio do GitHub. Instale o Git LFS (vem com o Git para Windows) e rode: git lfs pull' }
  }
  PrepararDependencias
  PrepararDocker
  $imagem = ImagemDoBanco
  if ($Volume -eq $volumeReal) {
    PararTudo
    if (VolumeExiste $volumeReal) {
      Avisar 'Os dados atuais do PokeDecks neste computador serão substituídos pelos do arquivo.'
      if ((Read-Host '  Digite SUBSTITUIR para continuar') -cne 'SUBSTITUIR') { Falhar 'Nada foi alterado.' }
      docker volume rm $volumeReal *> $null
      if ($LASTEXITCODE) { Falhar 'Não foi possível apagar o banco atual. Feche o Docker Desktop, abra de novo e repita.' }
    }
  }
  elseif (VolumeExiste $Volume) { Falhar "O volume $Volume já existe." }
  docker volume create $Volume *> $null
  Dizer 'Restaurando o banco (alguns minutos)...'
  $origem = Split-Path -Parent $Arquivo
  docker run --rm --user root -v "${Volume}:/dados" -v "${origem}:/entrada:ro" --entrypoint tar $imagem --numeric-owner -xzpf "/entrada/$(Split-Path -Leaf $Arquivo)" -C /dados
  if ($LASTEXITCODE) { docker volume rm $Volume *> $null; Falhar 'A restauração falhou; nada foi mantido.' }
  Write-Host ''
  Write-Host '  Pronto: dados restaurados.' -ForegroundColor Green
  if ($Volume -eq $volumeReal) { Dizer 'Agora use Ligar PokeDecks na rede.bat (ou Ligar PokeDecks.bat).' }
}

switch ($Acao) {
  'ligar' { Ligar }
  'desligar' { Desligar }
  'liberar-rede' { LiberarRede }
  'exportar' { Exportar }
  'importar' { Importar }
}
