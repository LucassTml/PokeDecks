"""Cada fonte é um adapter isolado com a mesma interface."""
from typing import Iterable, Protocol

from ..modelos import Colecao, LeituraPreco


class Adapter(Protocol):
    fonte: str

    def buscar_catalogo(self) -> Iterable[Colecao]: ...

    def buscar_precos(self, alvo: str) -> list[LeituraPreco]: ...
