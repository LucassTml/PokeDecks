"""Páginas públicas da Liga Pokémon: preços, ofertas, histórico e correspondência com o catálogo.

O layout vem de config/liga.toml. Uma página sem preço reconhecível gera LayoutDesconhecido: nada é inventado.
"""
from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from difflib import SequenceMatcher
from typing import Any, Iterable, Literal
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit

from bs4 import BeautifulSoup

from ..config import carregar
from ..modelos import LeituraPreco, Modelo, Venda
from ..rede import Cliente

BASE = "https://www.ligapokemon.com.br/"


class LayoutDesconhecido(ValueError):
    """Página sem dados de preço identificáveis com segurança."""


@dataclass(frozen=True)
class Identidade:
    nome: str
    colecao: str = ""
    numero: str = ""
    idioma: str = ""
    acabamento: str = ""


@dataclass(frozen=True)
class Candidato:
    identidade: Identidade
    url: str


@dataclass(frozen=True)
class Correspondencia:
    status: Literal["automatic", "pending"]
    confianca: float
    candidato: Candidato | None
    motivo: str


class PontoHistorico(Modelo):
    dia: datetime
    minimo: Decimal | None
    medio: Decimal | None
    maximo: Decimal | None


class PaginaLiga(Modelo):
    quando: datetime
    minimo: Decimal | None
    medio: Decimal | None
    maximo: Decimal | None
    ofertas: int | None
    vendedores: int | None
    maior_vendedor: float | None
    historico: list[PontoHistorico]
    vendas: list[Venda]

    def leituras(self, variante: str) -> list[LeituraPreco]:
        atual = LeituraPreco(fonte="liga", variante=variante, quando=self.quando, moeda="BRL", minimo=self.minimo, medio=self.medio,
                             maximo=self.maximo, ofertas=self.ofertas, vendedores=self.vendedores, maior_vendedor=self.maior_vendedor)
        antigas = [LeituraPreco(fonte="liga", variante=variante, quando=p.dia, moeda="BRL", minimo=p.minimo, medio=p.medio,
                                maximo=p.maximo, origem="historico_fonte") for p in self.historico]
        return [atual, *antigas]


def url_busca(nome: str) -> str:
    return BASE + "?" + urlencode({"view": "cards/search", "card": nome})


def url_carta(nome: str, numero: str, oficial: int | None, codigo: str) -> str:
    """Link sugerido a partir do código da coleção. Só aparece no site depois de aprovado no admin."""
    impresso = f"{nome} ({numero}/{oficial:03d})" if oficial else f"{nome} ({numero})"
    return BASE + "?" + urlencode({"view": "cards/card", "card": impresso, "ed": codigo, "num": numero})


def url_segura(url: str) -> bool:
    partes = urlsplit(url)
    return partes.scheme == "https" and partes.netloc.lower() == "www.ligapokemon.com.br"


def normalizar(valor: str) -> str:
    aberto = unicodedata.normalize("NFKD", valor.casefold())
    return "".join(c for c in aberto if c.isalnum() or c in "♀♂")


def _numero(valor: str) -> str:
    local = valor.split("/")[0].strip()
    return str(int(local)) if local.isascii() and local.isdigit() else normalizar(local)


def corresponder(carta: Identidade, candidatos: Iterable[Candidato]) -> Correspondencia:
    """Regra exata primeiro; a busca aproximada apenas sugere, nunca aprova sozinha."""
    exatos: dict[str, Candidato] = {}
    sugestoes: list[tuple[float, Candidato]] = []
    for item in candidatos:
        if not url_segura(item.url):
            continue
        outra = item.identidade
        chaves = [(normalizar(carta.colecao), normalizar(outra.colecao)), (_numero(carta.numero), _numero(outra.numero)),
                  (normalizar(carta.idioma), normalizar(outra.idioma)), (normalizar(carta.acabamento), normalizar(outra.acabamento))]
        if any(a and b and a != b for a, b in chaves):
            continue
        a, b = normalizar(carta.nome), normalizar(outra.nome)
        if not a or not b:
            continue
        if a == b and all(x and x == y for x, y in chaves):
            exatos[item.url] = item
            continue
        razao = SequenceMatcher(None, a, b, autojunk=False).ratio()
        if razao >= carregar("coleta")["mapeamento"]["minimo_fuzzy"]:
            completos = sum(1 for x, y in chaves if x and y)
            sugestoes.append((razao * (1 + completos) / (1 + len(chaves)), item))
    if len(exatos) == 1:
        return Correspondencia("automatic", 1.0, next(iter(exatos.values())), "Nome, coleção, número, idioma e acabamento iguais.")
    if exatos:
        return Correspondencia("pending", 1.0, None, "Mais de uma página com os mesmos dados.")
    if not sugestoes:
        return Correspondencia("pending", 0.0, None, "Nenhum resultado parecido na busca da Liga.")
    nota, melhor = max(sugestoes, key=lambda par: par[0])
    empatados = {c.url for peso, c in sugestoes if peso == nota}
    if len(empatados) > 1:
        return Correspondencia("pending", round(nota, 4), None, "Resultados empatados na busca aproximada.")
    return Correspondencia("pending", round(nota, 4), melhor, "Busca aproximada: confira antes de aprovar.")


