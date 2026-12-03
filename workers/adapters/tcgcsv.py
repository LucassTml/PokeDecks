"""tcgcsv.com: espelho diário do TCGplayer, com histórico desde 08/02/2024 e produtos lacrados."""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import date, datetime, time, timezone
from decimal import Decimal
from pathlib import Path
from typing import Iterable, Iterator

import py7zr
from py7zr.io import BytesIOFactory

from ..modelos import LeituraPreco
from ..rede import Arquivo, Cliente

SITE = "https://tcgcsv.com"
CATEGORIAS = {"pt": 3, "ja": 85}           # Pokémon (inglês) e Pokémon Japan
SUBTIPOS = {"normal": ("Normal",), "holo": ("Holofoil", "Unlimited Holofoil"), "reverse": ("Reverse Holofoil",),
            "firstedition": ("1st Edition", "1st Edition Holofoil"), "1st edition holo": ("1st Edition Holofoil",)}
LIMITE_ARQUIVO = 400_000_000


@dataclass(frozen=True)
class Lacrado:
    produto: int
    grupo: int
    nome: str
    tipo: str
    pacotes: int | None
    url: str


def preco_do_acabamento(linhas: list[dict], acabamento: str) -> dict | None:
    """Um produto pode ter preço por acabamento. Sem acabamento igual, só aceita produto de preço único."""
    base = acabamento.split(" · ")[0]
    for subtipo in SUBTIPOS.get(base, ()):
        for linha in linhas:
            if linha["subTypeName"] == subtipo:
                return linha
    return linhas[0] if len(linhas) == 1 else None


def leitura(variante: str, linha: dict, quando: datetime, *, historico: bool) -> LeituraPreco | None:
    mercado = linha.get("marketPrice")
    if not mercado or mercado <= 0:
        return None
    menor = linha.get("lowPrice")
    return LeituraPreco(fonte="tcgplayer", variante=variante, quando=quando, moeda="USD", medio=Decimal(str(mercado)),
                        minimo=Decimal(str(menor)) if menor else None, tipo="referencia",
                        origem="historico_fonte" if historico else "leitura", id_externo=str(linha["productId"]))


def classificar(produto: dict) -> Lacrado | None:
    """Lacrado é o produto sem número de carta. A quantidade de pacotes só vem se a descrição disser."""
    extras = {e["name"]: e["value"] for e in produto.get("extendedData", [])}
    nome = produto["name"]
    if "Number" in extras or "Rarity" in extras or re.search(r"code card|case", nome, re.I):
        return None
    if re.search(r"booster (box|display)", nome, re.I):
        tipo = "caixa"
    elif re.search(r"elite trainer box", nome, re.I):
        tipo = "etb"
    elif re.search(r"booster pack", nome, re.I) and not re.search(r"blister|bundle|set of|art", nome, re.I):
        tipo = "booster"
    else:
        return None
    achado = re.search(r"(\d{1,2})\s+(?:[^<.•]{0,80}?)booster packs", extras.get("CardText", ""), re.I)
    pacotes = 1 if tipo == "booster" else int(achado.group(1)) if achado else None
    return Lacrado(produto["productId"], produto["groupId"], nome, tipo, pacotes, produto["url"])


class TcgCsv:
    fonte = "tcgplayer"

    def __init__(self, cliente: Cliente | None = None, pasta: Path | None = None):
        self.cliente = cliente or Cliente("tcgcsv")
        self.pasta = pasta or Arquivo().pasta / "tcgcsv_historico"

    def buscar_catalogo(self) -> list:
        return []

    def atualizado_em(self) -> datetime:
        return datetime.fromisoformat(self.cliente.get(f"{SITE}/last-updated.txt").corpo.decode().strip())

    def grupos(self, idioma: str) -> list[dict]:
        return self.cliente.get(f"{SITE}/tcgplayer/{CATEGORIAS[idioma]}/groups").json()["results"]

    def precos_do_grupo(self, idioma: str, grupo: int) -> list[dict]:
        return self.cliente.get(f"{SITE}/tcgplayer/{CATEGORIAS[idioma]}/{grupo}/prices").json()["results"]

    def lacrados_do_grupo(self, idioma: str, grupo: int) -> list[Lacrado]:
        produtos = self.cliente.get(f"{SITE}/tcgplayer/{CATEGORIAS[idioma]}/{grupo}/products").json()["results"]
        return [item for item in map(classificar, produtos) if item]

    def buscar_precos(self, alvo: str) -> list[LeituraPreco]:
        raise NotImplementedError("O tcgcsv é lido por grupo: use precos_do_grupo.")

    def arquivo_do_dia(self, dia: date) -> Path:
        """Baixa o arquivo uma única vez: a fonte pede para não repetir."""
        destino = self.pasta / f"prices-{dia:%Y-%m-%d}.ppmd.7z"
        if not destino.exists():
            resposta = self.cliente.get(f"{SITE}/archive/tcgplayer/{destino.name}")
            destino.parent.mkdir(parents=True, exist_ok=True)
            parcial = destino.with_suffix(".parte")
            parcial.write_bytes(resposta.corpo)
            parcial.replace(destino)
        return destino

    def historico(self, dia: date) -> Iterator[dict]:
        """Linhas de preço das duas categorias de Pokémon, lidas em memória (nada é extraído no disco)."""
        fabrica = BytesIOFactory(LIMITE_ARQUIVO)
        prefixos = tuple(f"{dia:%Y-%m-%d}/{c}/" for c in CATEGORIAS.values())
        with py7zr.SevenZipFile(self.arquivo_do_dia(dia)) as pacote:
            nomes = [n for n in pacote.getnames() if n.startswith(prefixos) and n.endswith("/prices")]
            pacote.extract(targets=nomes, factory=fabrica)
        for conteudo in fabrica.products.values():
            conteudo.seek(0)
            yield from json.loads(conteudo.read()).get("results", [])


def agrupar_por_produto(linhas: Iterable[dict], aceitos: set[int]) -> dict[int, list[dict]]:
    produtos: dict[int, list[dict]] = {}
    for linha in linhas:
        if linha["productId"] in aceitos:
            produtos.setdefault(linha["productId"], []).append(linha)
    return produtos


def horario_da_fonte(dia: date) -> datetime:
    return datetime.combine(dia, time(20, 5), timezone.utc)   # a fonte publica uma vez por dia, perto das 20h UTC
