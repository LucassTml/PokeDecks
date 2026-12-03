"""Câmbio PTAX de fechamento (venda) do Banco Central."""
from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from urllib.parse import quote, urlencode

from ..modelos import Taxa
from ..rede import Cliente

PTAX = "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata"
MOEDAS = ("USD", "EUR", "JPY")
ROTA = "CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)"


class Ptax:
    fonte = "ptax"

    def __init__(self, cliente: Cliente | None = None):
        self.cliente = cliente or Cliente("ptax")

    def buscar_taxas(self, inicio: date, fim: date) -> list[Taxa]:
        taxas = []
        for moeda in MOEDAS:
            primeiro = inicio
            while primeiro <= fim:
                ultimo = min(fim, primeiro + timedelta(days=179))
                args = urlencode({
                    "@moeda": f"'{moeda}'", "@dataInicial": primeiro.strftime("'%m-%d-%Y'"),
                    "@dataFinalCotacao": ultimo.strftime("'%m-%d-%Y'"), "$format": "json",
                    "$filter": "tipoBoletim eq 'Fechamento'", "$select": "cotacaoVenda,dataHoraCotacao,tipoBoletim",
                }, safe="@$,'", quote_via=quote)
                for item in self.cliente.get(f"{PTAX}/{ROTA}?{args}").json()["value"]:
                    if item["tipoBoletim"] == "Fechamento" and item["cotacaoVenda"] > 0:
                        taxas.append(Taxa(dia=date.fromisoformat(item["dataHoraCotacao"][:10]), moeda=moeda,
                                          valor=Decimal(str(item["cotacaoVenda"]))))
                primeiro = ultimo + timedelta(days=1)
        return taxas
