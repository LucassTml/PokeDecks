from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import pytest

from workers.analise.carteira import Posicao, aplicar, patrimonio_diario, posicoes
from workers.analise.preco_justo import custo_importacao, mediana_ponderada, preco_justo
from workers.analise.selo import Sinais, avaliar
from workers.analise.series import curva_de_lancamento, indice_encadeado, valor_esperado

from .conftest import AGORA

BOA = dict(preco=100.0, capturado=AGORA, agora=AGORA, leituras=20, lancamento=date(2025, 1, 1), minimo=90.0, maximo=140.0, ofertas=20,
           vendedores=10, maior_vendedor=.2, vendas_30=12, mediana_vendas=95.0, preco_7_dias=98.0, internacional=75.0)


def selo(**extra):
    return avaliar(Sinais(**(BOA | extra)))


def test_selo_completo_e_confiavel():
    s = selo()
    assert (s.score, s.nivel, s.parcial) == (100, "Confiável", False)


@pytest.mark.parametrize(("mudanca", "trecho", "pena"), [
    ({"lancamento": AGORA.date() - timedelta(days=12)}, "lançada há 12 dias", 28),
    ({"lancamento": AGORA.date() - timedelta(days=45)}, "lançada há 45 dias", 14),
    ({"lancamento": AGORA.date() + timedelta(days=5)}, "não lançada", 28),
    ({"vendas_30": 2}, "só 2 vendas", 18),
    ({"mediana_vendas": 60.0}, "acima das vendas reais", 15),
    ({"maximo": 300.0}, "espalhados", 14),
    ({"anuncios": [10.0, 100.0, 400.0]}, "espalhados", 14),
    ({"preco_7_dias": 70.0, "vendas_30": 2, "ofertas": 4}, "Subida brusca de 43%", 20),
    ({"maior_vendedor": .6}, "Poucos vendedores", 15),
    ({"vendedores": 2}, "Poucos vendedores", 15),
    ({"internacional": 30.0}, "Muito acima do mercado internacional", 15),
    ({"internacional": 300.0}, "Muito abaixo do mercado internacional", 15),
    ({"capturado": AGORA - timedelta(hours=72)}, "há 3 dias", 25),
    ({"leituras": 2}, "Histórico curto", 18),
])
def test_cada_sinal_do_selo(mudanca, trecho, pena):
    s = selo(**mudanca)
    assert s.score == 100 - pena and any(trecho in m for m in s.motivos) and len(s.motivos) == 1


def test_dado_ausente_desliga_o_sinal_e_avisa_avaliacao_parcial():
    s = selo(vendas_30=None, mediana_vendas=None, vendedores=None, maior_vendedor=None, ofertas=None)
    assert s.score == 100 and s.parcial
    assert {"vendas concluídas", "preço pedido x vendido", "volume na variação de preço", "vendedores"} == set(s.desligados)


def test_resumo_de_tres_meses_liga_os_sinais_de_venda():
    sem_lista = dict(vendas_30=None, mediana_vendas=None)
    s = selo(**sem_lista, vendas_3m=10, media_vendas_3m=95.0)
    assert s.score == 100 and not s.parcial
    assert "menos de 5 em 3 meses" in selo(**sem_lista, vendas_3m=1, media_vendas_3m=95.0).motivos[0]
    assert "acima das vendas reais (1,7×)" in selo(**sem_lista, vendas_3m=10, media_vendas_3m=60.0).motivos[0]
    assert "Subida brusca" in selo(**sem_lista, vendas_3m=1, media_vendas_3m=95.0, preco_7_dias=70.0, ofertas=4).motivos[0]


def test_preco_justo_com_resumo_de_tres_meses():
    assert (preco_justo([], 40.0, (100.0, 10)).valor, preco_justo([], 40.0, (100.0, 10)).metodo) == (100.0, "vendas_3m")
    misto = preco_justo([], 40.0, (100.0, 1))
    assert misto.metodo == "misto_3m" and misto.valor == 60.0        # 1/3 das vendas e 2/3 do internacional
    # Havendo venda por venda, o resumo não entra.
    assert preco_justo([(1, 80.0, 5)], 40.0, (100.0, 10)).metodo == "vendas"


def test_historico_curto_nunca_fica_verde_e_soma_de_sinais_vira_vermelho():
    assert selo(leituras=2).nivel == "Atenção"
    s = selo(lancamento=AGORA.date(), vendas_30=0, mediana_vendas=50.0, capturado=AGORA - timedelta(days=4))
    assert s.nivel == "Não confiável" and s.score < 45
    assert selo(**{k: v for k, v in {"capturado": AGORA - timedelta(days=90), "leituras": 1, "vendas_30": 0, "mediana_vendas": 10.0, "maximo": 900.0,
                                     "preco_7_dias": 10.0, "vendedores": 1, "internacional": 5.0, "lancamento": AGORA.date()}.items()}).score == 0


def test_referencia_internacional_nao_se_compara_consigo():
    s = selo(fonte="tcgplayer", internacional=1.0)
    assert s.score == 100 and "comparação internacional" not in s.desligados


def test_preco_justo_pesa_vendas_recentes():
    assert mediana_ponderada([(10, 1), (20, 1)]) == 15 and mediana_ponderada([(10, 1), (20, 3)]) == 20
    recente = preco_justo([(1, 100.0, 1), (2, 102.0, 1), (80, 40.0, 1), (85, 42.0, 1)], 500.0)
    assert recente.metodo == "vendas" and recente.valor >= 100
    assert preco_justo([], 80.0).metodo == "internacional" and preco_justo([], None) is None
    misto = preco_justo([(1, 100.0, 1)], 40.0)
    assert misto.metodo == "misto" and misto.valor == 60.0          # 1 de 3 vendas: peso 1/3
    assert preco_justo([(200, 10.0, 5)], 40.0).metodo == "internacional"   # venda antiga não entra
    assert preco_justo([(1, 100.0, 1)], None).valor == 100.0


