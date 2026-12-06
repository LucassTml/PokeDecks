"""pokemontcg.io: coleções e cartas em inglês, com logo e imagem. Serve de reserva quando o TCGdex não tem a foto
de uma carta ou o logo de uma coleção. As imagens ficam em images.scrydex.com.

A API é aberta (sem chave, com limite por hora): uma requisição pela lista de coleções e uma por coleção.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import date

from ..rede import Cliente

API = "https://api.pokemontcg.io/v2"
IMAGENS = "https://images.scrydex.com/pokemon/"


def normalizar(nome: str) -> str:
    aberto = unicodedata.normalize("NFKD", nome.casefold().replace("&", "and"))
    return "".join(c for c in aberto if c.isalnum())


def numero(valor: str) -> str:
    """'065' e '65' são o mesmo número; letras ficam como estão ('B', 'TG01')."""
    local = valor.split("/")[0].strip().upper()
    return str(int(local)) if local.isdigit() else re.sub(r"^([A-Z]+)0*(\d)", r"\1\2", local)


# Nomes que o TCGdex e o pokemontcg.io escrevem diferente (TCGdex → pokemontcg.io).
APELIDOS = {"svpblackstarpromos": "scarletandvioletblackstarpromos", "scarletandvioletenergy": "scarletandvioletenergies",
            "30thclassiccollection": "30thcelebrationclassiccollection", "swshblackstarpromos": "swshblackstarpromos"}


def corresponder(colecoes: list[dict], nome_en: str | None, lancamento: date | None) -> dict | None:
    """Coleção em inglês de mesmo nome; sem nome em inglês, a única lançada no mesmo dia. Com nome e sem par, nenhuma:
    promos e coleções especiais saem no mesmo dia da principal e ganhariam o logo dela."""
    if nome_en:
        alvo = APELIDOS.get(normalizar(nome_en), normalizar(nome_en))
        return next((c for c in colecoes if normalizar(c["name"]) == alvo), None)
    if lancamento:
        mesmo_dia = [c for c in colecoes if c["releaseDate"].replace("/", "-") == lancamento.isoformat()]
        if len(mesmo_dia) == 1:
            return mesmo_dia[0]
    return None


class PokemonTcg:
    def __init__(self, cliente: Cliente | None = None):
        self.cliente = cliente or Cliente("pokemontcg")

    def colecoes(self) -> list[dict]:
        return self.cliente.get(f"{API}/sets?pageSize=250&select=id,name,releaseDate,images").json()["data"]

    def imagens(self, colecao: str) -> dict[str, str]:
        """Número normalizado → base da imagem (o site acrescenta /small ou /large)."""
        achadas: dict[str, str] = {}
        for pagina in range(1, 10):
            dados = self.cliente.get(f"{API}/cards?q=set.id:{colecao}&select=id,number&pageSize=250&page={pagina}").json()
            for carta in dados["data"]:
                achadas.setdefault(numero(carta["number"]), IMAGENS + carta["id"])
            if pagina * 250 >= dados.get("totalCount", 0):
                break
        return achadas
