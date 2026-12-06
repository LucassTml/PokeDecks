"""Páginas públicas da Liga Pokémon: preços, ofertas, histórico e correspondência com o catálogo.

O layout vem de config/liga.toml. Uma página sem preço reconhecível gera LayoutDesconhecido: nada é inventado.
"""
from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from difflib import SequenceMatcher
from html import unescape
from typing import Any, Iterable, Literal
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit

from bs4 import BeautifulSoup

from ..config import carregar
from ..modelos import LeituraPreco, Modelo
from ..rede import Cliente

BASE = "https://www.ligapokemon.com.br/"
URL_EDICOES = BASE + "?view=cards/edicoes"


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


class Oferta(Modelo):
    """Anúncios de um estado de conservação, num idioma."""
    condicao: str
    minimo: Decimal | None
    medio: Decimal | None
    maximo: Decimal | None
    ofertas: int | None
    vendedores: int | None
    maior_vendedor: float | None


class Anuncio(Modelo):
    """Um anúncio de loja na página da carta, com o preço que a página mostra abertamente."""
    loja_id: str
    loja: str | None
    cidade: str | None
    uf: str | None
    avaliacao: Decimal | None        # nota da loja na Liga, de 0 a 5
    fisica: bool                     # tem loja física
    condicao: str                    # M, NM, SP, MP, HP, D
    idioma: str                      # sigla da Liga: PT, EN, JP...
    acabamento: str                  # Normal, Foil, Reverse Foil, Promo...
    graduada: bool
    preco: Decimal
    foto: bool                       # anúncio com foto da carta


class PaginaLiga(Modelo):
    quando: datetime
    nome: str
    codigo: str
    numero: str
    ofertas: list[Oferta]
    geral: Oferta | None = None      # valores publicados pela Liga, que somam estados e acabamentos
    vendidas: Oferta | None = None   # resumo publicado das vendas dos últimos 3 meses; `ofertas` é o piso de unidades
    anuncios: list[Anuncio] = []     # todos os anúncios da impressão, um a um
    ocultos: int = 0                 # anúncios cujo preço a Liga não mostra no texto da página (não são decifrados)

    def leituras(self, variante: str, *, principal: bool = True) -> list[LeituraPreco]:
        """O valor geral vai só para a variante principal; os anúncios por estado são de cada acabamento."""
        itens = [("pedido", o) for o in self.ofertas]
        if principal:
            itens = [*([("pedido", self.geral)] if self.geral else []), *([("vendido", self.vendidas)] if self.vendidas else []), *itens]
        return [LeituraPreco(fonte="liga", variante=variante, quando=self.quando, moeda="BRL", minimo=o.minimo, medio=o.medio,
                             maximo=o.maximo, ofertas=o.ofertas, vendedores=o.vendedores, maior_vendedor=o.maior_vendedor,
                             condicao=o.condicao, tipo=tipo) for tipo, o in itens]


class ItemColecao(Modelo):
    """Uma linha da página da coleção: identidade e preços publicados pela Liga."""
    nome: str
    nome_pt: str
    numero: str
    codigo: str
    impresso: str                    # como aparece no link: (199/165)
    geral: Oferta | None


def url_busca(nome: str) -> str:
    return BASE + "?" + urlencode({"view": "cards/search", "card": nome})


def url_carta(nome: str, numero: str, oficial: int | None, codigo: str) -> str:
    """Link sugerido a partir do código da coleção. Só aparece no site depois de aprovado no admin."""
    impresso = f"{nome} ({numero}/{oficial:03d})" if oficial else f"{nome} ({numero})"
    return BASE + "?" + urlencode({"view": "cards/card", "card": impresso, "ed": codigo, "num": numero})


def url_item(item: "ItemColecao") -> str:
    return BASE + "?" + urlencode({"view": "cards/card", "card": f"{item.nome} ({item.impresso})", "ed": item.codigo, "num": item.numero})


def url_colecao(codigo: str) -> str:
    return f"{BASE}?{urlencode({'view': 'cards/search', 'card': f'ed={codigo}'})}"


def url_segura(url: str) -> bool:
    partes = urlsplit(url)
    return partes.scheme == "https" and partes.netloc.lower() == "www.ligapokemon.com.br"


def normalizar(valor: str) -> str:
    aberto = unicodedata.normalize("NFKD", valor.casefold().replace("♀", "female").replace("♂", "male"))
    return "".join(c for c in aberto if c.isalnum())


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