def ler_candidatos(html: bytes) -> list[Candidato]:
    resultado: dict[str, Candidato] = {}
    for link in BeautifulSoup(html, "html.parser").find_all("a", href=True):
        url = urljoin(BASE, str(link["href"]))
        consulta = parse_qs(urlsplit(url).query)
        if not url_segura(url) or consulta.get("view") != ["cards/card"]:
            continue
        rotulo = next(iter(consulta.get("card", [])), "") or link.get_text(" ", strip=True)
        if not rotulo:
            continue
        achado = re.search(r"\s*\(([A-Za-z0-9-]+/[A-Za-z0-9-]+)\)\s*$", rotulo)
        numero = achado.group(1) if achado else str(link.get("data-number", ""))
        nome = rotulo[:achado.start()].strip() if achado else rotulo.strip()
        resultado[url] = Candidato(Identidade(nome, str(link.get("data-set", "")), numero, str(link.get("data-language", "")),
                                              str(link.get("data-finish", ""))), url)
    return list(resultado.values())


def _decimal(valor: object) -> Decimal | None:
    try:
        numero = Decimal(str(valor))
    except (InvalidOperation, ValueError):
        return None
    return numero if numero.is_finite() and numero > 0 else None


def _reais(texto: str) -> Decimal | None:
    achado = re.fullmatch(r"\s*R\$\s*(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})\s*", texto)
    return _decimal(achado[1].replace(".", "") + "." + achado[2]) if achado else None


def _valor(dado: Any) -> Decimal | None:
    if isinstance(dado, str) and "," in dado:
        return _reais(dado if "R$" in dado else "R$ " + dado)
    return _decimal(dado)


