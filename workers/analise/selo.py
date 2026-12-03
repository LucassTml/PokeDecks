"""Selo de confiabilidade: regras e estatística, com motivos em português. Nunca usa LLM."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from statistics import mean, pstdev

from ..config import carregar

# Sinal desligado -> como ele é descrito na avaliação parcial.
ROTULOS = {
    "nova": "data de lançamento", "liquidez": "vendas concluídas", "pedido_vendido": "preço pedido x vendido",
    "dispersao": "dispersão dos anúncios", "salto": "volume na variação de preço", "concentracao": "vendedores",
    "internacional": "comparação internacional",
}


@dataclass
class Sinais:
    """O que se sabe sobre a variante. None significa que a fonte não informa."""
    preco: float
    capturado: datetime
    agora: datetime
    leituras: int
    fonte: str = "liga"
    lancamento: date | None = None
    minimo: float | None = None
    maximo: float | None = None
    anuncios: list[float] | None = None
    ofertas: int | None = None
    vendedores: int | None = None
    maior_vendedor: float | None = None
    vendas_30: int | None = None
    mediana_vendas: float | None = None
    vendas_3m: int | None = None          # piso da faixa publicada; vale quando não há lista de vendas
    media_vendas_3m: float | None = None
    preco_7_dias: float | None = None
    internacional: float | None = None


@dataclass
class Selo:
    score: int
    nivel: str
    motivos: list[str] = field(default_factory=list)
    desligados: list[str] = field(default_factory=list)

    @property
    def parcial(self) -> bool:
        return bool(self.desligados)


def _vezes(valor: float) -> str:
    return f"{valor:.1f}".replace(".", ",") + "×"


def avaliar(s: Sinais) -> Selo:
    cfg = carregar("selo")
    lim, penas = cfg["limites"], cfg["penalidades"]
    pontos, motivos, desligados = 100, [], []

    def aplicar(chave: str, motivo: str) -> None:
        nonlocal pontos
        pontos -= penas[chave]
        motivos.append(motivo)

    # Coleção recente
    if s.lancamento is None:
        desligados.append("nova")
    else:
        idade = (s.agora.date() - s.lancamento).days
        if idade < 0:
            aplicar("nova", "Coleção ainda não lançada: preço de pré-venda")
        elif idade < lim["nova_dias"]:
            aplicar("nova", f"Coleção lançada há {idade} dias: preços costumam cair nas primeiras semanas")
        elif idade < lim["recente_dias"]:
            aplicar("recente", f"Coleção lançada há {idade} dias: preços ainda podem cair")

    # Liquidez: pouca venda com muito anúncio aberto
    if s.ofertas is None or (s.vendas_30 is None and s.vendas_3m is None):
        desligados.append("liquidez")
    elif s.vendas_30 is None:
        if s.vendas_3m < lim["vendas_3m_minimas"] and s.ofertas >= lim["muitas_ofertas"]:
            aplicar("liquidez", f"Pouca venda (menos de {lim['vendas_3m_minimas']} em 3 meses, {s.ofertas} ofertas): o preço anunciado pode não ser o preço real")
    elif s.vendas_30 < lim["vendas_minimas"] and s.ofertas >= lim["muitas_ofertas"]:
        vendas = "nenhuma venda" if s.vendas_30 == 0 else f"só {s.vendas_30} venda{'s' if s.vendas_30 > 1 else ''}"
        aplicar("liquidez", f"Pouca venda ({vendas} em 30 dias, {s.ofertas} ofertas): o preço anunciado pode não ser o preço real")

    # Pedido muito acima do vendido
    vendido = s.mediana_vendas or s.media_vendas_3m
    if vendido is None:
        desligados.append("pedido_vendido")
    elif s.preco / vendido > lim["pedido_vendido"]:
        aplicar("pedido_vendido", f"Anúncios bem acima das vendas reais ({_vezes(s.preco / vendido)})")

    # Dispersão: distância entre extremos ou coeficiente de variação
    cv = pstdev(s.anuncios) / mean(s.anuncios) if s.anuncios and len(s.anuncios) >= 3 else None
    if not (s.minimo and s.maximo) and cv is None:
        desligados.append("dispersao")
    elif (s.minimo and s.maximo and s.maximo / s.minimo > lim["dispersao"]) or (cv or 0) > lim["coeficiente_variacao"]:
        aplicar("dispersao", "Preços muito espalhados entre vendedores")

    # Salto sem volume
    poucas = s.vendas_30 < lim["vendas_minimas"] if s.vendas_30 is not None else \
        None if s.vendas_3m is None else s.vendas_3m < lim["vendas_3m_minimas"]
    if s.preco_7_dias is None or poucas is None:
        desligados.append("salto")
    elif s.preco / s.preco_7_dias > lim["salto"] and poucas:
        aplicar("salto", f"Subida brusca de {round((s.preco / s.preco_7_dias - 1) * 100)}% em 7 dias com pouquíssimas vendas")

    # Vendedores concentrados
    if s.vendedores is None and s.maior_vendedor is None:
        desligados.append("concentracao")
    elif (s.vendedores is not None and s.vendedores < lim["vendedores_minimos"]) or (s.maior_vendedor or 0) > lim["concentracao"]:
        aplicar("concentracao", "Poucos vendedores controlam a oferta")

    # Diferença internacional (só faz sentido para o preço no Brasil)
    if s.fonte == "liga":
        if not s.internacional:
            desligados.append("internacional")
        else:
            razao = s.preco / (s.internacional * lim["fator_importacao"])
            if razao > lim["internacional_alto"]:
                aplicar("internacional", f"Muito acima do mercado internacional ({_vezes(razao)} com frete e impostos)")
            elif razao < lim["internacional_baixo"]:
                aplicar("internacional", f"Muito abaixo do mercado internacional ({_vezes(razao)} com frete e impostos)")

    # Dados desatualizados
    horas = (s.agora - s.capturado).total_seconds() / 3600
    if horas > lim["desatualizado_horas"]:
        aplicar("desatualizado", f"Última leitura há {int(horas // 24)} dias: o preço pode estar desatualizado")

    # Pouco histórico
    if s.leituras < cfg["leituras_minimas"]:
        aplicar("historico", f"Histórico curto para avaliar ({s.leituras} leitura{'s' if s.leituras != 1 else ''})")

    pontos = max(0, pontos)
    if pontos >= cfg["verde"] and s.leituras >= cfg["leituras_minimas"]:
        nivel = "Confiável"
    else:
        nivel = "Atenção" if pontos >= cfg["amarelo"] else "Não confiável"
    return Selo(pontos, nivel, motivos or ["Indicadores disponíveis dentro dos limites"], [ROTULOS[d] for d in desligados])
