from datetime import date, datetime, timezone
from decimal import Decimal

import httpx
import pytest

from workers.adapters.ptax import Ptax
from workers.adapters.tcgdex import TCGdex, montar_ficha, ordem_numero, peso_raridade, variantes_e_precos
from workers.banco import Cambio, linhas_de_preco, reais
from workers.jobs.catalogo import nome_da_especie
from workers.modelos import LeituraPreco


def cambio():
    return Cambio(taxas=[("EUR", date(2026, 11, 30), "6.3"), ("EUR", date(2026, 11, 27), "6.1")])


def test_cambio_usa_o_ultimo_fechamento_e_nunca_um_futuro():
    assert cambio().em("EUR", date(2026, 11, 29)) == (date(2026, 11, 27), Decimal("6.1"))
    assert cambio().em("EUR", date(2026, 11, 30))[1] == Decimal("6.3")
    assert cambio().em("EUR", date(2026, 11, 26)) is None and cambio().em("USD", date(2026, 11, 29)) is None
    assert cambio().em("BRL", date(2020, 1, 1))[1] == 1
    assert reais(Decimal("2.15"), Decimal("6.1")) == Decimal("13.12") and reais(None, Decimal(6)) is None


def test_leitura_sem_cambio_ou_sem_valor_nao_vira_preco():
    def leitura(**extra):
        base = {"fonte": "cardmarket", "variante": "x", "quando": datetime(2026, 11, 29, tzinfo=timezone.utc), "moeda": "EUR"}
        return LeituraPreco(**(base | extra))
    linhas = list(linhas_de_preco([leitura(medio="2"), leitura(medio="2", moeda="USD"), leitura(), leitura(minimo="1")], cambio()))
    assert [(linha[13], linha[17]) for linha in linhas] == [(Decimal("12.20"), date(2026, 11, 27)), (Decimal("6.10"), date(2026, 11, 27))]


def test_ptax_filtra_fechamento_e_divide_em_janelas(cliente_falso):
    corpo = {"value": [{"cotacaoVenda": 5.5, "dataHoraCotacao": "2026-12-01 13:09:00.1", "tipoBoletim": "Fechamento"},
                       {"cotacaoVenda": 5.4, "dataHoraCotacao": "2026-12-01 10:09:00.1", "tipoBoletim": "Abertura"}]}
    cliente, pedidos, _ = cliente_falso("ptax", lambda r: httpx.Response(200, json=corpo))
    taxas = Ptax(cliente).buscar_taxas(date(2026, 1, 1), date(2026, 7, 10))
    assert len(pedidos) == 6 and {t.moeda for t in taxas} == {"USD", "EUR", "JPY"} and all(t.valor == Decimal("5.5") for t in taxas)


def test_cardmarket_separa_reverse_holo_e_normal():
    cm = {"unit": "EUR", "updated": "2026-11-28T12:00:00Z", "avg": 1, "avg-holo": 2, "low": .5, "low-holo": .9}
    variantes, precos = variantes_e_precos({"variants_detailed": [{"type": t, "pricing": {"cardmarket": cm}} for t in ("Normal", "Reverse")]}, "pt:x")
    assert [v.acabamento for v in variantes] == ["normal", "reverse"]
    assert [(p.variante, p.medio, p.minimo, p.maximo) for p in precos] == [
        ("pt:x|normal", Decimal(1), Decimal("0.5"), None), ("pt:x|reverse", Decimal(2), Decimal("0.9"), None)]
    assert all(p.tipo == "referencia" for p in precos)


def test_variante_com_carimbo_tem_identidade_propria_e_maximo_do_tcgplayer_e_ignorado():
    tc = {"unit": "USD", "updated": "2026-11-29T10:00:00Z", "holofoil": {"marketPrice": 2, "highPrice": 10000, "productId": 9}}
    variantes, precos = variantes_e_precos({"variants_detailed": [{"type": "Holo", "pricing": {"tcgplayer": tc}},
                                                                   {"type": "Holo", "stamp": ["30th-anniversary"]}]}, "pt:x")
    assert [v.acabamento for v in variantes] == ["holo", "holo · 30th-anniversary"]
    assert len(precos) == 1 and precos[0].medio == 2 and precos[0].maximo is None and variantes[0].tcgplayer_id == 9


def test_falta_de_preco_ou_imagem_fica_explicita():
    ficha = montar_ficha("ja", {"id": "S12a-151", "localId": "151", "rarity": "None", "name": "Carta"})
    assert ficha.id == "ja:S12a-151" and ficha.raridade is None and ficha.imagem is None and ficha.precos == []


def test_ordem_das_raridades_e_dos_numeros():
    assert peso_raridade("Ilustração Rara Especial") > peso_raridade("Ilustração Rara") > peso_raridade("Rara") > peso_raridade("Comum") > 0
    assert peso_raridade(None) == 0
    assert ordem_numero("2") < ordem_numero("10") < ordem_numero("TG01")


@pytest.mark.parametrize(("nomes", "esperado"), [(["Pikachu ex", "Pikachu V", "Pikachu"], "Pikachu"), (["Calyrex V"], "Calyrex"),
                                                  (["Charizard-GX"], "Charizard")])
def test_nome_da_especie(nomes, esperado):
    assert nome_da_especie(nomes) == esperado


def test_colecao_do_pocket_e_ignorada(cliente_falso):
    corpo = {"id": "A1", "name": "x", "serie": {"id": "tcgp", "name": "Pocket"}, "cardCount": {"total": 1, "official": 1}}
    cliente, _, _ = cliente_falso("tcgdex", lambda r: httpx.Response(200, json=corpo))
    assert TCGdex(cliente).buscar_colecao("pt", "A1") is None