def _resumir(condicao: str, anuncios: list[tuple[Decimal, str]]) -> Oferta:
    precos, por_vendedor = [p for p, _ in anuncios], {}
    for _, vendedor in anuncios:
        por_vendedor[vendedor] = por_vendedor.get(vendedor, 0) + 1
    media = (sum(precos, Decimal(0)) / len(precos)).quantize(Decimal(".01"))
    return Oferta(condicao=condicao, minimo=min(precos), medio=media, maximo=max(precos), ofertas=len(precos),
                  vendedores=len(por_vendedor), maior_vendedor=max(por_vendedor.values()) / len(precos))


def _publicado(menor: object, medio: object, maior: object) -> Oferta | None:
    """Menor, médio e maior preço divulgados pela Liga. Valores fora de ordem são descartados."""
    valores = [_decimal(menor), _decimal(medio), _decimal(maior)]
    presentes = [v for v in valores if v]
    if not valores[0] and not valores[1] or presentes != sorted(presentes):
        return None
    return Oferta(condicao="unspecified", minimo=valores[0] or None, medio=valores[1] or None, maximo=valores[2] or None,
                  ofertas=None, vendedores=None, maior_vendedor=None)


def _vendidas(resumo: object) -> Oferta | None:
    """Resumo público das vendas de 3 meses. A Liga publica só a faixa de unidades: guarda-se o piso dela."""
    campo = carregar("liga")["vendas"]
    if not isinstance(resumo, dict):
        return None
    valores = _publicado(*(resumo.get(k) for k in campo["campos"]))
    faixa = _inteiro(resumo.get(campo["quantidade"]))
    if not valores or not valores.medio:
        return None
    piso = campo["faixas"][faixa] if faixa is not None and faixa < len(campo["faixas"]) else 1
    return valores.model_copy(update={"ofertas": piso})


def _ofertas(texto: str, edicao: dict, idioma: str, acabamento: str, unica: bool) -> list[Oferta] | None:
    """Anúncios da impressão certa, por estado. None se a página não traz a lista de anúncios."""
    cfg = carregar("liga")
    campo = cfg["ofertas"]
    lista = variavel_js(texto, campo["variavel"])
    if not isinstance(lista, list):
        return None
    grupos: dict[str, list[tuple[Decimal, str]]] = {}
    for item in lista:
        if not isinstance(item, dict) or item.get(campo["tipo"]) != campo["tipo_loja"] or item.get(campo["graduada"]):
            continue
        if str(item.get(campo["edicao"])) != str(edicao[cfg["edicoes"]["edicao"]]) or \
                _numero(str(item.get(campo["numero"]))) != _numero(str(edicao[cfg["edicoes"]["numero"]])):
            continue
        extra = str(item.get(campo["acabamento"]))
        # Com um só acabamento no catálogo, todo anúncio comum é dele; com vários, o código precisa bater.
        if extra in cfg["especiais"]["codigos"] or (not unica and acabamento not in cfg["acabamentos"].get(extra, [])):
            continue
        preco, condicao = _decimal(item.get(campo["preco"])), cfg["condicoes"].get(str(item.get(campo["condicao"])))
        lingua, vendedor = cfg["idiomas"].get(str(item.get(campo["idioma"]))), item.get(campo["vendedor"])
        if not (preco and condicao and lingua and vendedor):
            continue
        if lingua == idioma:
            grupos.setdefault(condicao, []).append((preco, str(vendedor)))
        elif idioma == "pt" and lingua == "en":
            grupos.setdefault(f"{condicao}·EN", []).append((preco, str(vendedor)))
    return [_resumir(condicao, anuncios) for condicao, anuncios in sorted(grupos.items())]


def _lista(texto: str, nome: str) -> list[dict]:
    valor = variavel_js(texto, nome)
    return [i for i in valor if isinstance(i, dict)] if isinstance(valor, list) else []


