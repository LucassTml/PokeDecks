"""Preço justo: mediana das vendas recentes ponderada pela proximidade no tempo."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

from ..config import carregar


@dataclass(frozen=True)
class PrecoJusto:
    valor: float
    metodo: str
    vendas: int


def mediana_ponderada(pares: Iterable[tuple[float, float]]) -> float:
    ordenados = sorted(pares)
    metade, acumulado = sum(peso for _, peso in ordenados) / 2, 0.0
    for posicao, (valor, peso) in enumerate(ordenados):
        acumulado += peso
        if acumulado > metade:
            return valor
        if acumulado == metade:            # empate exato: média com o próximo valor
            return (valor + ordenados[min(posicao + 1, len(ordenados) - 1)][0]) / 2
    return ordenados[-1][0]


def preco_justo(vendas: Iterable[tuple[float, float, int]], internacional: float | None,
                resumo_3m: tuple[float, int] | None = None) -> PrecoJusto | None:
    """vendas: (dias atrás, preço em R$, quantidade). Com pouca venda, o internacional completa o cálculo.

    resumo_3m: (média vendida em R$, piso de unidades), usado quando a fonte não publica venda por venda.
    """
    cfg = carregar("mercado")["preco_justo"]
    recentes = [(dias, preco, qtd) for dias, preco, qtd in vendas if 0 <= dias <= cfg["janela_dias"]]
    total = sum(qtd for _, _, qtd in recentes)
    if not total and resumo_3m:
        media, unidades = resumo_3m
        if unidades >= cfg["vendas_minimas"] or not internacional:
            return PrecoJusto(round(media, 2), "vendas_3m", unidades)
        peso = unidades / cfg["vendas_minimas"]
        return PrecoJusto(round(peso * media + (1 - peso) * internacional, 2), "misto_3m", unidades)
    if not total:
        return PrecoJusto(round(internacional, 2), "internacional", 0) if internacional else None
    mediana = mediana_ponderada((preco, qtd * 0.5 ** (dias / cfg["meia_vida_dias"])) for dias, preco, qtd in recentes)
    if total >= cfg["vendas_minimas"] or not internacional:
        return PrecoJusto(round(mediana, 2), "vendas", total)
    peso = total / cfg["vendas_minimas"]
    return PrecoJusto(round(peso * mediana + (1 - peso) * internacional, 2), "misto", total)


def custo_importacao(preco_brl: float) -> float:
    """Quanto a carta custaria posta no Brasil: frete, imposto, ICMS por dentro e taxa do cartão."""
    cfg = carregar("mercado")["importacao"]
    base = (preco_brl + cfg["frete_fixo_brl"]) * (1 + cfg["imposto"])
    return round(base / (1 - cfg["icms"]) * (1 + cfg["taxa_cartao"]), 2)
