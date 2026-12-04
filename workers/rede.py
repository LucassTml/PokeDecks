"""Acesso HTTP educado: ritmo por fonte, espera progressiva, robots.txt e arquivo da resposta bruta."""
from __future__ import annotations

import base64
import gzip
import json
import os
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Callable, Iterator, Protocol
from urllib.parse import urlsplit

import httpx
from protego import Protego

from .config import carregar


class FonteBloqueada(RuntimeError):
    """A fonte impediu a coleta. O lote para: não há tentativa de contornar."""


class FonteIndisponivel(RuntimeError):
    """Falha temporária ou resposta inesperada."""


class NaoEncontrado(FonteIndisponivel):
    """O endereço não existe na fonte (HTTP 404)."""


@dataclass(frozen=True)
class Resposta:
    corpo: bytes
    quando: datetime
    status: int

    def json(self):
        return json.loads(self.corpo)


class Arquivo:
    """Camada bruta: um arquivo gzip por fonte e dia, com uma resposta por linha."""

    def __init__(self, pasta: Path | str | None = None):
        padrao = Path.home() / ".cache" / "pokedecks" / "raw"
        self.pasta = Path(pasta or os.getenv("RAW_DIR") or padrao)
        self.trava = threading.Lock()

    def guardar(self, fonte: str, url: str, status: int, corpo: bytes, quando: datetime) -> None:
        linha = json.dumps({"url": url, "status": status, "quando": quando.isoformat(),
                            "corpo": base64.b64encode(corpo).decode()}) + "\n"
        destino = self.pasta / fonte / f"{quando:%Y-%m-%d}.jsonl.gz"
        with self.trava:
            destino.parent.mkdir(parents=True, exist_ok=True)
            # Membros gzip concatenados formam um arquivo válido: dá para acrescentar sem reescrever.
            with destino.open("ab") as saida:
                saida.write(gzip.compress(linha.encode(), mtime=0))

    def ler(self, fonte: str, dia: str) -> Iterator[tuple[str, Resposta]]:
        origem = self.pasta / fonte / f"{dia}.jsonl.gz"
        with gzip.open(origem, "rt", encoding="utf-8") as linhas:
            for linha in linhas:
                item = json.loads(linha)
                yield item["url"], Resposta(base64.b64decode(item["corpo"]),
                                            datetime.fromisoformat(item["quando"]), item["status"])


def _segundos(cabecalho: str, agora: datetime) -> float:
    if cabecalho.isdigit():
        return float(cabecalho)
    try:
        return max(0.0, (parsedate_to_datetime(cabecalho) - agora).total_seconds())
    except (TypeError, ValueError, OverflowError):
        return 0.0


class Ritmo(Protocol):
    """Memória do ritmo entre execuções (ver banco.RitmoBanco)."""
    def ler(self) -> dict | None: ...
    def gravar(self, proxima: datetime, intervalo: float, robots: str | None) -> None: ...


VALIDADE_ROBOTS = timedelta(hours=24)


