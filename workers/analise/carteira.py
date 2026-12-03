"""Carteira: custo médio, lucro realizado e patrimônio diário."""
from __future__ import annotations

from bisect import bisect_right
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Iterable, Mapping

Chave = tuple[str, str, str, str]          # variante, condição, graduadora, nota


@dataclass
class Posicao:
    quantidade: int = 0
    custo: Decimal = Decimal(0)
    realizado: Decimal = Decimal(0)


def aplicar(posicao: Posicao, tipo: str, quantidade: int, unitario: Decimal) -> None:
    if quantidade <= 0 or unitario < 0:
        raise ValueError("Lote inválido")
    if tipo == "buy":
        posicao.quantidade += quantidade
        posicao.custo += quantidade * unitario
        return
    if tipo not in ("sell", "trade") or posicao.quantidade < quantidade:
        raise ValueError("A saída excede o saldo disponível")
    # Custo médio: a saída leva a fração proporcional do custo acumulado.
    base = posicao.custo * quantidade / posicao.quantidade
    posicao.quantidade -= quantidade
    posicao.custo -= base
    posicao.realizado += quantidade * unitario - base


def ordenar(lancamentos: Iterable[Mapping]) -> list[Mapping]:
    return sorted(lancamentos, key=lambda t: (t["day"], t["created_at"], str(t["id"])))


def chave(t: Mapping) -> Chave:
    return t["variant_id"], t["condition"], t.get("grader") or "", t.get("grade") or ""


def posicoes(lancamentos: Iterable[Mapping]) -> dict[Chave, Posicao]:
    resultado: dict[Chave, Posicao] = {}
    for t in ordenar(lancamentos):
        aplicar(resultado.setdefault(chave(t), Posicao()), t["kind"], t["quantity"], Decimal(str(t["unit_brl"])))
    return resultado


@dataclass
class Dia:
    dia: date
    valor: Decimal
    custo: Decimal
    sem_preco: int
    nao_confiavel: Decimal
    ganho: Decimal = Decimal(0)


def patrimonio_diario(lancamentos: Iterable[Mapping], precos: Mapping[str, list[tuple[date, Decimal]]], ate: date,
                      nao_confiaveis: Iterable[str] = ()) -> list[Dia]:
    """Valor de cada dia usando a última cotação conhecida até aquele dia.

    Cartas graduadas e variantes sem cotação ficam fora do valor e do custo do dia e entram em sem_preco.
    O ganho do dia desconta compras e soma vendas. A primeira cotação de uma carta que já estava na carteira não é
    valorização: nesse dia só conta o que foi realizado.
    """
    fila = ordenar(lancamentos)
    if not fila:
        return []
    duvidosas, series = set(nao_confiaveis), {v: ([d for d, _ in s], [p for _, p in s]) for v, s in precos.items()}
    atuais: dict[Chave, Posicao] = {}
    dias, indice, dia = [], 0, fila[0]["day"]
    while dia <= ate:
        antes = {c: (p.quantidade, p.realizado) for c, p in atuais.items()}
        fluxo: dict[Chave, Decimal] = {}
        while indice < len(fila) and fila[indice]["day"] <= dia:
            t = fila[indice]
            c, unitario = chave(t), Decimal(str(t["unit_brl"]))
            aplicar(atuais.setdefault(c, Posicao()), t["kind"], t["quantity"], unitario)
            fluxo[c] = fluxo.get(c, Decimal(0)) + t["quantity"] * unitario * (-1 if t["kind"] == "buy" else 1)
            indice += 1
        total, custo, falta, incerto, ganho = Decimal(0), Decimal(0), 0, Decimal(0), Decimal(0)
        for c, posicao in atuais.items():
            variante, _, graduadora, _ = c
            quantidade, realizado = antes.get(c, (0, Decimal(0)))
            if not posicao.quantidade and not quantidade and c not in fluxo:
                continue
            datas, valores = series.get(variante, ([], []))
            posicao_serie = bisect_right(datas, dia) - 1
            anterior = bisect_right(datas, dia - timedelta(days=1)) - 1
            if graduadora or posicao_serie < 0 or (quantidade and anterior < 0):
                ganho += posicao.realizado - realizado
            else:
                ganho += valores[posicao_serie] * posicao.quantidade + fluxo.get(c, Decimal(0))
                ganho -= valores[anterior] * quantidade if quantidade else 0
            if not posicao.quantidade:
                continue
            if graduadora or posicao_serie < 0:
                falta += posicao.quantidade
                continue
            parcela = valores[posicao_serie] * posicao.quantidade
            total, custo = total + parcela, custo + posicao.custo
            if variante in duvidosas:
                incerto += parcela
        dias.append(Dia(dia, total, custo, falta, incerto, ganho))
        dia += timedelta(days=1)
    return dias
