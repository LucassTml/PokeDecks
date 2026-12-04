from datetime import datetime, timedelta, timezone

from workers.analise.compras import guia, preco_atual, queda_esperada, referencia

AGORA = datetime(2026, 12, 4, 12, tzinfo=timezone.utc)
CFG = {"desconto_bom": 0.15, "perto": 0.10, "vendas_3m_minimas": 5, "nm_validade_dias": 7, "leituras_minimas": 3}


def test_preco_atual_prefere_quase_nova_recente():
    m = {"liga_nm_min_brl": 90, "liga_nm_at": AGORA - timedelta(days=2), "liga_min_brl": 60, "source": "liga", "captured_at": AGORA}
    assert preco_atual(m, AGORA, 7)[:2] == (90.0, "nm")
    velho = m | {"liga_nm_at": AGORA - timedelta(days=10)}
    assert preco_atual(velho, AGORA, 7)[:2] == (60.0, "geral")
    assert preco_atual({}, AGORA, 7) == (None, None, None)


def test_referencia_so_brasileira_e_da_mais_forte_para_a_mais_fraca():
    base = {"sold_90_avg_brl": 100, "sold_90_units": 10, "fair_brl": 80, "fair_method": "vendas_3m", "liga_min_mediana_30": 70}
    assert referencia(base, 5, CFG) == (100.0, "vendas_3m")
    assert referencia(base | {"sold_90_units": 4}, 5, CFG) == (80.0, "justo_vendas")
    assert referencia(base | {"sold_90_units": 4, "fair_method": "internacional"}, 5, CFG) == (70.0, "mediana_30")
    # Poucas leituras da Liga e preço justo só internacional: sem referência, em vez de comparar com o exterior.
    assert referencia(base | {"sold_90_units": 4, "fair_method": "internacional"}, 2, CFG) == (None, None)


def test_situacao_pelo_preco_bom():
    m = {"liga_min_brl": 80, "source": "liga", "captured_at": AGORA, "sold_90_avg_brl": 100, "sold_90_units": 10}
    g = guia(m, 0, AGORA, CFG)
    assert (g.bom, g.situacao) == (85.0, "bom")
    assert guia(m | {"liga_min_brl": 90}, 0, AGORA, CFG).situacao == "perto"      # até 10% acima de 85
    assert guia(m | {"liga_min_brl": 95}, 0, AGORA, CFG).situacao == "acima"
    assert guia(m | {"sold_90_units": 1}, 0, AGORA, CFG).situacao == "sem_referencia"
    assert guia({}, 0, AGORA, CFG).situacao == "sem_preco"


def test_queda_esperada_pela_curva_de_lancamento():
    curva = {0: 1.0, 7: 0.95, 30: 0.85, 60: 0.80, 120: 0.78}
    assert queda_esperada(curva, 10) == round(0.78 / 0.95 - 1, 4)      # ainda costuma cair uns 18%
    assert queda_esperada(curva, 130) == 0.0
    assert queda_esperada({}, 10) is None
    assert queda_esperada({7: 0.9}, 3) is None
