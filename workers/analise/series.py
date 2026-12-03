"""Índices de mercado, curva de lançamento e valor esperado do booster."""
from __future__ import annotations

from bisect import bisect_right
from collections import defaultdict
from datetime import date
from statistics import median, quantiles
from typing import Iterable, Mapping

from ..config import carregar

Serie = list[tuple[date, float]]


def indice_encadeado(series: Mapping[str, Serie], datas: Iterable[date], *, minimo: int, tolerancia: int = 8) -> list[tuple[date, float, int]]:
    """Índice base 100. Cada passo compara só as cartas presentes nas duas datas.

    O encadeamento evita que a entrada de uma carta cara pareça alta do mercado.
    """
    resultado: list[tuple[date, float, int]] = []
    valor, anteriores = 100.0, {}
    cursores = {k: ([d for d, _ in s], [p for _, p in s]) for k, s in series.items()}
    for dia in sorted(datas):
        atuais = {}
        for chave, (dias, precos) in cursores.items():
            posicao = bisect_right(dias, dia) - 1
            if posicao >= 0 and (dia - dias[posicao]).days <= tolerancia:
                atuais[chave] = precos[posicao]
        if len(atuais) < minimo:
            continue
        comuns = atuais.keys() & anteriores.keys()
        if anteriores:
            if len(comuns) < minimo:
                continue
            valor *= sum(atuais[k] for k in comuns) / sum(anteriores[k] for k in comuns)
        resultado.append((dia, round(valor, 4), len(atuais)))
        anteriores = atuais
    return resultado


def curva_de_lancamento(itens: Iterable[tuple[str, str, date, Serie]]) -> list[dict]:
    """itens: (coleção, raridade, lançamento, série). Razão de cada preço contra o primeiro após o lançamento."""
    cfg = carregar("mercado")["curva"]
    passo = cfg["passo_dias"]
    grupos: dict[tuple[str, int], list[tuple[str, float]]] = defaultdict(list)
    for colecao, raridade, lancamento, serie in itens:
        iniciais = [p for d, p in serie if 0 <= (d - lancamento).days < passo * 2]
        if not iniciais or iniciais[0] < cfg["preco_minimo_usd"]:
            continue
        base = iniciais[0]
        for faixa in range(0, cfg["janela_dias"] + 1, passo):
            no_passo = [p for d, p in serie if faixa <= (d - lancamento).days < faixa + passo]
            if no_passo:
                grupos[raridade, faixa].append((colecao, no_passo[-1] / base))
    curva = []
    for (raridade, faixa), pontos in sorted(grupos.items()):
        colecoes, razoes = {c for c, _ in pontos}, [r for _, r in pontos]
        if len(colecoes) < cfg["colecoes_minimas"] or len(razoes) < cfg["amostra_minima"]:
            continue
        q1, _, q3 = quantiles(razoes, n=4)
        curva.append({"rarity": raridade, "day_offset": faixa, "median_ratio": round(median(razoes), 4), "p25": round(q1, 4),
                      "p75": round(q3, 4), "sample": len(razoes), "sets": len(colecoes)})
    return curva


def valor_esperado(chances: Mapping[str, float], precos: Mapping[str, list[float]]) -> tuple[float, list[str]]:
    """Soma de chance × preço médio por raridade. Devolve também as raridades sem cotação."""
    total, ausentes = 0.0, []
    for raridade, chance in chances.items():
        cotacoes = precos.get(raridade) or []
        if not cotacoes:
            ausentes.append(raridade)
            continue
        total += chance * sum(cotacoes) / len(cotacoes)
    return round(total, 2), ausentes
