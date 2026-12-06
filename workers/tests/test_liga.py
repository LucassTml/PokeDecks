"""`reais/` traz recortes de páginas reais; o resto é fixture sintética dos formatos de reserva."""
from datetime import date
from decimal import Decimal

import httpx
import pytest

from workers.adapters.liga import (BASE, Candidato, Identidade, LayoutDesconhecido, Liga, corresponder, confere, ler_candidatos, ler_colecao, ler_edicoes,
                                   ler_pagina, ligar_colecao, ligar_edicoes, url_busca, url_carta, url_item,
                                   variavel_js)

from .conftest import AGORA, FIXTURES

PASTA = FIXTURES / "liga"
CARTA = Identidade("Pikachu ex", "sv01", "25", "pt", "holo")
URL = BASE + "?view=cards/card&card=Pikachu+ex&ed=sv01"


def test_busca_e_resultados():
    assert "card=Mr.+Mime+%26+Cia" in url_busca("Mr. Mime & Cia")
    assert url_carta("Pikachu ex", "238", 191, "SSP").endswith("card=Pikachu+ex+%28238%2F191%29&ed=SSP&num=238")
    candidatos = ler_candidatos((PASTA / "search.html").read_bytes())
    assert [c.identidade for c in candidatos] == [Identidade("Pikachu", numero="025/190")]
    parcial = corresponder(Identidade("Pikachu", "S12a", "25", "ja", "holo"), candidatos)
    assert parcial.status == "pending" and parcial.candidato is candidatos[0]


def test_so_aprova_sozinho_o_par_identico_e_unico():
    exato = Candidato(Identidade("Pikachu-EX", "SV01", "025/198", "pt", "holo"), URL)
    outro = Candidato(Identidade("Pikachu", "sv01", "25", "pt", "holo"), URL + "&id=2")
    errado = Candidato(Identidade("Pikachu ex", "sv01", "25", "ja", "holo"), URL + "&id=3")
    assert corresponder(CARTA, [outro, exato, errado]).status == "automatic"
    assert corresponder(CARTA, [exato, Candidato(exato.identidade, URL + "&id=4")]).candidato is None
    assert corresponder(CARTA, [outro]).status == "pending"
    assert corresponder(CARTA, [errado]).candidato is None
    assert corresponder(CARTA, [Candidato(CARTA, "https://example.com")]).candidato is None


def test_precos_rotulados_e_agregados_sem_inventar_campos():
    rotulos = ler_pagina((PASTA / "labels.html").read_bytes(), AGORA).geral
    assert (rotulos.minimo, rotulos.medio, rotulos.maximo) == (Decimal("950.00"), Decimal("1100.30"), Decimal("1300.90"))
    assert rotulos.ofertas is None and rotulos.vendedores is None and rotulos.condicao == "unspecified"
    corpo = (PASTA / "aggregate.html").read_bytes()
    agregado = ler_pagina(corpo, AGORA).geral
    assert (agregado.minimo, agregado.maximo, agregado.ofertas, agregado.medio) == (Decimal("19.99"), Decimal("31.50"), 3, None)
    for invalido in (corpo.replace(b"BRL", b"USD"), corpo.replace(b"19.99", b"299.00"), b"<h1>Ops</h1>"):
        with pytest.raises(LayoutDesconhecido):
            ler_pagina(invalido, AGORA)