def ler_anuncios(texto: str, edicao: dict) -> tuple[list[Anuncio], int]:
    """Todos os anúncios de loja da impressão aberta, com loja, cidade, estado, idioma e acabamento. Os nomes de
    estado, idioma e acabamento vêm das tabelas da própria página. Leilão fica de fora. Anúncio sem o preço no texto
    da página (a Liga embaralha alguns por CSS) só é contado: o PokeDecks não decifra o que a Liga escondeu."""
    cfg = carregar("liga")
    campo = cfg["ofertas"]
    lojas = variavel_js(texto, "cards_stores")
    lojas = lojas if isinstance(lojas, dict) else {}
    nomes = {nome: {str(i.get("id")): i for i in _lista(texto, nome)} for nome in ("dataQuality", "dataLanguage", "dataExtras")}
    anuncios, ocultos = [], 0
    for item in _lista(texto, campo["variavel"]):
        if item.get(campo["tipo"]) != campo["tipo_loja"]:
            continue
        if str(item.get(campo["edicao"])) != str(edicao[cfg["edicoes"]["edicao"]]) or \
                _numero(str(item.get(campo["numero"]))) != _numero(str(edicao[cfg["edicoes"]["numero"]])):
            continue
        preco = _decimal(item.get(campo["preco"]))
        if not preco:
            ocultos += 1
            continue
        loja_id = str(item.get(campo["vendedor"]) or "")
        loja = lojas.get(loja_id) if isinstance(lojas.get(loja_id), dict) else {}
        extra = str(item.get(campo["acabamento"]))
        anuncios.append(Anuncio(
            loja_id=loja_id, loja=unescape(str(loja.get("lj_name"))) if loja.get("lj_name") else None,
            cidade=loja.get("lj_cidade") or None, uf=loja.get("lj_uf") or item.get("lj_uf") or None,
            avaliacao=_decimal(loja.get("lj_ref")), fisica=bool(loja.get("lj_fisica")),
            condicao=str(nomes["dataQuality"].get(str(item.get(campo["condicao"])), {}).get("acron") or "?"),
            idioma=str(nomes["dataLanguage"].get(str(item.get(campo["idioma"])), {}).get("acron") or "?"),
            acabamento="Normal" if extra in ("0", "None", "") else str(nomes["dataExtras"].get(extra, {}).get("label") or extra),
            graduada=bool(item.get(campo["graduada"])), preco=preco, foto=bool(item.get("foto"))))
    return sorted(anuncios, key=lambda a: a.preco), ocultos


def ler_pagina(html: bytes, quando: datetime, *, idioma: str = "pt", acabamento: str = "holo", unica: bool = True) -> PaginaLiga:
    cfg, texto = carregar("liga"), html.decode("utf-8", errors="replace")
    sopa = BeautifulSoup(html, "html.parser")
    titulo = (sopa.title.get_text(" ", strip=True) if sopa.title else "").split("|")[0].strip()
    achado = re.fullmatch(r"(.+?)\s*\(([A-Za-z0-9-]+)(?:/[A-Za-z0-9-]+)?\)", titulo)
    nome, numero = (achado.group(1), achado.group(2)) if achado else (titulo, "")
    edicoes, parametros = variavel_js(texto, cfg["edicoes"]["variavel"]), variavel_js(texto, "param")
    if isinstance(edicoes, list) and edicoes:
        carta = (parametros or {}).get("card", {}) if isinstance(parametros, dict) else {}
        edicao = next((e for e in edicoes if str(e.get(cfg["edicoes"]["edicao"])) == str(carta.get("edition"))
                       and _numero(str(e.get(cfg["edicoes"]["numero"]))) == _numero(str(carta.get("num")))), None)
        if not edicao:
            raise LayoutDesconhecido("A página não diz qual impressão está aberta.")
        ofertas = _ofertas(texto, edicao, idioma, acabamento, unica)
        if ofertas is not None:
            publicado = edicao.get(cfg["edicoes"]["preco"])
            publicado = publicado.get(cfg["edicoes"]["preco_geral"]) if isinstance(publicado, dict) else None
            geral = _publicado(*(publicado.get(k) for k in cfg["edicoes"]["preco_campos"])) if isinstance(publicado, dict) else None
            # Página lida por inteiro e sem anúncio do idioma/acabamento: lista vazia é um resultado válido.
            anuncios, ocultos = ler_anuncios(texto, edicao)
            return PaginaLiga(quando=quando, nome=nome, codigo=str(edicao[cfg["edicoes"]["codigo"]]),
                              numero=str(edicao[cfg["edicoes"]["numero"]]), ofertas=ofertas, geral=geral,
                              vendidas=_vendidas(edicao.get(cfg["vendas"]["campo"])), anuncios=anuncios, ocultos=ocultos)
    menor, medio, maior = _rotulados(sopa)
    quantidade = None
    if not any((menor, medio, maior)):
        menor, maior, quantidade = _json_ld(sopa)
    presentes = [p for p in (menor, medio, maior) if p is not None]
    if not presentes or presentes != sorted(presentes) or quantidade == 0:
        raise LayoutDesconhecido("Sem preço de anúncio em reais identificável para este produto.")
    # Reserva: a página só traz preços gerais, sem separar estado e idioma.
    geral = Oferta(condicao="unspecified", minimo=menor, medio=medio, maximo=maior, ofertas=quantidade, vendedores=None, maior_vendedor=None)
    return PaginaLiga(quando=quando, nome=nome, codigo="", numero=numero, ofertas=[], geral=geral)


