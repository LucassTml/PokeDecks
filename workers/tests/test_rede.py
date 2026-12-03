import gzip

import httpx
import pytest

from workers.rede import FonteBloqueada, FonteIndisponivel

from .conftest import FIXTURES

URL = "https://www.ligapokemon.com.br/?view=cards/card&card=Pikachu"


def test_desafio_interrompe_e_guarda_resposta_bruta(cliente_falso, tmp_path):
    corpo = (FIXTURES / "liga/block.html").read_bytes()
    cliente, pedidos, _ = cliente_falso("liga", lambda r: httpx.Response(403, content=corpo, headers={"Cf-Mitigated": "challenge"}))
    with pytest.raises(FonteBloqueada, match="403"):
        cliente.get(URL)
    with pytest.raises(FonteBloqueada):
        cliente.get(URL)
    assert pedidos == ["https://www.ligapokemon.com.br/robots.txt"]      # não insiste depois do bloqueio
    (bruto,) = tmp_path.rglob("*.jsonl.gz")
    assert b"robots.txt" in gzip.decompress(bruto.read_bytes())


def test_desafio_com_status_200_tambem_bloqueia(cliente_falso):
    respostas = iter([httpx.Response(200, text="User-agent: *\nAllow: /"),
                      httpx.Response(200, content=(FIXTURES / "liga/block.html").read_bytes())])
    cliente, _, _ = cliente_falso("liga", lambda r: next(respostas))
    with pytest.raises(FonteBloqueada):
        cliente.get(URL)


def test_robots_proibe_rota_com_coringa(cliente_falso):
    cliente, pedidos, _ = cliente_falso("liga", lambda r: httpx.Response(200, text="User-agent: *\nDisallow: /*view=cards/card*\n"))
    with pytest.raises(FonteBloqueada, match="proibida"):
        cliente.get(URL)
    assert len(pedidos) == 1


@pytest.mark.parametrize("resposta", [httpx.Response(200, text="<html>Login</html>"), httpx.Response(302, headers={"location": "/x"})])
def test_robots_inutilizavel_fecha_a_coleta(cliente_falso, resposta):
    cliente, _, _ = cliente_falso("liga", lambda r: resposta)
    with pytest.raises(FonteBloqueada, match="robots.txt"):
        cliente.get(URL)


def test_respeita_crawl_delay_e_retry_after(cliente_falso):
    respostas = iter([httpx.Response(200, text="User-agent: *\nAllow: /\nCrawl-delay: 8"),
                      httpx.Response(429, headers={"Retry-After": "12"}), httpx.Response(200, text="ok")])
    cliente, _, pausas = cliente_falso("liga", lambda r: next(respostas))
    assert cliente.get(URL).corpo == b"ok"
    assert pausas[0] >= 8 and max(pausas) >= 12


def test_espera_longa_demais_interrompe(cliente_falso):
    respostas = iter([httpx.Response(200, text=""), httpx.Response(429, headers={"Retry-After": "9000"})])
    cliente, _, _ = cliente_falso("liga", lambda r: next(respostas))
    with pytest.raises(FonteBloqueada, match="9000"):
        cliente.get(URL)


def test_erro_do_servidor_vira_indisponivel(cliente_falso):
    cliente, pedidos, _ = cliente_falso("tcgdex", lambda r: httpx.Response(503))
    with pytest.raises(FonteIndisponivel, match="503"):
        cliente.get("https://api.tcgdex.net/v2/pt/sets")
    assert len(pedidos) == 4


def test_intervalo_da_liga_nao_fica_abaixo_do_minimo(cliente_falso, monkeypatch):
    monkeypatch.setenv("LIGA_INTERVALO", "0")
    monkeypatch.setenv("LIGA_AUTH_HEADER", "X-Acesso")
    monkeypatch.setenv("LIGA_AUTH_VALUE", "teste")
    cliente, _, _ = cliente_falso("liga", lambda r: httpx.Response(200))
    assert cliente.intervalo == 2.0 and cliente.http.headers["x-acesso"] == "teste"
