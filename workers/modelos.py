"""Modelos trocados entre os adapters e o resto do sistema."""
from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Tipo = Literal["pedido", "vendido", "referencia"]


class Modelo(BaseModel):
    model_config = ConfigDict(frozen=True)


class Taxa(Modelo):
    dia: date
    moeda: str
    valor: Decimal = Field(gt=0)


class LeituraPreco(Modelo):
    """Uma cotação na moeda original. A conversão para reais acontece ao gravar."""
    fonte: str
    variante: str
    quando: datetime
    moeda: str
    minimo: Decimal | None = None
    medio: Decimal | None = None
    maximo: Decimal | None = None
    ofertas: int | None = None
    vendedores: int | None = None
    maior_vendedor: float | None = None
    tipo: Tipo = "pedido"
    origem: Literal["leitura", "historico_fonte"] = "leitura"
    condicao: str = "unspecified"
    id_externo: str | None = None

    @property
    def principal(self) -> Decimal | None:
        return self.medio if self.medio is not None else self.minimo


class Venda(Modelo):
    quando: datetime
    preco: Decimal = Field(gt=0)
    quantidade: int = Field(default=1, gt=0)
    condicao: str | None = None
    moeda: str = "BRL"
    id_externo: str | None = None


class FichaVariante(Modelo):
    acabamento: str
    tcgplayer_id: int | None = None
    cardmarket_id: int | None = None


class FichaCarta(Modelo):
    id: str
    tcg_id: str
    nome: str
    numero: str
    raridade: str | None
    categoria: str | None
    ilustrador: str | None
    imagem: str | None
    tipos: list[str]
    dex: list[int]
    variantes: list[FichaVariante]
    precos: list[LeituraPreco]


class Colecao(Modelo):
    id: str
    tcg_id: str
    idioma: Literal["pt", "ja"]
    nome: str
    serie: str | None
    serie_id: str | None
    lancamento: date | None
    total: int
    oficial: int
    logo: str | None
    simbolo: str | None
    cartas: list[dict]