def confere(pagina: PaginaLiga, nomes: Iterable[str | None], codigo: str | None, numero: str) -> bool:
    """A página aberta é mesmo a da carta: coleção, número e nome (PT ou EN) iguais."""
    return bool(codigo) and normalizar(pagina.codigo) == normalizar(codigo or "") and _numero(pagina.numero) == _numero(numero) \
        and normalizar(pagina.nome) in {normalizar(n) for n in nomes if n}


def ler_colecao(html: bytes) -> list[ItemColecao]:
    """Todas as cartas de uma coleção, com os preços publicados, numa página só."""
    campo, itens = carregar("liga")["lista_cartas"], []
    lista = variavel_js(html.decode("utf-8", errors="replace"), campo["variavel"])
    if not isinstance(lista, list):
        raise LayoutDesconhecido("A página da coleção mudou de formato.")
    for item in (i for i in lista if isinstance(i, dict)):
        achado = re.fullmatch(r"(.+?)\s*\(#?([^()]+)\)", str(item.get(campo["nome"]) or "").strip())
        numero = str(item.get(campo["numero"]) or "").strip()
        if achado and numero:
            itens.append(ItemColecao(
                nome=unescape(achado.group(1)), nome_pt=unescape(str(item.get(campo["nome_pt"]) or "")).strip(), numero=numero,
                codigo=str(item.get(campo["codigo"]) or ""), impresso=achado.group(2),
                geral=_publicado(item.get(campo["menor"]), item.get(campo["medio"]), item.get(campo["maior"]))))
    return itens


def ligar_colecao(itens: list[ItemColecao], cartas: list[dict], limites: dict) -> dict[str, tuple[ItemColecao, float, str]]:
    """Carta -> (item, confiança, motivo). Confiança 1 só com coleção, número e nome conferidos."""
    por_numero: dict[str, list[ItemColecao]] = {}
    for item in itens:
        por_numero.setdefault(_numero(item.numero), []).append(item)
    ligadas, sem_nome, comparadas = {}, {}, 0
    for c in cartas:
        achados = por_numero.get(_numero(c["number"]), [])
        nomes = {normalizar(n) for n in (c["name"], c["name_en"]) if n}
        if c["language"] == "ja":
            # A carta japonesa só traz o nome da espécie: basta que ele abra o nome da Liga.
            especie = normalizar(c["name_en"] or "")
            if not especie:
                if len(achados) == 1:
                    sem_nome[c["id"]] = achados[0]
                continue
            comparadas += 1
            iguais = [i for i in achados if especie in normalizar(i.nome)]
        else:
            comparadas += 1
            iguais = [i for i in achados if nomes & {normalizar(i.nome), normalizar(i.nome_pt)}]
        if len(iguais) == 1:
            ligadas[c["id"]] = (iguais[0], 1.0, "Coleção, número e nome iguais na lista da Liga.")
        elif len(achados) == 1:
            ligadas[c["id"]] = (achados[0], 0.6, f"Número igual, mas a Liga chama de {achados[0].nome}.")
    exatas = sum(1 for _, confianca, _ in ligadas.values() if confianca == 1)
    alinhada = comparadas >= limites["minimo_comparadas"] and exatas / comparadas >= limites["numeracao_alinhada"]
    for chave, item in sem_nome.items():
        ligadas[chave] = (item, 1.0 if alinhada else 0.8, f"Número igual; numeração da coleção conferida em {exatas} de {comparadas} cartas.")
    return ligadas


class Edicao(Modelo):
    codigo: str
    nome_en: str
    nome_pt: str
    lancamento: date | None