def test_pagina_real_separa_estado_e_idioma():
    corpo = (PASTA / "reais" / "charizard-ex-199.html").read_bytes()
    pagina = ler_pagina(corpo, AGORA)
    assert (pagina.nome, pagina.codigo, pagina.numero) == ("Charizard ex", "MEW", "199")
    ofertas = {o.condicao: o for o in pagina.ofertas}
    nm = ofertas["NM"]
    assert (nm.minimo, nm.medio, nm.maximo, nm.ofertas, nm.vendedores) == (Decimal("2649.00"), Decimal("3256.43"), Decimal("5000.00"), 13, 11)
    assert ofertas["NM·EN"].ofertas == 7 and ofertas["D"].minimo == Decimal("1350.00")
    # O valor geral é o publicado pela Liga, o mesmo da página da coleção.
    assert (pagina.geral.minimo, pagina.geral.medio, pagina.geral.maximo) == (Decimal("1350.00"), Decimal("2213.19"), Decimal("5000.00"))
    assert {l.condicao for l in pagina.leituras("pt:x|holo")} == set(ofertas) | {"unspecified"}
    assert {l.condicao for l in pagina.leituras("pt:x|reverse", principal=False)} == set(ofertas)
    # O resumo de vendas de 3 meses vira preço vendido, separado do preço pedido.
    vendido = [l for l in pagina.leituras("x") if l.tipo == "vendido"]
    assert [(l.minimo, l.medio, l.maximo, l.ofertas) for l in vendido] == [(Decimal("1399.9"), Decimal("2548.86"), Decimal("8999.9"), 10)]
    assert not [l for l in pagina.leituras("x", principal=False) if l.tipo == "vendido"]
    # A mesma página não tem anúncio japonês nem de acabamento reverso: lista vazia, sem erro e sem preço inventado.
    assert ler_pagina(corpo, AGORA, idioma="ja").ofertas == []
    assert ler_pagina(corpo, AGORA, acabamento="reverse", unica=False).ofertas == []


def test_edicoes_dao_o_codigo_das_colecoes():
    edicoes = ler_edicoes((PASTA / "edicoes.html").read_bytes())
    def colecao(chave, codigo, nome, ingles, dia):
        return {"id": chave, "language": chave[:2], "tcg_id": codigo, "name": nome, "name_en": ingles, "release_date": dia}
    casos = [colecao("pt:sv03.5", "sv03.5", "151", "151", date(2023, 9, 22)), colecao("ja:SV3a", "SV3a", "レイジングサーフ", None, date(2023, 9, 22)),
             colecao("pt:falsa", "x", "Outra coleção", None, None), colecao("pt:velha", "y", "151", "151", date(1999, 1, 1))]
    assert ligar_edicoes(edicoes, casos, 150) == {"pt:sv03.5": "MEW", "ja:SV3a": "sv3a"}
    # Duas coleções disputando o mesmo código: nenhuma é ligada sozinha.
    assert ligar_edicoes(edicoes, [casos[0], {**casos[0], "id": "pt:copia"}], 150) == {}
    with pytest.raises(LayoutDesconhecido):
        ler_edicoes(b"<html></html>")


LIMITES = {"minimo_comparadas": 2, "numeracao_alinhada": 0.95}


def carta(chave, numero, nome, ingles=None):
    return {"id": chave, "language": chave[:2], "number": numero, "name": nome, "name_en": ingles}


def test_pagina_da_colecao_confirma_vinculos_e_precos():
    itens = ler_colecao((PASTA / "colecao-mew.html").read_bytes())
    charizard = next(i for i in itens if i.numero == "199")
    assert (charizard.nome, charizard.nome_pt, charizard.impresso, charizard.codigo) == ("Charizard ex", "Charizard ex", "199/165", "MEW")
    assert (charizard.geral.minimo, charizard.geral.medio, charizard.geral.maximo) == (Decimal("1350.00"), Decimal("2213.19"), Decimal("5000.00"))
    assert url_item(charizard) == url_carta("Charizard ex", "199", 165, "MEW")
    ligadas = ligar_colecao(itens, [carta("pt:a", "199", "Charizard ex"), carta("pt:b", "001", "Bulbasaur"), carta("pt:c", "6", "Blastoise ex"),
                                    carta("pt:d", "999", "Nada")], LIMITES)
    assert ligadas["pt:a"][1] == ligadas["pt:b"][1] == 1 and ligadas["pt:c"][1] == 0.6 and "pt:d" not in ligadas


