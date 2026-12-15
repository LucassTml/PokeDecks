#!/usr/bin/env python3
"""Porteiro do PokeDecks: fica na porta pública do site e só acorda o site quando alguém chega.

Dormindo, nada do site roda: o systemd segura a porta (pokedecks-porteiro.socket) e liga este processo na primeira
conexão. Aí o porteiro liga a API do banco (Kong, PostgREST e login, no Docker) e o servidor Next numa porta interna,
mostra a tela "Acordando" a quem abre uma página e repassa tudo assim que o site responde. Depois de alguns minutos
sem nenhum acesso, desliga o Next e a API e sai; o systemd volta a segurar a porta.

O banco (Postgres) e a caixa de e-mails de teste ficam sempre ligados: a fila da Liga e a atualização do dia gravam
neles o tempo todo, com ou sem visitas.

Só biblioteca padrão. Configuração por variáveis de ambiente (veja CONFIG abaixo).
"""
from __future__ import annotations

import asyncio
import json
import os
import signal
import ipaddress
import socket
import sys
import time
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
CONFIG = {
    "porta": int(os.getenv("POKEDECKS_PORTA", "3010")),               # usada só fora do systemd
    "porta_site": int(os.getenv("POKEDECKS_PORTA_SITE", "3011")),     # Next, só para este computador
    "ocioso": float(os.getenv("POKEDECKS_OCIOSO_MIN", "10")) * 60,    # sem acesso por este tempo: dorme
    "api": os.getenv("POKEDECKS_API", "http://127.0.0.1:54321"),
    "containers": os.getenv("POKEDECKS_CONTAINERS", "supabase_kong_pokedecks supabase_rest_pokedecks supabase_auth_pokedecks").split(),
    "prazo": float(os.getenv("POKEDECKS_PRAZO_ACORDAR", "120")),
}
ESTADO = "/__acordando/estado"
# Leitura do cabeçalho de uma requisição: o bastante para qualquer navegador, pouco para alguém prender o porteiro.
MAX_CABECALHO = 64 * 1024


def log(*partes: object) -> None:
    print(time.strftime("%H:%M:%S"), *partes, flush=True)


