# Liga ou desliga o PokeDecks neste computador: banco local (Docker), site, fila da Liga e atualização do dia.
# Use pelos atalhos "Ligar PokeDecks.bat" e "Desligar PokeDecks.bat", na pasta do projeto.
param([Parameter(Mandatory = $true)][ValidateSet('ligar', 'desligar')][string]$Acao)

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
$shell = if (Get-Command pwsh -ErrorAction SilentlyContinue) { 'pwsh' } else { 'powershell' }

function Dizer([string]$texto) { Write-Host "  $texto" }
function Falhar([string]$texto) { Write-Host ''; Write-Host "  $texto" -ForegroundColor Red; exit 1 }
function DockerPronto { try { docker info *> $null; return $LASTEXITCODE -eq 0 } catch { return $false } }
function PortaOcupada { [bool](Get-NetTCPConnection -LocalPort $porta -State Listen -ErrorAction SilentlyContinue) }

function LerProcessos {
  if (-not (Test-Path $estado)) { return @() }
  $lista = Get-Content $estado -Raw | ConvertFrom-Json
  @($lista) | ForEach-Object { $_ } | Where-Object { Get-Process -Id $_.pid -ErrorAction SilentlyContinue }
}

# Abre uma janela minimizada com o título "PokeDecks - <nome>". O comando vai codificado para não sofrer com aspas e espaços.
function Abrir([string]$nome, [string]$comando) {
  $titulo = "PokeDecks - $nome"
  $script = "`$Host.UI.RawUI.WindowTitle = '$titulo'; `$env:PYTHONUTF8 = '1'; Set-Location -LiteralPath '$raiz'; $comando"
  $codificado = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($script))
  $janela = Start-Process -FilePath $shell -ArgumentList "-NoProfile -ExecutionPolicy Bypass -NoExit -EncodedCommand $codificado" -WindowStyle Minimized -PassThru
  Dizer "Janela '$titulo' aberta, minimizada na barra de tarefas."
  [pscustomobject]@{ nome = $nome; pid = $janela.Id }
}

function Ligar {
  Write-Host ''
  Write-Host '  PokeDecks: ligando' -ForegroundColor Cyan
  Write-Host ''
  if (-not (Test-Path $python)) { Falhar 'Ambiente Python (.venv) não encontrado. Faça a instalação de docs\rodar.md uma vez.' }
  if (-not (Test-Path (Join-Path $raiz 'node_modules'))) {
    Dizer 'Instalando as dependências do site (só na primeira vez)...'
    npm install
    if ($LASTEXITCODE) { Falhar 'npm install falhou.' }
  }

  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Falhar 'Docker não encontrado. Instale o Docker Desktop.' }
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

  Dizer 'Ligando o banco local...'
  npx supabase start --workdir db *> $registro
  if ($LASTEXITCODE) { Falhar "O banco não ligou. Detalhes em $registro" }
  if (-not (Test-Path '.env') -or -not (Test-Path 'apps\web\.env.local')) { npm run -s db:env | Out-Null }
  # Aplica migrações novas que tenham chegado com o código.
  npx supabase migration up --workdir db *>> $registro
  if ($LASTEXITCODE) { Falhar "As migrações do banco falharam. Detalhes em $registro" }
  Dizer 'Banco pronto.'

  $processos = @(LerProcessos)
  if (PortaOcupada) { Dizer "O site já estava no ar em $site." }
  else { $processos += Abrir 'site' 'npm run dev' }
  if ($processos | Where-Object { $_.nome -eq 'fila' }) { Dizer 'A fila da Liga já estava rodando.' }
  else {
    # Se a fila cair (por exemplo, o Docker reiniciou), tenta de novo em 1 minuto.
    $processos += Abrir 'fila' "while (`$true) { & '$python' -m workers fila --acordado; Write-Host 'A fila parou. Nova tentativa em 1 minuto; feche a janela para encerrar.'; Start-Sleep -Seconds 60 }"
  }
  if (-not ($processos | Where-Object { $_.nome -eq 'atualizacao' })) {
    # Câmbio, preços internacionais, Japão, histórico e cálculos: roda o que venceu e confere de novo a cada hora.
    $processos += Abrir 'atualizacao' "while (`$true) { & '$python' -m workers diario; Write-Host ''; Write-Host 'Próxima verificação em 1 hora.'; Start-Sleep -Seconds 3600 }"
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
  Dizer 'E-mails de teste (códigos de login e alertas): http://127.0.0.1:54324'
  Dizer 'Para desligar tudo, use "Desligar PokeDecks.bat".'
}

function Desligar {
  Write-Host ''
  Write-Host '  PokeDecks: desligando' -ForegroundColor Cyan
  Write-Host ''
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

  Dizer 'Desligando o banco local...'
  npx supabase stop --workdir db *> $registro
  if ($LASTEXITCODE) { Falhar "O banco não desligou. Detalhes em $registro" }
  Write-Host ''
  Write-Host '  Pronto. Os dados ficam guardados para a próxima vez.' -ForegroundColor Green
  Dizer 'O Docker Desktop continua aberto; feche-o se quiser liberar memória.'
}

if ($Acao -eq 'ligar') { Ligar } else { Desligar }
