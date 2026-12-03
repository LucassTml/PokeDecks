"""Casos sintéticos de transformação; as fixtures nunca alimentam o site."""
from workers.catalogo import FxHistory, build_card, money, quotes, rank


def fx():
    return FxHistory([{"date": "2026-11-27", "currency": "EUR", "rate": 6.1},
                      {"date": "2026-11-30", "currency": "EUR", "rate": 6.3}])


def test_conversao_por_data_preserva_data_do_fechamento():
    assert fx().on("EUR", "2026-11-29T12:00:00Z")["date"] == "2026-11-27"
    assert fx().on("EUR", "2026-11-26") is None
    assert fx().on("USD", "2026-11-29") is None
    assert money("2.15", fx().on("EUR", "2026-11-29")) == 13.12
    assert money(9, None) is None


def test_cardmarket_separa_reverse_holo_e_normal():
    cm = {"unit": "EUR", "updated": "2026-11-28T12:00:00Z", "avg": 1, "avg-holo": 2,
          "low": .5, "low-holo": .9, "avg7": .7, "avg7-holo": 1.6}
    data = {"variants_detailed": [{"type": finish, "pricing": {"cardmarket": cm}}
                                  for finish in ["Normal", "Reverse"]]}
    variants, prices = quotes(data, fx())
    assert variants == ["normal", "reverse"]
    assert [(p["brl"], p["minBrl"], p["avg7Brl"]) for p in prices] == [(6.1, 3.05, 4.27), (12.2, 5.49, 9.76)]
    assert all(p["updatedAt"] == cm["updated"] and p["maxBrl"] is None for p in prices)


def test_variante_com_carimbo_tem_identidade_propria():
    tc = {"unit": "USD", "updated": "2026-11-29T10:00:00Z", "holofoil": {"marketPrice": 2}}
    variants, prices = quotes({"variants_detailed": [{"type": "Holo", "pricing": {"tcgplayer": tc}},
                                                      {"type": "Holo", "stamp": ["30th-anniversary"]}]}, fx())
    assert variants == ["holo", "holo · 30th-anniversary"]
    assert len(prices) == 1 and prices[0]["amount"] == 2 and prices[0]["brl"] is None


def test_falta_de_preco_ou_imagem_fica_explicita():
    result = build_card("ja", "S12a", {"id": "S12a-151", "localId": "151",
                                       "rarity": "None", "name": "Carta de teste"}, fx())
    assert result["id"] == "ja:S12a-151" and result["rarity"] is None
    assert result["prices"] == [] and result["variants"] == [] and result["image"] is None
    assert rank("Ilustração Rara Especial") > rank("Ilustração Rara") > rank("Comum")