def test_carta_japonesa_sem_nome_depende_da_numeracao_da_colecao():
    itens = ler_colecao((PASTA / "colecao-mew.html").read_bytes())
    base = [carta("ja:a", "199", "リザードンex", "Charizard"), carta("ja:b", "001", "フシギダネ", "Bulbasaur")]
    treinador = carta("ja:t", "6", "トレーナー")
    assert ligar_colecao(itens, [*base, treinador], LIMITES)["ja:t"][1] == 1
    assert ligar_colecao(itens, [base[0], treinador], LIMITES)["ja:t"][1] == 0.8
    with pytest.raises(LayoutDesconhecido):
        ler_colecao(b"<html></html>")


def test_so_confere_a_pagina_da_mesma_carta():
    pagina = ler_pagina((PASTA / "reais" / "charizard-ex-199.html").read_bytes(), AGORA)
    assert confere(pagina, ["Charizard ex", None], "MEW", "199")
    assert not confere(pagina, ["Charizard ex"], "OBF", "199")
    assert not confere(pagina, ["Charizard ex"], "MEW", "183")
    assert not confere(pagina, ["Blastoise ex"], "MEW", "199")
    assert not confere(pagina, ["Charizard ex"], None, "199")


def test_variavel_js_le_json_sem_executar_codigo():
    assert variavel_js("var a = [1, 2];", "a") == [1, 2]
    assert variavel_js("""x = '{"k": "d\\'agua"}';""", "x") == {"k": "d'agua"}
    assert variavel_js("obj.a = 1", "a") is None
    assert variavel_js("a = funcao()", "a") is None


def test_adapter_recusa_endereco_de_outro_dominio(cliente_falso):
    cliente, pedidos, _ = cliente_falso("liga", lambda r: httpx.Response(200))
    for url in ("https://example.org/?view=cards/card", BASE + "?view=cards/search"):
        with pytest.raises(ValueError):
            Liga(cliente).buscar_pagina(url)
    assert pedidos == []


@pytest.mark.parametrize("arquivo", sorted((PASTA / "reais").glob("*.html")) if (PASTA / "reais").exists() else [])
def test_paginas_reais_salvas_pelo_usuario(arquivo):
    assert ler_pagina(arquivo.read_bytes(), AGORA).leituras("teste")


def test_busca_na_colecao_escolhe_a_impressao_de_mesmo_numero():
    from workers.jobs.liga import buscar_na_colecao

    class Fonte:
        def buscar_candidatos(self, termo):
            assert termo == "Master Ball ed=PLB"
            return [Candidato(Identidade("Master Ball", numero="94/101"), f"{BASE}?view=cards/card&card=Master+Ball+(94/101)&ed=PLB&num=94"),
                    Candidato(Identidade("Master Ball", numero="143/165"), f"{BASE}?view=cards/card&card=Master+Ball+(143/165)&ed=EX&num=143")]

    # A Liga numera 94/101 nas coleções antigas; o catálogo pode trazer 094.
    assert buscar_na_colecao(Fonte(), "Master Ball", "094", "PLB").endswith("ed=PLB&num=94")
    assert buscar_na_colecao(Fonte(), "Master Ball", "95", "PLB") is None


def test_produtos_da_busca_com_regiao_tipo_e_precos():
    from workers.adapters.liga import ler_produtos
    produtos = {p.codigo: p for p in ler_produtos((PASTA / "produtos.html").read_bytes())}
    assert len(produtos) == 5                       # a carta da mesma grade fica de fora
    lata = produtos["135153"]
    assert (lata.regiao, lata.tipo, lata.nome) == ("en", "lata", "Lata Mega Charizard X ex")
    assert (lata.menor, lata.medio, lata.maior) == (Decimal("319.90"), Decimal("383.80"), Decimal("980.00"))
    assert lata.url.startswith(BASE) and "pcode=135153" in lata.url
    assert lata.imagem.startswith("https://repositorio.sbrauble.com/")
    assert (produtos["135488"].regiao, produtos["135488"].tipo) == ("br", "box")      # sem prefixo: produto nacional
    assert produtos["137758"].regiao == "zh"