def ler_edicoes(html: bytes) -> list[Edicao]:
    """Lista de coleções da Liga: código, nomes e data de lançamento."""
    grupos = variavel_js(html.decode("utf-8", errors="replace"), carregar("liga")["lista_edicoes"]["variavel"])
    if not isinstance(grupos, dict):
        raise LayoutDesconhecido("A página de edições mudou de formato.")
    campo, vistas = carregar("liga")["lista_edicoes"], {}
    principais = [e for e in grupos.get("main") or [] if isinstance(e, dict)]
    auxiliares = [e for grupo in (grupos.get("aux") or {}).values() for e in grupo if isinstance(e, dict)]
    for item in principais + auxiliares:
        codigo = str(item.get(campo["codigo"]) or "").strip()
        dia = str(item.get(campo["lancamento"]) or "")[:10]
        if codigo:
            vistas[codigo] = Edicao(codigo=codigo, nome_en=unescape(str(item.get(campo["nome_en"]) or "")).strip(), nome_pt=unescape(str(item.get(campo["nome_pt"]) or "")).strip(),
                                    lancamento=date.fromisoformat(dia) if re.fullmatch(r"(19|20)\d\d-\d\d-\d\d", dia) else None)
    return list(vistas.values())


def ligar_edicoes(edicoes: list[Edicao], colecoes: list[dict], dias: int) -> dict[str, str]:
    """Código da Liga por coleção. PT exige nome igual; JP exige código igual. Data distante ou empate fica sem vínculo."""
    ligadas: dict[str, str] = {}
    for c in colecoes:
        if c["language"] == "ja":
            achadas = [e for e in edicoes if normalizar(e.codigo) == normalizar(c["tcg_id"])]
        else:
            nomes = {normalizar(n) for n in (c["name"], c["name_en"]) if n}
            achadas = [e for e in edicoes if nomes & {normalizar(n) for n in (e.nome_en, e.nome_pt) if n}]
        if c["release_date"]:
            achadas = [e for e in achadas if e.lancamento and abs((e.lancamento - c["release_date"]).days) <= dias]
        if len(achadas) == 1:
            ligadas[c["id"]] = achadas[0].codigo
    # Um código não pode servir a duas coleções do mesmo idioma.
    usos: dict[tuple[str, str], int] = {}
    for chave, codigo in ligadas.items():
        usos[chave[:2], codigo] = usos.get((chave[:2], codigo), 0) + 1
    return {chave: codigo for chave, codigo in ligadas.items() if usos[chave[:2], codigo] == 1}


class ProdutoLiga(Modelo):
    """Um produto lacrado na busca da Liga: nome, região, tipo e menor, médio e maior preço dos anúncios."""
    codigo: str                      # pcode da Liga
    nome: str
    regiao: str                      # br, en, ja, zh...; sem prefixo no nome, a Liga lista o produto nacional
    tipo: str                        # booster, caixa, etb, blister, box, lata ou outro
    url: str
    imagem: str | None
    menor: Decimal | None
    medio: Decimal | None
    maior: Decimal | None


REGIOES = {"PT-BR": "br", "ING": "en", "JAP": "ja", "CHN": "zh", "HK-TW": "zh", "COR": "ko", "KOR": "ko", "TAI": "zh"}
# Acessórios e caixas vazias aparecem na mesma busca, mas não são produto lacrado de cartas.
ACESSORIOS = re.compile(r"\b(broches?|alcove|deck ?box|sleeves?|shields?|protetor(es)?|playmat|tapete|pasta|fichario|caixa vazia|dados?|"
                        r"moedas?|marcador(es)?|pins?|porta ?cartas?)\b")


def tipo_do_produto(nome: str) -> str | None:
    """Tipo pelo nome que a Liga dá ao produto. None para acessórios."""
    n = unicodedata.normalize("NFKD", nome.casefold()).encode("ascii", "ignore").decode()
    if ACESSORIOS.search(n):
        return None
    regras = (("caixa", r"booster ?box|caixa de booster|display"), ("etb", r"treinador avancado|elite trainer"),
              ("blister", r"blister"), ("lata", r"\blata\b|\btin\b"), ("booster", r"\bbooster\b|envelope|pacote"),
              ("box", r"\bbox\b|colecao|kit|caixa"))
    return next((tipo for tipo, padrao in regras if re.search(padrao, n)), "outro")


# Categorias de produto da Liga (busca "categ=N searchprod=1"). Acessórios (sleeves, playmats, broches...) ficam de fora.
CATEGORIAS = {"10": "caixa", "27": "etb", "25": "blister", "21": "booster", "28": "box", "24": "lata", "38": "box",
              "57": "box", "26": "outro"}