def test_custo_de_importacao():
    assert custo_importacao(100) == pytest.approx((100 + 25) * 1.6 / .83 * 1.0438, abs=.01)


def test_indice_encadeado_ignora_carta_cara_que_entra():
    d = [date(2026, 1, 1), date(2026, 1, 8), date(2026, 1, 15)]
    series = {"a": [(d[0], 10.0), (d[1], 11.0), (d[2], 11.0)], "b": [(d[0], 20.0), (d[1], 22.0), (d[2], 22.0)], "cara": [(d[1], 5000.0), (d[2], 5000.0)]}
    assert [v for _, v, _ in indice_encadeado(series, d, minimo=2)] == [100.0, 110.0, 110.0]
    assert indice_encadeado(series, d, minimo=5) == []


def test_curva_exige_colecoes_e_amostra():
    inicio = date(2025, 1, 1)
    itens = [(f"c{n % 3}", "Rara", inicio, [(inicio, 10.0), (inicio + timedelta(days=30), 8.0)]) for n in range(9)]
    curva = {p["day_offset"]: p for p in curva_de_lancamento(itens)}
    assert curva[0]["median_ratio"] == 1 and curva[28]["median_ratio"] == .8 and curva[28]["sets"] == 3
    assert curva_de_lancamento([("c0", *i[1:]) for i in itens]) == []       # uma coleção só não vira padrão
    assert curva_de_lancamento(itens[:4]) == []


def test_valor_esperado_lista_raridade_sem_cotacao():
    assert valor_esperado({"Rara": .5, "Ultra": .1}, {"Rara": [4.0, 6.0]}) == (2.5, ["Ultra"])


def lote(numero, tipo, qtd, preco, dia, **extra):
    return {"id": str(numero), "variant_id": "v", "kind": tipo, "quantity": qtd, "unit_brl": Decimal(preco), "day": date(2026, 11, dia),
            "condition": "NM", "grader": "", "grade": "", "created_at": datetime(2026, 12, 1, 0, numero, tzinfo=timezone.utc)} | extra


def test_custo_medio_venda_e_troca():
    p = posicoes([lote(1, "buy", 2, "100", 1), lote(2, "buy", 2, "200", 2), lote(3, "sell", 1, "250", 3), lote(4, "trade", 1, "150", 4)])
    (posicao,) = p.values()
    assert (posicao.quantidade, posicao.custo, posicao.realizado) == (2, 300, 100)      # médio 150: lucro 100 na venda e 0 na troca


def test_condicoes_e_notas_sao_posicoes_separadas():
    p = posicoes([lote(1, "buy", 1, "100", 1), lote(2, "buy", 1, "50", 1, condition="SP"), lote(3, "buy", 1, "900", 1, grader="PSA", grade="10")])
    assert len(p) == 3


def test_lancamento_retroativo_entra_na_ordem_da_data():
    p = posicoes([lote(2, "sell", 1, "90", 5), lote(1, "buy", 1, "100", 3), lote(3, "buy", 1, "40", 1)])
    (posicao,) = p.values()
    assert posicao.realizado == 20 and posicao.custo == 70
    with pytest.raises(ValueError, match="saldo"):
        posicoes([lote(1, "buy", 1, "100", 5), lote(2, "sell", 1, "90", 4)])
    with pytest.raises(ValueError):
        aplicar(Posicao(), "buy", 0, Decimal(1))


def test_patrimonio_diario_usa_ultima_cotacao_conhecida():
    dias = patrimonio_diario([lote(1, "buy", 2, "10", 1), lote(2, "sell", 1, "30", 4), lote(3, "buy", 1, "99", 2, grader="PSA", grade="9")],
                             {"v": [(date(2026, 11, 2), Decimal(15)), (date(2026, 11, 5), Decimal(20))]}, date(2026, 11, 5), ["v"])
    assert [(d.valor, d.custo, d.sem_preco, d.nao_confiavel) for d in dias] == [
        (0, 0, 2, 0), (30, 20, 1, 30), (30, 20, 1, 30), (15, 10, 1, 15), (20, 10, 1, 20)]
    # Dia 2: primeira cotação, não é ganho. Dia 4: vende a 30 uma carta cotada a 15. Dia 5: a que ficou sobe de 15 para 20.
    assert [d.ganho for d in dias] == [0, 0, 0, 15, 5]
    assert patrimonio_diario([], {}, date(2026, 11, 5)) == []


def test_ganho_do_dia_desconta_compras():
    precos = {"v": [(date(2026, 11, 1), Decimal(10)), (date(2026, 11, 3), Decimal(12))]}
    dias = patrimonio_diario([lote(1, "buy", 1, "8", 1), lote(2, "buy", 5, "10", 2), lote(3, "sell", 6, "11", 3), lote(4, "buy", 1, "50", 2, variant_id="x"),
                              lote(5, "sell", 1, "70", 3, variant_id="x")], precos, date(2026, 11, 4))
    # Compra abaixo do mercado (+2), compra a preço de mercado (0), venda abaixo do novo preço (+6) e lucro da carta sem cotação (+20).
    assert [d.ganho for d in dias] == [2, 0, 26, 0]