@pytest.mark.parametrize("nome, tipo", [
    ("Booster Box - Megaevolução 2 - Fogo Fantasmagórico", "caixa"),
    ("Box Treinador Avançado - Escarlate e Violeta 10.5 - Raio Preto", "etb"),
    ("Blister Quádruplo - Reinado Delta", "blister"),
    ("Booster - Reinado Delta", "booster"),
    ("Lata Mega Charizard X ex", "lata"),
    ("Box Coleção - Mega Charizard X", "box"),
    ("Baralho Inicial Sol e Lua 9", "outro"),
    ("Broche de Colecionador - Charizard", None),
    ("Caixa Vazia - Caixa Ultra Premium", None),
    ("Conjunto com sete dados Marcadores D6 - Reinado Delta - Amarelo e Verde", None),
    ("Combo de Pacotes - Megaevolução 6 - Reinado Delta", "booster"),
    ("Caixa de Booster - Megaevolução 6 - Reinado Delta", "caixa"),
    ("Coleção Treinador Avançado - Megaevolução 6 - Reinado Delta", "etb"),
])
def test_tipo_do_produto(nome, tipo):
    from workers.adapters.liga import tipo_do_produto
    assert tipo_do_produto(nome) == tipo


def test_produtos_no_layout_novo_com_categoria_e_total():
    from workers.adapters.liga import ler_produtos, total_da_busca
    html = (PASTA / "produtos-novo.html").read_bytes()
    assert total_da_busca(html) == 41
    produtos = {p.codigo: p for p in ler_produtos(html)}
    assert set(produtos) == {"138424", "136984", "136932"}
    torneio = produtos["138424"]
    assert (torneio.regiao, torneio.tipo, torneio.menor, torneio.medio) == ("br", "box", Decimal("144.40"), None)
    assert torneio.nome == "Box Coleção de Torneios - Mega Rayquaza ex" and "pcode=138424" in torneio.url
    assert produtos["136984"].regiao == "en"


def test_pokemontcg_coleção_por_nome_e_numero():
    from datetime import date as dia
    from workers.adapters.pokemontcg import corresponder, numero
    colecoes = [{"id": "me1", "name": "Mega Evolution", "releaseDate": "2025/09/26"}, {"id": "sv10", "name": "Destined Rivals", "releaseDate": "2025/05/30"}]
    assert corresponder(colecoes, "Mega Evolution", None)["id"] == "me1"
    assert corresponder(colecoes, "MEP Black Star Promos", dia(2025, 9, 26)) is None     # mesmo dia, outro nome: não é
    assert corresponder(colecoes, None, dia(2025, 5, 30))["id"] == "sv10"
    assert (numero("065"), numero("B"), numero("TG05"), numero("199/165")) == ("65", "B", "TG5", "199")


def test_anuncios_um_a_um_com_loja_e_preco_escondido_so_contado():
    from workers.adapters.liga import ler_pagina
    pagina = ler_pagina((PASTA / "carta-anuncios.html").read_bytes(), AGORA, idioma="pt", acabamento="holo")
    assert len(pagina.anuncios) == 4 and pagina.ocultos == 1
    primeiro = pagina.anuncios[0]
    assert (primeiro.preco, primeiro.condicao, primeiro.idioma, primeiro.acabamento) == (Decimal("810.00"), "NM", "PT", "Foil")
    assert (primeiro.loja, primeiro.uf) == ("Boss TCG", "RJ")
    assert [a.preco for a in pagina.anuncios] == sorted(a.preco for a in pagina.anuncios)