def _produto(link, imagem, precos: list[Decimal | None], categoria: str | None) -> ProdutoLiga | None:
    url = urljoin(BASE, str(link["href"]))
    codigo = next(iter(parse_qs(urlsplit(url).query).get("pcode", [])), "")
    if not url_segura(url) or not codigo.isdigit():
        return None
    rotulo = unescape(link.get_text(" ", strip=True)) or unescape(next(iter(parse_qs(urlsplit(url).query).get("prod", [])), ""))
    prefixo = re.match(r"\(([A-Z-]+)\)\s*", rotulo)
    regiao = REGIOES.get(prefixo[1], prefixo[1].lower()) if prefixo else "br"
    nome = rotulo[prefixo.end():] if prefixo else rotulo
    if categoria is not None and categoria not in CATEGORIAS:
        return None
    tipo = tipo_do_produto(nome)
    if not tipo:
        return None
    # A categoria da Liga decide caixa, ETB, blister e lata; para boxes e kits, o nome diz mais (kit de blisters é blister).
    if categoria in ("10", "27", "25", "24", "21") or (tipo == "outro" and categoria):
        tipo = CATEGORIAS[categoria]
    fonte = str(imagem["data-src"]) if imagem else ""
    return ProdutoLiga(codigo=codigo, nome=nome, regiao=regiao, tipo=tipo, url=url,
                       imagem=("https:" + fonte) if fonte.startswith("//") else None, menor=precos[0], medio=precos[1], maior=precos[2])


def ler_produtos(html: bytes) -> list[ProdutoLiga]:
    """Produtos da busca, nos dois layouts da Liga: a grade antiga (`div.mtg-single`, com menor, médio e maior preço)
    e os cartões novos (`div.card-lg`, com "À partir de" e a categoria). Cartas da mesma página ficam de fora."""
    sopa = BeautifulSoup(html, "html.parser")
    produtos: dict[str, ProdutoLiga] = {}
    for bloco in sopa.select("div.mtg-single"):
        link = bloco.select_one(".mtg-name-prod a[href]")
        if link:
            precos = [_reais(no.get_text()) if (no := bloco.select_one(f".price-{campo}")) else None for campo in ("min", "avg", "max")]
            if (p := _produto(link, bloco.select_one("img[data-src]"), precos, None)):
                produtos[p.codigo] = p
    for bloco in sopa.select("div.card-lg"):
        link = bloco.select_one(".card-title a[href*='prod/view']")
        if not link:
            continue
        menor = _reais(no.get_text()) if (no := bloco.select_one(".smallest-price")) else None
        secao = bloco.select_one(".card-section a[href]")
        achada = re.search(r"categ(?:=|%3D)(\d+)", str(secao["href"])) if secao else None
        if (p := _produto(link, bloco.select_one("img[data-src]"), [menor, None, None], achada[1] if achada else "")):
            produtos.setdefault(p.codigo, p)
    return list(produtos.values())


def total_da_busca(html: bytes) -> int | None:
    """Quantos itens a busca encontrou (a página mostra até 40 e carrega o resto sob demanda)."""
    achado = re.search(rb"mcards\.setTotalReg\((\d+)\)", html)
    return int(achado[1]) if achado else None


class Liga:
    fonte = "liga"

    def __init__(self, cliente: Cliente | None = None):
        self.cliente = cliente or Cliente("liga")

    def buscar_catalogo(self) -> list:
        return []                          # o catálogo oficial do PokeDecks vem do TCGdex

    def buscar_candidatos(self, nome: str) -> list[Candidato]:
        return ler_candidatos(self.cliente.get(url_busca(nome)).corpo)

    def buscar_edicoes(self) -> list[Edicao]:
        return ler_edicoes(self.cliente.get(URL_EDICOES).corpo)

    def buscar_produtos(self, termo: str) -> tuple[list[ProdutoLiga], int | None, datetime]:
        resposta = self.cliente.get(url_busca(termo))
        return ler_produtos(resposta.corpo), total_da_busca(resposta.corpo), resposta.quando

    def buscar_colecao(self, codigo: str) -> tuple[list[ItemColecao], datetime]:
        resposta = self.cliente.get(url_colecao(codigo))
        return ler_colecao(resposta.corpo), resposta.quando

    def buscar_pagina(self, url: str, **carta) -> PaginaLiga:
        if not url_segura(url) or parse_qs(urlsplit(url).query).get("view") != ["cards/card"]:
            raise ValueError("O preço requer uma página de carta da Liga Pokémon.")
        resposta = self.cliente.get(url)
        return ler_pagina(resposta.corpo, resposta.quando, **carta)

    def buscar_precos(self, alvo: str) -> list[LeituraPreco]:
        return self.buscar_pagina(alvo).leituras(alvo)