class Porteiro:
    def __init__(self) -> None:
        self.pronto = asyncio.Event()
        self.trava = asyncio.Lock()
        self.site: asyncio.subprocess.Process | None = None
        self.acordando: asyncio.Task | None = None
        self.falha = ""
        self.ultimo = time.monotonic()
        self.conexoes: set[asyncio.StreamWriter] = set()

    # ---------- acordar e dormir ----------

    def acordar(self) -> None:
        if self.pronto.is_set() or (self.acordando and not self.acordando.done()):
            return
        self.falha = ""
        self.acordando = asyncio.create_task(self._acordar())

    async def _acordar(self) -> None:
        async with self.trava:
            inicio = time.monotonic()
            try:
                log("acordando: API do banco")
                await self._docker("start", *CONFIG["containers"])
                await self._esperar_http(CONFIG["api"] + "/rest/v1/", inicio)
                log("acordando: site")
                self.site = await asyncio.create_subprocess_exec(
                    "node", str(RAIZ / "node_modules/next/dist/bin/next"), "start", "apps/web",
                    "-H", "127.0.0.1", "-p", str(CONFIG["porta_site"]),
                    cwd=RAIZ, start_new_session=True, env={**os.environ, "NODE_ENV": "production"})
                await self._esperar_http(f"http://127.0.0.1:{CONFIG['porta_site']}/", inicio)
                self.ultimo = time.monotonic()
                self.pronto.set()
                log(f"pronto em {time.monotonic() - inicio:.1f} s")
            except Exception as erro:  # noqa: BLE001 - qualquer falha vira mensagem na tela e no registro
                self.falha = str(erro) or erro.__class__.__name__
                log("falhou ao acordar:", self.falha)
                await self._parar_site()

    async def dormir(self) -> None:
        async with self.trava:
            log("dormindo: sem acessos há", int(time.monotonic() - self.ultimo), "s")
            self.pronto.clear()
            for escritor in list(self.conexoes):
                escritor.close()
            await self._parar_site()
            await self._docker("stop", "-t", "10", *CONFIG["containers"])

    async def _parar_site(self) -> None:
        processo, self.site = self.site, None
        if not processo or processo.returncode is not None:
            return
        try:
            os.killpg(processo.pid, signal.SIGTERM)
            await asyncio.wait_for(processo.wait(), 15)
        except (ProcessLookupError, asyncio.TimeoutError):
            try:
                os.killpg(processo.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass

    async def _docker(self, *args: str) -> None:
        if not CONFIG["containers"]:
            return
        processo = await asyncio.create_subprocess_exec("docker", *args, stdout=asyncio.subprocess.DEVNULL,
                                                        stderr=asyncio.subprocess.PIPE)
        _, erro = await processo.communicate()
        if processo.returncode:
            raise RuntimeError(f"docker {args[0]}: {erro.decode(errors='replace').strip()}")

    async def _esperar_http(self, url: str, inicio: float) -> None:
        """Espera o endereço responder qualquer coisa em HTTP. O site também morre se o processo cair."""
        host, _, resto = url.removeprefix("http://").partition("/")
        nome, _, porta = host.partition(":")
        while True:
            if self.site and self.site.returncode is not None:
                raise RuntimeError(f"o servidor do site parou (código {self.site.returncode}); veja .cache/logs/porteiro.log")
            if time.monotonic() - inicio > CONFIG["prazo"]:
                raise RuntimeError(f"{url} não respondeu em {CONFIG['prazo']:.0f} s")
            try:
                leitor, escritor = await asyncio.wait_for(asyncio.open_connection(nome, int(porta or 80)), 2)
                escritor.write(f"GET /{resto} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n".encode())
                await escritor.drain()
                linha = await asyncio.wait_for(leitor.readline(), 60)
                escritor.close()
                if linha.startswith(b"HTTP/"):
                    return
            except (OSError, asyncio.TimeoutError):
                pass
            await asyncio.sleep(0.4)

    async def vigiar(self, ativado: bool) -> None:
        """Dorme depois do tempo ocioso. Ativado pelo systemd, também sai: a porta volta para o socket."""
        while True:
            await asyncio.sleep(15)
            parado = time.monotonic() - self.ultimo
            if parado < CONFIG["ocioso"] or (self.acordando and not self.acordando.done()):
                continue
            if self.pronto.is_set() or self.site:
                await self.dormir()
            if ativado:
                log("saindo; o systemd segura a porta até o próximo acesso")
                os._exit(0)

    # ---------- conexões ----------

    async def atender(self, leitor: asyncio.StreamReader, escritor: asyncio.StreamWriter) -> None:
        self.conexoes.add(escritor)
        self.ultimo = time.monotonic()
        ip = (escritor.get_extra_info("peername") or ("",))[0].removeprefix("::ffff:")
        try:
            cabecalho = await asyncio.wait_for(leitor.readuntil(b"\r\n\r\n"), 30)
            linha, _, _ = cabecalho.partition(b"\r\n")
            partes = linha.split(b" ")
            metodo, caminho = (partes + [b"", b""])[:2]
            if caminho == ESTADO.encode():
                return await self._estado(escritor)
            if not self.pronto.is_set():
                self.acordar()
                if metodo == b"GET" and b"text/html" in _campo(cabecalho, b"accept"):
                    return await self._tela(escritor)
                try:
                    await asyncio.wait_for(self.pronto.wait(), CONFIG["prazo"])
                except asyncio.TimeoutError:
                    return await self._resposta(escritor, 503, "text/plain; charset=utf-8", "O PokeDecks não acordou a tempo.".encode())
            await self._repassar(cabecalho, leitor, escritor, ip)
        except (asyncio.IncompleteReadError, asyncio.LimitOverrunError, asyncio.TimeoutError, ConnectionError):
            pass
        finally:
            self.conexoes.discard(escritor)
            self.ultimo = time.monotonic()
            escritor.close()

    async def _repassar(self, cabecalho: bytes, leitor, escritor, ip: str) -> None:
        try:
            site_leitor, site_escritor = await asyncio.open_connection("127.0.0.1", CONFIG["porta_site"])
        except OSError:
            self.pronto.clear()
            self.acordar()
            return await self._resposta(escritor, 502, "text/plain; charset=utf-8", "O site está reiniciando. Recarregue a página.".encode())
        await asyncio.gather(self._ida(cabecalho, leitor, site_escritor, ip), self._volta(site_leitor, escritor),
                             return_exceptions=True)
        site_escritor.close()

    async def _ida(self, cabecalho: bytes, leitor, destino, ip: str) -> None:
        """Navegador → site, requisição por requisição, para marcar cada uma com o IP de quem chamou.
        O Next repassa esse IP ao banco, que limita os pedidos de leitura da Liga por pessoa."""
        try:
            while True:
                destino.write(_com_ip(cabecalho, ip))
                corpo = _campo(cabecalho, b"content-length")
                cru = b"chunked" in _campo(cabecalho, b"transfer-encoding") or b"upgrade" in _campo(cabecalho, b"connection")
                if cru:
                    # Corpo em partes ou WebSocket (raros aqui): o resto da conexão segue sem separar requisições.
                    while dados := await leitor.read(65536):
                        self.ultimo = time.monotonic()
                        destino.write(dados)
                        await destino.drain()
                    break
                falta = int(corpo) if corpo.isdigit() else 0
                while falta:
                    dados = await leitor.read(min(falta, 65536))
                    if not dados:
                        return
                    falta -= len(dados)
                    destino.write(dados)
                await destino.drain()
                cabecalho = await leitor.readuntil(b"\r\n\r\n")
                self.ultimo = time.monotonic()
        except (asyncio.IncompleteReadError, asyncio.LimitOverrunError, ConnectionError):
            pass
        finally:
            if destino.can_write_eof():
                try:
                    destino.write_eof()
                except OSError:
                    pass

    async def _volta(self, leitor, destino) -> None:
        try:
            while dados := await leitor.read(65536):
                self.ultimo = time.monotonic()
                destino.write(dados)
                await destino.drain()
        except ConnectionError:
            pass
        finally:
            destino.close()

    async def _estado(self, escritor) -> None:
        if not self.pronto.is_set() and not self.falha:
            self.acordar()
        corpo = json.dumps({"pronto": self.pronto.is_set(), "falha": self.falha}).encode()
        await self._resposta(escritor, 200, "application/json", corpo)

    async def _tela(self, escritor) -> None:
        await self._resposta(escritor, 200, "text/html; charset=utf-8", TELA.encode())

    async def _resposta(self, escritor, status: int, tipo: str, corpo: bytes) -> None:
        nome = {200: "OK", 502: "Bad Gateway", 503: "Service Unavailable"}[status]
        escritor.write(f"HTTP/1.1 {status} {nome}\r\nContent-Type: {tipo}\r\nContent-Length: {len(corpo)}\r\n"
                       "Cache-Control: no-store\r\nConnection: close\r\n\r\n".encode() + corpo)
        await escritor.drain()


def _campo(cabecalho: bytes, nome: bytes) -> bytes:
    for linha in cabecalho.split(b"\r\n")[1:]:
        chave, _, valor = linha.partition(b":")
        if chave.strip().lower() == nome:
            return valor.strip().lower()
    return b""


def _com_ip(cabecalho: bytes, ip: str) -> bytes:
    """Troca qualquer X-Forwarded-For vindo do navegador pelo IP real da conexão.
    Pelo Tailscale Funnel a conexão vem do tailscaled local, que já troca o X-Forwarded-For pelo IP do visitante."""
    if ip in ("127.0.0.1", "::1") and _campo(cabecalho, b"tailscale-funnel-request"):
        visitante = _campo(cabecalho, b"x-forwarded-for").decode("latin-1").split(",")[0].strip()
        try:
            ip = str(ipaddress.ip_address(visitante))
        except ValueError:
            pass
    linhas = [l for l in cabecalho[:-4].split(b"\r\n") if not l.lower().startswith((b"x-forwarded-for:", b"x-real-ip:"))]
    linhas.insert(1, f"X-Forwarded-For: {ip}".encode())
    return b"\r\n".join(linhas) + b"\r\n\r\n"


def soquete_do_systemd() -> socket.socket | None:
    if os.getenv("LISTEN_PID") != str(os.getpid()) or int(os.getenv("LISTEN_FDS", "0")) < 1:
        return None
    return socket.socket(fileno=3)


async def principal() -> None:
    porteiro = Porteiro()
    herdado = soquete_do_systemd()
    if herdado:
        servidor = await asyncio.start_server(porteiro.atender, sock=herdado, limit=MAX_CABECALHO)
    else:
        servidor = await asyncio.start_server(porteiro.atender, "0.0.0.0", CONFIG["porta"], limit=MAX_CABECALHO)
    log(f"porteiro na porta {servidor.sockets[0].getsockname()[1]}{' (systemd)' if herdado else ''};"
        f" dorme após {CONFIG['ocioso'] / 60:.0f} min sem acesso")
    laco = asyncio.get_running_loop()
    parar = asyncio.Event()
    for sinal in (signal.SIGTERM, signal.SIGINT):
        laco.add_signal_handler(sinal, parar.set)
    porteiro.acordar()  # quem ativou o porteiro já está esperando
    vigia = asyncio.create_task(porteiro.vigiar(bool(herdado)))
    await parar.wait()
    vigia.cancel()
    servidor.close()
    await porteiro.dormir()


TELA = """<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PokeDecks</title>
<style>
:root { color-scheme: light; --bg: #fafafa; --surface: #fff; --line: #e4e6e9; --ink: #16181c; --ink-2: #565c65; --accent: #2f54c8; --bad: #b42323; }
@media (prefers-color-scheme: dark) {
  :root { color-scheme: dark; --bg: #0f1114; --surface: #16181c; --line: #2b2f36; --ink: #f1f2f4; --ink-2: #b1b7c0; --accent: #8fa8ff; --bad: #ff8a8a; }
}
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 16px; background: var(--bg); color: var(--ink);
  font: 16px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
main { width: 100%; max-width: 360px; text-align: center; }
.bola { width: 64px; height: 64px; margin: 0 auto 24px; border-radius: 50%; border: 4px solid var(--ink); position: relative; overflow: hidden;
  background: linear-gradient(var(--accent) 0 46%, var(--ink) 46% 54%, var(--surface) 54%); animation: balanca 1.4s ease-in-out infinite; transform-origin: 50% 90%; }
.bola::after { content: ""; position: absolute; left: 50%; top: 50%; width: 18px; height: 18px; margin: -9px 0 0 -9px; border-radius: 50%;
  background: var(--surface); border: 4px solid var(--ink); }
@keyframes balanca { 0%, 100% { transform: rotate(0); } 20% { transform: rotate(-16deg); } 40% { transform: rotate(14deg); } 60% { transform: rotate(-6deg); } 80% { transform: rotate(0); } }
@media (prefers-reduced-motion: reduce) { .bola { animation: none; } }
h1 { margin: 0 0 8px; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; }
p { margin: 0; color: var(--ink-2); font-size: 14px; }
.barra { height: 4px; margin: 24px auto 0; max-width: 200px; border-radius: 4px; background: var(--line); overflow: hidden; }
.barra i { display: block; height: 100%; width: 0; background: var(--accent); border-radius: 4px; transition: width .6s ease; }
.erro { color: var(--bad); margin-top: 16px; }
button { margin-top: 16px; min-height: 40px; padding: 0 16px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--ink); font: inherit; cursor: pointer; }
</style>
</head>
<body>
<main role="status" aria-live="polite">
  <div class="bola" aria-hidden="true"></div>
  <h1>Acordando o PokeDecks…</h1>
  <p id="texto">O site dorme quando ninguém está usando, para gastar menos memória. Leva só alguns segundos.</p>
  <div class="barra" aria-hidden="true"><i id="barra"></i></div>
  <p class="erro" id="erro" hidden></p>
  <button id="tentar" type="button" hidden onclick="location.reload()">Tentar de novo</button>
</main>
<script>
(function () {
  var inicio = Date.now(), barra = document.getElementById('barra');
  function passo() {
    var s = (Date.now() - inicio) / 1000;
    barra.style.width = Math.min(92, 100 * (1 - Math.exp(-s / 6))) + '%';
    fetch('/__acordando/estado', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (e) {
      if (e.pronto) { barra.style.width = '100%'; location.reload(); return; }
      if (e.falha) { mostrarErro('Não foi possível ligar o site: ' + e.falha); return; }
      if (s > 130) { mostrarErro('Está demorando mais que o normal.'); return; }
      setTimeout(passo, 700);
    }).catch(function () { setTimeout(passo, 1500); });
  }
  function mostrarErro(texto) {
    var erro = document.getElementById('erro');
    erro.textContent = texto; erro.hidden = false; document.getElementById('tentar').hidden = false;
  }
  passo();
})();
</script>
</body>
</html>
"""

if __name__ == "__main__":
    try:
        asyncio.run(principal())
    except KeyboardInterrupt:
        sys.exit(0)
