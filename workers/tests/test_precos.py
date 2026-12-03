from datetime import date, datetime, timezone
from decimal import Decimal

from workers.adapters.tcgcsv import agrupar_por_produto, classificar, horario_da_fonte, leitura, preco_do_acabamento
from workers.adapters.yuyutei import ler_anuncios, ligar
from workers.jobs.precos import _interessa, datas_do_historico

from .conftest import AGORA, FIXTURES


def linha(subtipo="Holofoil", **extra):
    return {"productId": 7, "subTypeName": subtipo, "marketPrice": 3.5, "lowPrice": 2.1} | extra


def test_preco_do_acabamento_nao_mistura_variantes():
    duas = [linha("Normal", marketPrice=1), linha("Reverse Holofoil")]
    assert preco_do_acabamento(duas, "reverse")["subTypeName"] == "Reverse Holofoil"
    assert preco_do_acabamento(duas, "holo") is None            # acabamento sem cotação não herda outro
    assert preco_do_acabamento([linha()], "wpromo")["marketPrice"] == 3.5


def test_leitura_do_tcgplayer():
    item = leitura("pt:x|holo", linha(), AGORA, historico=True)
    assert (item.medio, item.minimo, item.moeda, item.origem, item.tipo) == (Decimal("3.5"), Decimal("2.1"), "USD", "historico_fonte", "referencia")
    assert leitura("x", linha(marketPrice=None), AGORA, historico=False) is None
    assert agrupar_por_produto([linha(), linha(productId=8)], {7}).keys() == {7}


def produto(nome, texto="", **extra):
    return {"productId": 1, "groupId": 2, "name": nome, "url": "https://x", "extendedData": [{"name": "CardText", "value": texto}] + list(extra.get("dados", []))}


def test_lacrado_so_conta_pacotes_quando_a_fonte_diz():
    assert classificar(produto("Scarlet & Violet Booster Box", "Contains 36 Pokemon TCG booster packs")).pacotes == 36
    etb = classificar(produto("151 Elite Trainer Box"))
    assert (etb.tipo, etb.pacotes) == ("etb", None)
    assert classificar(produto("151 Booster Pack")).pacotes == 1
    assert classificar(produto("Booster Box Case")) is None and classificar(produto("Code Card - Booster Pack")) is None
    assert classificar(produto("Pikachu Booster Pack", dados=[{"name": "Number", "value": "1"}])) is None


def test_datas_do_historico_e_retencao():
    datas = datas_do_historico(date(2026, 12, 3))
    assert datas[0] == date(2026, 12, 2) and datas[-1] == date(2024, 2, 8) and len(set(datas)) == len(datas)
    barata = {"price_brl": 2, "release_date": date(2026, 1, 1), "rarity_rank": 60}
    hoje = date(2026, 12, 3)
    assert _interessa(barata, date(2026, 2, 1), hoje, 6) and not _interessa(barata, date(2026, 8, 1), hoje, 6)
    assert _interessa(barata | {"price_brl": 50}, date(2026, 8, 1), hoje, 6)
    assert horario_da_fonte(hoje) == datetime(2026, 12, 3, 20, 5, tzinfo=timezone.utc)


def test_yuyutei_le_recorte_real_e_liga_so_par_identico():
    anuncios = ler_anuncios((FIXTURES / "yuyutei/s12a.html").read_bytes())
    assert [(a.numero, a.preco, a.em_estoque) for a in anuncios] == [
        ("261/172", Decimal(24800), True), ("260/172", Decimal(9980), False), ("001/172", Decimal(50), True)]
    cartas = [{"variant_id": "a", "number": "261", "name": "ギラティナVSTAR"}, {"variant_id": "b", "number": "001", "name": "パラス"},
              {"variant_id": "c", "number": "261", "name": "ギラティナV"}]
    # A versão "(キラ)" tem outro acabamento e fica de fora.
    assert list(ligar(anuncios, cartas)) == ["a"]
    assert ligar(anuncios + anuncios, cartas) == {}
