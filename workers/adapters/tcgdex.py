"""Catálogo físico e preços de referência (TCGplayer e Cardmarket) do TCGdex."""
from __future__ import annotations

import unicodedata
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Iterable
from urllib.parse import quote

from ..config import carregar
from ..modelos import Colecao, FichaCarta, FichaVariante, LeituraPreco
from ..rede import Cliente

API = "https://api.tcgdex.net/v2"
DIGITAIS = {"tcgp", "pocket"}             # TCG Pocket não é carta física
PREFERENCIA = ("normal", "holo", "reverse")


def normalizar(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", texto.casefold()) if not unicodedata.combining(c))


def peso_raridade(raridade: str | None) -> int:
    if not raridade:
        return 0
    rotulo = normalizar(raridade)
    for regra in carregar("raridade")["rarity"]:
        if any(rotulo == termo if len(termo) <= 3 else termo in rotulo for termo in regra["terms"]):
            return regra["weight"]
    return 0


def ordem_numero(numero: str) -> int:
    digitos = "".join(c for c in numero if c.isdigit())
    prefixo = sum(ord(c) for c in numero if c.isalpha())
    return (prefixo * 1000 if prefixo else 0) + int(digitos or 0)


def rotulo_variante(item: dict) -> str:
    tipos = {"holofoil": "holo", "reverse-holofoil": "reverse", "1st edition holofoil": "1st edition holo"}
    chave = normalizar(item["type"])
    partes = [tipos.get(chave, chave)]
    for valor in (item.get("foil"), item.get("edition"), item.get("pattern"), item.get("size")):
        if valor and normalizar(str(valor)) not in {"padrao", "standard"}:
            partes.append(str(valor))
    carimbo = item.get("stamp") or []
    partes.extend(carimbo if isinstance(carimbo, list) else [carimbo])
    return " · ".join(partes)


def principal(acabamentos: Iterable[str]) -> str | None:
    """Variante exibida por padrão nas listas: a mais comum da impressão."""
    lista = list(acabamentos)
    return next((a for a in PREFERENCIA if a in lista), lista[0] if lista else None)


def _decimal(valor: Any) -> Decimal | None:
    return Decimal(str(valor)) if valor else None


def _leitura(fonte: str, bloco: dict, variante: str, *, medio, minimo=None, maximo=None, produto=None,
             tipo: str = "referencia", condicao: str = "unspecified") -> LeituraPreco | None:
    if not bloco.get("updated") or not bloco.get("unit") or not medio or medio <= 0:
        return None
    return LeituraPreco(fonte=fonte, variante=variante, quando=datetime.fromisoformat(bloco["updated"].replace("Z", "+00:00")),
                        moeda=bloco["unit"], medio=_decimal(medio), minimo=_decimal(minimo), maximo=_decimal(maximo),
                        tipo=tipo, condicao=condicao, id_externo=str(produto) if produto else None)


# Médias de vendas concluídas que o Cardmarket publica (avg1, avg7, avg30). A de 30 dias é o "preço vendido" da fonte;
# as de 1 e 7 dias ficam em condições próprias, fora da tabela de fontes e do gráfico, para o quadro de vendas.
JANELAS_VENDIDAS_CARDMARKET = (("avg30", "unspecified"), ("avg7", "media_7d"), ("avg1", "media_1d"))


def vendidas_cardmarket(cm: dict, variante: str, sufixo: str) -> list[LeituraPreco]:
    leituras = (_leitura("cardmarket", cm, variante, medio=cm.get(campo + sufixo), produto=cm.get("idProduct"),
                         tipo="vendido", condicao=condicao) for campo, condicao in JANELAS_VENDIDAS_CARDMARKET)
    return [leitura for leitura in leituras if leitura]


CHAVES_TCGPLAYER = {"holo": ("holofoil", "holo"), "reverse": ("reverse-holofoil", "reverse"), "normal": ("normal",),
                    "firstedition": ("1st-edition-normal",), "wpromo": ("holofoil",)}


def variantes_e_precos(bruto: dict, carta: str) -> tuple[list[FichaVariante], list[LeituraPreco]]:
    detalhes = bruto.get("variants_detailed") or []
    if not detalhes:
        detalhes = [{"type": v, "pricing": bruto.get("pricing")} for v, existe in (bruto.get("variants") or {}).items() if existe]
    if not detalhes:
        detalhes = [{"type": "normal", "pricing": bruto.get("pricing")}]
    variantes: dict[str, FichaVariante] = {}
    precos: list[LeituraPreco] = []
    for item in detalhes:
        rotulo = rotulo_variante(item)
        if rotulo in variantes:
            # O identificador da variante separa impressões com a mesma descrição.
            if not item.get("variantId"):
                continue
            rotulo = f"{rotulo} · {item['variantId']}"
        tipo = normalizar(item["type"])
        tipo = {"holofoil": "holo", "reverse-holofoil": "reverse"}.get(tipo, tipo)
        bloco = item.get("pricing") or {}
        cm, tp = bloco.get("cardmarket") or {}, bloco.get("tcgplayer") or {}
        sufixo = "-holo" if tipo == "reverse" else ""
        externos = item.get("thirdParty") or {}
        valores = next((tp[c] for c in CHAVES_TCGPLAYER.get(tipo, (tipo,)) if tp.get(c)), {})
        variantes[rotulo] = FichaVariante(acabamento=rotulo, tcgplayer_id=externos.get("tcgplayer") or valores.get("productId"),
                                          cardmarket_id=externos.get("cardmarket") or cm.get("idProduct"))
        chave = f"{carta}|{rotulo}"
        # O maior preço do TCGplayer é ignorado: costuma ser um anúncio fora da realidade (ex.: US$ 10.000).
        for leitura in (
            _leitura("cardmarket", cm, chave, medio=cm.get("avg" + sufixo), minimo=cm.get("low" + sufixo), produto=cm.get("idProduct")),
            _leitura("tcgplayer", tp, chave, medio=valores.get("marketPrice"), minimo=valores.get("lowPrice"),
                     produto=valores.get("productId")),
        ):
            if leitura:
                precos.append(leitura)
        precos.extend(vendidas_cardmarket(cm, chave, sufixo))
    return list(variantes.values()), precos


def montar_ficha(idioma: str, bruto: dict) -> FichaCarta:
    # Algumas formas vêm como 384.1: valem como a espécie 384.
    raridade = bruto.get("rarity")
    if raridade in {"None", "Unknown", "Nenhum", "Nenhuma"}:
        raridade = None
    carta = f"{idioma}:{bruto['id']}"
    variantes, precos = variantes_e_precos(bruto, carta)
    return FichaCarta(id=carta, tcg_id=bruto["id"], nome=bruto["name"], numero=bruto["localId"], raridade=raridade,
                      categoria=bruto.get("category"), ilustrador=(bruto.get("illustrator") or "").strip() or None,
                      imagem=f"{bruto['image']}" if bruto.get("image") else None, tipos=bruto.get("types") or [],
                      dex=list(dict.fromkeys(int(n) for n in bruto.get("dexId") or [])), variantes=variantes, precos=precos)


class TCGdex:
    fonte = "tcgdex"

    def __init__(self, cliente: Cliente | None = None):
        self.cliente = cliente or Cliente("tcgdex")

    def listar_colecoes(self, idioma: str) -> list[dict]:
        return self.cliente.get(f"{API}/{idioma}/sets").json()

    def buscar_colecao(self, idioma: str, codigo: str) -> Colecao | None:
        bruto = self.cliente.get(f"{API}/{idioma}/sets/{quote(codigo, safe='')}").json()
        if bruto["serie"]["id"].casefold() in DIGITAIS:
            return None
        lancamento = bruto.get("releaseDate")
        return Colecao(id=f"{idioma}:{bruto['id']}", tcg_id=bruto["id"], idioma="pt" if idioma == "pt" else "ja",
                       nome=bruto["name"], serie=bruto["serie"]["name"], serie_id=bruto["serie"]["id"],
                       lancamento=date.fromisoformat(lancamento) if lancamento else None,
                       total=bruto["cardCount"]["total"], oficial=bruto["cardCount"]["official"],
                       logo=f"{bruto['logo']}.webp" if bruto.get("logo") else None,
                       simbolo=f"{bruto['symbol']}.webp" if bruto.get("symbol") else None, cartas=bruto.get("cards", []))

    def buscar_catalogo(self) -> Iterable[Colecao]:
        for idioma in ("pt", "ja"):
            for item in self.listar_colecoes(idioma):
                colecao = self.buscar_colecao(idioma, item["id"])
                if colecao:
                    yield colecao

    def imagens_em_ingles(self, codigo: str) -> dict[str, str]:
        bruto = self.cliente.get(f"{API}/en/sets/{quote(codigo, safe='')}").json()
        return {c["id"]: c["image"] for c in bruto.get("cards", []) if c.get("image")}

    def nomes_em_ingles(self, codigo: str) -> tuple[str | None, dict[str, str]]:
        bruto = self.cliente.get(f"{API}/en/sets/{quote(codigo, safe='')}").json()
        return bruto["name"], {c["id"]: c["name"] for c in bruto.get("cards", [])}

    def buscar_ficha(self, carta: str) -> FichaCarta:
        idioma, codigo = carta.split(":", 1)
        return montar_ficha(idioma, self.cliente.get(f"{API}/{idioma}/cards/{quote(codigo, safe='')}").json())

    def buscar_precos(self, alvo: str) -> list[LeituraPreco]:
        return self.buscar_ficha(alvo).precos