class Cliente:
    def __init__(self, fonte: str, *, arquivo: Arquivo | None = None, transporte: httpx.BaseTransport | None = None,
                 dormir: Callable[[float], None] = time.sleep, relogio: Callable[[], float] = time.monotonic,
                 arquivar: bool = True, ritmo: Ritmo | None = None):
        geral = carregar("coleta")
        self.cfg = geral["padrao"] | geral["fontes"].get(fonte, {})
        self.fonte, self.arquivo, self.arquivar = fonte, arquivo or Arquivo(), arquivar
        self.dormir, self.relogio = dormir, relogio
        nome = fonte.upper()
        self.agente = os.getenv(f"{nome}_USER_AGENT") or os.getenv("COLETOR_USER_AGENT") or self.cfg["user_agent"]
        pedido = float(os.getenv(f"{nome}_INTERVALO") or self.cfg["intervalo"])
        self.intervalo = max(pedido, self.cfg.get("intervalo_minimo", 0.0))
        cabecalhos = {"User-Agent": self.agente}
        # Credencial de acesso concedida pela própria fonte (ex.: liberação combinada com a Liga).
        if os.getenv(f"{nome}_AUTH_HEADER") and os.getenv(f"{nome}_AUTH_VALUE"):
            cabecalhos[os.environ[f"{nome}_AUTH_HEADER"]] = os.environ[f"{nome}_AUTH_VALUE"]
        self.http = httpx.Client(headers=cabecalhos, timeout=self.cfg["timeout"], transport=transporte)
        self.regras: dict[str, Protego] = {}
        self.bloqueio: str | None = None
        self.proxima = 0.0
        self.trava = threading.Lock()
        self.ritmo, self.robots_salvo = ritmo, None
        salvo = ritmo.ler() if ritmo else None
        if salvo:
            agora = datetime.now(timezone.utc)
            self.intervalo = max(self.intervalo, float(salvo["interval_seconds"]))
            self.proxima = self.relogio() + max(0.0, (salvo["next_at"] - agora).total_seconds())
            if salvo["robots"] is not None and agora - salvo["robots_at"] < VALIDADE_ROBOTS:
                self.robots_salvo = salvo["robots"]

    def _bloquear(self, motivo: str) -> None:
        self.bloqueio = motivo
        raise FonteBloqueada(motivo)

    def _esperar_vez(self) -> None:
        with self.trava:
            agora = self.relogio()
            inicio = max(agora, self.proxima)
            self.proxima = inicio + self.intervalo
        if inicio > agora:
            self.dormir(inicio - agora)
        self._lembrar()

    def _lembrar(self, robots: str | None = None) -> None:
        if self.ritmo:
            espera = max(0.0, self.proxima - self.relogio())
            self.ritmo.gravar(datetime.now(timezone.utc) + timedelta(seconds=espera), self.intervalo, robots)

    def _requisitar(self, url: str) -> Resposta:
        for tentativa in range(self.cfg["tentativas"]):
            if self.bloqueio:
                raise FonteBloqueada(self.bloqueio)
            self._esperar_vez()
            erro, espera = "", self.cfg["espera"] * 2 ** tentativa
            try:
                resposta, corpo = self._baixar(url)
            except httpx.TransportError as falha:
                erro = f"{type(falha).__name__}"
            else:
                quando, status = datetime.now(timezone.utc), resposta.status_code
                if self.arquivar:
                    self.arquivo.guardar(self.fonte, url, status, corpo, quando)
                previa = corpo[:50000].lower()
                desafio = (resposta.headers.get("cf-mitigated") == "challenge" or b"<title>just a moment" in previa
                           or b"_cf_chl_opt" in previa)
                if status in (401, 403) or desafio:
                    self._bloquear(f"A fonte {self.fonte} bloqueou a consulta (HTTP {status}"
                                   f"{', desafio anti-robô' if desafio else ''}). Coleta interrompida.")
                if status != 429 and status < 500:
                    return Resposta(corpo, quando, status)
                erro = f"HTTP {status}"
                espera = max(espera, _segundos(resposta.headers.get("retry-after", ""), quando))
            if espera > self.cfg["espera_maxima"]:
                self._bloquear(f"A fonte {self.fonte} pediu para aguardar {espera:.0f} s. Retomar em outra execução.")
            if tentativa + 1 < self.cfg["tentativas"]:
                with self.trava:
                    self.proxima = max(self.proxima, self.relogio() + espera)
        raise FonteIndisponivel(f"{self.fonte} indisponível após {self.cfg['tentativas']} tentativas ({erro}).")

    def _baixar(self, url: str) -> tuple[httpx.Response, bytes]:
        """Lê em partes para impor o tamanho máximo e um prazo total: um download que goteja não prende o coletor."""
        fim, partes, tamanho = time.monotonic() + self.cfg["prazo_total"], [], 0
        with self.http.stream("GET", url) as resposta:
            for parte in resposta.iter_bytes():
                partes.append(parte)
                tamanho += len(parte)
                if tamanho > self.cfg["max_bytes"]:
                    raise FonteIndisponivel(f"{self.fonte}: resposta maior que o limite configurado.")
                if time.monotonic() > fim:
                    raise httpx.ReadTimeout("prazo total esgotado", request=resposta.request)
        return resposta, b"".join(partes)

    def verificar_acesso(self, url: str) -> None:
        """Confere o robots.txt uma vez por host e adota o intervalo que ele pedir."""
        if self.bloqueio:
            raise FonteBloqueada(self.bloqueio)
        if not self.cfg["robots"]:
            return
        partes = urlsplit(url)
        raiz = f"{partes.scheme}://{partes.netloc}"
        if raiz not in self.regras:
            texto = self.robots_salvo if self.robots_salvo is not None else self._ler_robots(raiz)
            regras = Protego.parse(texto)
            pausa, ritmo = regras.crawl_delay(self.agente), regras.request_rate(self.agente)
            if pausa is not None:
                self.intervalo = max(self.intervalo, float(pausa))
            if ritmo and ritmo.requests:
                self.intervalo = max(self.intervalo, ritmo.seconds / ritmo.requests)
            if self.robots_salvo is None:
                self.proxima = max(self.proxima, self.relogio() + self.intervalo)
                self._lembrar(texto)
            self.regras[raiz] = regras
        if not self.regras[raiz].can_fetch(url, self.agente):
            self._bloquear(f"A rota está proibida pelo robots.txt de {self.fonte}.")

    def _ler_robots(self, raiz: str) -> str:
        resposta = self._requisitar(raiz + "/robots.txt")
        if resposta.status == 404:
            return ""
        if resposta.status != 200 or resposta.corpo.lstrip().startswith(b"<"):
            self._bloquear(f"robots.txt de {self.fonte} indisponível (HTTP {resposta.status}).")
        return resposta.corpo.decode("utf-8-sig", errors="replace")

    def get(self, url: str) -> Resposta:
        self.verificar_acesso(url)
        resposta = self._requisitar(url)
        if resposta.status != 200:
            raise (NaoEncontrado if resposta.status == 404 else FonteIndisponivel)(f"{self.fonte}: {url} respondeu HTTP {resposta.status}.")
        return resposta
