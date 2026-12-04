"""Guia de compra por carta: preço atual, referência brasileira, preço bom e o que a curva de lançamento ainda prevê.

A referência é sempre brasileira (vendas da Liga, preço justo vindo de vendas ou a mediana das leituras da Liga).
O preço internacional não serve: a carta em português costuma custar bem mais na Liga do que a em inglês lá fora,
e "abaixo do internacional" apontaria quase tudo como caro. Sem referência, a situação diz isso.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta


@dataclass(frozen=True)
class Guia:
    atual: float | None
    atual_tipo: str | None           # 'nm' (menor quase nova) ou 'geral' (menor de qualquer estado)
    atual_em: datetime | None
    referencia: float | None
    referencia_tipo: str | None      # 'vendas_3m', 'justo_vendas' ou 'mediana_30'
    bom: float | None
    situacao: str                    # 'bom', 'perto', 'acima', 'sem_referencia' ou 'sem_preco'


def preco_atual(m: dict, agora: datetime, validade_nm: int) -> tuple[float | None, str | None, datetime | None]:
    """O menor quase nova vale enquanto for recente; senão, o menor de qualquer estado publicado pela Liga."""
    if m.get("liga_nm_min_brl") and m.get("liga_nm_at") and agora - m["liga_nm_at"] <= timedelta(days=validade_nm):
        return float(m["liga_nm_min_brl"]), "nm", m["liga_nm_at"]
    if m.get("liga_min_brl"):
        return float(m["liga_min_brl"]), "geral", m.get("captured_at") if m.get("source") == "liga" else None
    return None, None, None


def referencia(m: dict, leituras: int, cfg: dict) -> tuple[float | None, str | None]:
    """A melhor referência brasileira disponível, da mais forte para a mais fraca."""
    if m.get("sold_90_avg_brl") and (m.get("sold_90_units") or 0) >= cfg["vendas_3m_minimas"]:
        return float(m["sold_90_avg_brl"]), "vendas_3m"
    if m.get("fair_brl") and m.get("fair_method") not in (None, "internacional"):
        return float(m["fair_brl"]), "justo_vendas"
    # Mediana do menor preço geral de cada dia: comparável com o menor preço de hoje (a média dos anúncios não é).
    if m.get("liga_min_mediana_30") and leituras >= cfg["leituras_minimas"]:
        return float(m["liga_min_mediana_30"]), "mediana_30"
    return None, None


def guia(m: dict, leituras: int, agora: datetime, cfg: dict) -> Guia:
    atual, tipo, quando = preco_atual(m, agora, cfg["nm_validade_dias"])
    ref, ref_tipo = referencia(m, leituras, cfg)
    bom = round(ref * (1 - cfg["desconto_bom"]), 2) if ref else None
    if atual is None:
        situacao = "sem_preco"
    elif bom is None:
        situacao = "sem_referencia"
    elif atual <= bom:
        situacao = "bom"
    elif atual <= bom * (1 + cfg["perto"]):
        situacao = "perto"
    else:
        situacao = "acima"
    return Guia(atual, tipo, quando, ref, ref_tipo, bom, situacao)


def queda_esperada(curva: dict[int, float], dia: int) -> float | None:
    """Variação mediana que a curva de lançamento ainda prevê de hoje até o fim dela (-0.12: costuma cair mais 12%).

    `curva` liga o dia depois do lançamento à razão mediana sobre o preço do lançamento, por raridade."""
    passados = [d for d in curva if d <= dia]
    if not passados or not curva:
        return None
    hoje, fim = curva[max(passados)], curva[max(curva)]
    if hoje <= 0:
        return None
    return round(fim / hoje - 1, 4)
