"""Yuyu-tei: preço pedido em loja no Japão, uma página por coleção."""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal

from bs4 import BeautifulSoup

from ..modelos import LeituraPreco
from ..rede import Cliente

SITE = "https://yuyu-tei.jp"


@dataclass(frozen=True)
class Anuncio:
    id_externo: str
    url: str
    numero: str
    nome: str
    preco: Decimal
    em_estoque: bool
    danificada: bool


def normalizar(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKC", texto).casefold() if c.isalnum())


def ler_anuncios(html: bytes) -> list[Anuncio]:
    anuncios = []
    for cartao in BeautifulSoup(html, "html.parser").select(".card-product"):
        link, titulo, numero = cartao.select_one("a[href*='/card/']"), cartao.select_one("h4"), cartao.select_one("span.d-block.border")
        preco = cartao.select_one("strong.d-block")
        achado = re.fullmatch(r"([\d,]+)\s*円", preco.get_text(strip=True)) if preco else None
        if not (link and titulo and numero and achado):
            continue
        estoque = cartao.select_one(".cart_sell_zaiko")
        kizu = cartao.select_one("input.cart_kizu")
        url = str(link["href"])
        anuncios.append(Anuncio(
            id_externo="/".join(url.rstrip("/").split("/")[-2:]), url=url, numero=numero.get_text(strip=True),
            nome=titulo.get_text(strip=True), preco=Decimal(achado.group(1).replace(",", "")),
            em_estoque=bool(estoque) and "×" not in estoque.get_text(), danificada=bool(kizu) and kizu.get("value") not in ("0", "", None)))
    return anuncios


def ligar(anuncios: list[Anuncio], cartas: list[dict]) -> dict[str, Anuncio]:
    """Só aceita número e nome idênticos e um único anúncio. Versões entre parênteses (espelhada etc.) ficam de fora."""
    por_chave: dict[tuple[str, str], list[Anuncio]] = {}
    for a in anuncios:
        if not a.danificada and not re.search(r"[(（]", a.nome):
            por_chave.setdefault((a.numero.split("/")[0].lstrip("0"), normalizar(a.nome)), []).append(a)
    ligados = {}
    for carta in cartas:
        achados = por_chave.get((carta["number"].lstrip("0"), normalizar(carta["name"])), [])
        if len(achados) == 1:
            ligados[carta["variant_id"]] = achados[0]
    return ligados


class YuyuTei:
    fonte = "yuyutei"

    def __init__(self, cliente: Cliente | None = None):
        self.cliente = cliente or Cliente("yuyutei")

    def buscar_catalogo(self) -> list:
        return []

    def buscar_colecao(self, codigo: str) -> tuple[list[Anuncio], datetime]:
        resposta = self.cliente.get(f"{SITE}/sell/poc/s/{codigo.lower()}")
        return ler_anuncios(resposta.corpo), resposta.quando

    def buscar_precos(self, alvo: str) -> list[LeituraPreco]:
        anuncios, quando = self.buscar_colecao(alvo)
        return [leitura(a, a.id_externo, quando) for a in anuncios if a.em_estoque]


def leitura(anuncio: Anuncio, variante: str, quando: datetime) -> LeituraPreco:
    return LeituraPreco(fonte="yuyutei", variante=variante, quando=quando, moeda="JPY", medio=anuncio.preco, minimo=anuncio.preco,
                        tipo="pedido", id_externo=anuncio.id_externo)
