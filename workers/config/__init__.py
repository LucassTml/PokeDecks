"""Configuração em TOML: limites e pesos ficam aqui, nunca no meio do código."""
from __future__ import annotations

import os
import tomllib
from functools import cache
from pathlib import Path
from typing import Any

PASTA = Path(__file__).parent
RAIZ = PASTA.parents[1]


@cache
def carregar(nome: str) -> dict[str, Any]:
    with (PASTA / f"{nome}.toml").open("rb") as arquivo:
        return tomllib.load(arquivo)


def carregar_env() -> None:
    """Lê .env da raiz sem sobrescrever o que já está no ambiente."""
    caminho = RAIZ / ".env"
    if not caminho.exists():
        return
    for linha in caminho.read_text(encoding="utf-8").splitlines():
        chave, separador, valor = linha.strip().partition("=")
        if separador and not chave.startswith("#") and valor.strip():   # vazio vale como não definida
            os.environ.setdefault(chave.strip(), valor.strip().strip('"'))