def _data(dado: Any) -> datetime | None:
    texto = str(dado or "").strip()
    for formato in ("%d/%m/%Y", "%d/%m/%Y %H:%M", "%d/%m/%Y %H:%M:%S", "%Y-%m-%d", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(texto, formato).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def _inteiro(dado: Any) -> int | None:
    texto = str(dado if dado is not None else "").strip()
    return int(texto) if texto.isascii() and texto.isdigit() else None


def variavel_js(html: str, nome: str) -> Any | None:
    """Lê `nome = <JSON>` (ou JSON dentro de uma string) sem executar JavaScript."""
    achado = re.search(rf"(?<![\w.$]){re.escape(nome)}\s*=\s*", html)
    if not achado:
        return None
    try:
        if html[achado.end()] == "'":
            fim = re.search(r"(?<!\\)'", html[achado.end() + 1:])
            return json.loads(html[achado.end() + 1:achado.end() + 1 + fim.start()].replace("\\'", "'")) if fim else None
        dado, _ = json.JSONDecoder().raw_decode(html, achado.end())
        return json.loads(dado) if isinstance(dado, str) else dado
    except (json.JSONDecodeError, IndexError):
        return None


def _lista(html: str, regras: list[dict]) -> Iterable[tuple[dict, dict]]:
    for regra in regras:
        dado = variavel_js(html, regra["variavel"])
        for item in (dado.values() if isinstance(dado, dict) else dado or []):
            if isinstance(item, dict):
                yield regra, item


def _produtos(documento: object) -> Iterable[dict]:
    if isinstance(documento, list):
        for item in documento:
            yield from _produtos(item)
    if isinstance(documento, dict):
        tipos = documento.get("@type", [])
        if "Product" in (tipos if isinstance(tipos, list) else [tipos]):
            yield documento
        yield from _produtos(documento.get("@graph", []))


def _rotulados(sopa: BeautifulSoup) -> list[Decimal | None]:
    valores = []
    for campo in ("menor", "medio", "maior"):
        elementos = sopa.find_all(id=carregar("liga")["rotulos"][campo])
        if len(elementos) > 1:
            raise LayoutDesconhecido("A página tem várias tabelas de preço.")
        valores.append(_reais(elementos[0].get_text(" ", strip=True)) if elementos else None)
    return valores


def _json_ld(sopa: BeautifulSoup) -> tuple[Decimal | None, Decimal | None, int | None]:
    produtos: list[dict] = []
    for script in sopa.find_all("script", type="application/ld+json"):
        try:
            produtos.extend(_produtos(json.loads(script.get_text())))
        except json.JSONDecodeError:
            continue
    oferta = produtos[0].get("offers") if len(produtos) == 1 else None
    if not isinstance(oferta, dict) or oferta.get("priceCurrency") != "BRL":
        return None, None, None
    if oferta.get("@type") == "AggregateOffer":
        return _decimal(oferta.get("lowPrice")), _decimal(oferta.get("highPrice")), _inteiro(oferta.get("offerCount"))
    preco = _decimal(oferta.get("price")) if oferta.get("@type") == "Offer" else None
    return preco, None, 1 if preco else None


def ler_pagina(html: bytes, quando: datetime) -> PaginaLiga:
    cfg, texto = carregar("liga"), html.decode("utf-8", errors="replace")
    sopa = BeautifulSoup(html, "html.parser")
    menor, medio, maior = _rotulados(sopa)

    anuncios = [(_valor(item.get(r["preco"])), str(item.get(r["vendedor"], "")), _inteiro(item.get(r["quantidade"])) or 1)
                for r, item in _lista(texto, cfg["ofertas"])]
    anuncios = [a for a in anuncios if a[0]]
    ofertas = vendedores = maior_vendedor = None
    if anuncios:
        ofertas = len(anuncios)
        por_vendedor: dict[str, int] = {}
        for _, vendedor, _ in anuncios:
            por_vendedor[vendedor] = por_vendedor.get(vendedor, 0) + 1
        if "" not in por_vendedor:
            vendedores, maior_vendedor = len(por_vendedor), max(por_vendedor.values()) / ofertas
        menor = menor or min(a[0] for a in anuncios)
        maior = maior or max(a[0] for a in anuncios)
    if not any((menor, medio, maior)):
        menor, maior, ofertas = _json_ld(sopa)
    presentes = [p for p in (menor, medio, maior) if p is not None]
    if not presentes or presentes != sorted(presentes) or ofertas == 0:
        raise LayoutDesconhecido("Sem preço de anúncio em reais identificável para este produto.")

    historico, vendas = [], []
    for r, item in _lista(texto, cfg["historico_precos"]):
        dia, valores = _data(item.get(r["data"])), [_valor(item.get(r[c])) for c in ("menor", "medio", "maior")]
        existentes = [v for v in valores if v]
        if dia and dia <= quando and existentes and existentes == sorted(existentes):
            historico.append(PontoHistorico(dia=dia, minimo=valores[0], medio=valores[1], maximo=valores[2]))
    for r, item in _lista(texto, cfg["vendas"]):
        dia, preco = _data(item.get(r["data"])), _valor(item.get(r["preco"]))
        if dia and preco and dia <= quando:
            vendas.append(Venda(quando=dia, preco=preco, quantidade=_inteiro(item.get(r["quantidade"])) or 1,
                                condicao=cfg["condicoes"].get(str(item.get(r["condicao"])), None),
                                id_externo=str(item[r["id"]]) if item.get(r["id"]) else None))
    return PaginaLiga(quando=quando, minimo=menor, medio=medio, maximo=maior, ofertas=ofertas, vendedores=vendedores,
                      maior_vendedor=maior_vendedor, historico=historico, vendas=vendas)


class Liga:
    fonte = "liga"

    def __init__(self, cliente: Cliente | None = None):
        self.cliente = cliente or Cliente("liga")

    def buscar_catalogo(self) -> list:
        return []                          # o catálogo oficial do PokeDecks vem do TCGdex

    def buscar_candidatos(self, nome: str) -> list[Candidato]:
        return ler_candidatos(self.cliente.get(url_busca(nome)).corpo)

    def buscar_pagina(self, url: str) -> PaginaLiga:
        if not url_segura(url) or parse_qs(urlsplit(url).query).get("view") != ["cards/card"]:
            raise ValueError("O preço requer uma página de carta da Liga Pokémon.")
        resposta = self.cliente.get(url)
        return ler_pagina(resposta.corpo, resposta.quando)

    def buscar_precos(self, alvo: str) -> list[LeituraPreco]:
        return self.buscar_pagina(alvo).leituras(alvo)
