"""Métricas de preços e custo médio ponderado por quantidade."""
from datetime import date, datetime, timezone
from decimal import Decimal
import json
from pathlib import Path

CONFIG = json.loads(Path(__file__).with_name("settings.json").read_text())["score"]


def reliability(reading: dict, *, now: datetime, release: date | None, reads: int,
                sales_30=None, sold_median=None, prior_week=None, international=None, largest_share=None):
    cfg, reasons, points = CONFIG, [], 100

    def penalize(key, reason):
        nonlocal points
        points -= cfg["penalties"][key]
        reasons.append(reason)

    age = (now.date() - release).days if release else None
    if age is not None and age < cfg["new_days"]:
        penalize("new", "Coleção lançada há menos de 30 dias.")
    elif age is not None and age < cfg["recent_days"]:
        penalize("recent", "Coleção em seus primeiros 60 dias.")
    stamp = datetime.fromisoformat(str(reading["captured_at"]).replace("Z", "+00:00"))
    if (now - stamp.replace(tzinfo=stamp.tzinfo or timezone.utc)).total_seconds() > cfg["stale_hours"] * 3600:
        penalize("stale", "Última leitura há mais de 48 horas.")
    if reads < cfg["min_reads"]:
        penalize("short", "Histórico curto para avaliar a tendência.")
    low, high = reading.get("min_brl"), reading.get("max_brl")
    if low and high and float(high)/float(low) > cfg["dispersion_ratio"]:
        penalize("dispersion", "Grande diferença entre o menor e o maior preço.")
    sellers, offers = reading.get("sellers"), reading.get("offers")
    if (sellers is not None and sellers < cfg["min_sellers"]) or (largest_share is not None and largest_share > cfg["concentration"]):
        penalize("sellers", "Oferta concentrada em poucos vendedores.")
    if sales_30 is not None and sales_30 < cfg["min_sales"] and (offers or 0) >= cfg["many_offers"]:
        penalize("liquidity", "Poucas vendas para o volume de anúncios.")
    value = float(reading["brl"])
    if sold_median and value / float(sold_median) > cfg["ask_sold_ratio"]:
        penalize("spread", "Preço anunciado acima das vendas recentes.")
    if prior_week and sales_30 is not None and sales_30 < cfg["min_sales"] and value / float(prior_week) > cfg["jump_ratio"]:
        penalize("jump", "Alta de preço com poucas vendas.")
    if international:
        ratio = value / (float(international) * cfg["import_factor"])
        if not cfg["international_low"] <= ratio <= cfg["international_high"]:
            penalize("international", "Diferença elevada frente à referência internacional.")
    partial = any(v is None for v in (sales_30, sellers, low, high, release))
    if partial:
        reasons.append("Avaliação parcial. Há indicadores sem dados da fonte.")
    points = max(0, points)
    level = "Confiável" if points >= cfg["green"] and reads >= cfg["min_reads"] else "Atenção" if points >= cfg["amber"] else "Não confiável"
    return dict(score=points, level=level, reasons=reasons or ["Indicadores disponíveis dentro dos limites."], partial=partial)


def positions(transactions):
    result = {}
    for item in transactions:
        key = (item["variant_id"], item["condition"])
        qty, cost, realized = result.get(key, (0, Decimal(0), Decimal(0)))
        units, price = item["quantity"], Decimal(str(item["unit_brl"]))
        if units <= 0 or price < 0:
            raise ValueError("Lote inválido")
        if item["kind"] == "buy":
            qty, cost = qty + units, cost + units * price
        elif item["kind"] == "sell" and qty >= units:
            basis = cost * units / qty
            qty, cost, realized = qty - units, cost - basis, realized + units * price - basis
        else:
            raise ValueError("Venda excede o saldo disponível")
        result[key] = (qty, cost, realized)
    return result

