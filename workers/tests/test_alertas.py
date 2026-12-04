import pytest

from workers.jobs.alertas import CanalDesligado, condicao, enviar_email, enviar_telegram, mensagem, moeda
from workers.jobs.vinculos import sugerir
from workers.llm import LLMIndisponivel, provedor


def test_condicoes():
    assert condicao("below", 50, 50, None, None) is True and condicao("below", 50, 51, None, None) is False
    assert condicao("seal_green", None, 1, "Confiável", None) is True and condicao("seal_green", None, 1, "Atenção", None) is False
    assert condicao("drop_pct", 10, 1, None, -.12) is True and condicao("drop_pct", 10, 1, None, -.05) is False
    # Sem o dado, o alerta não dispara nem rearma.
    assert condicao("below", 50, None, None, None) is None and condicao("drop_pct", 10, 1, None, None) is None


def test_mensagens_em_portugues():
    base = dict(name="Pikachu", number="025", official=165, set_name="151", finish="holo", price_brl=1234.5, threshold=1300, score=80,
                level="Atenção", change_7=-.123)
    assert moeda(1234.5) == "R$ 1.234,50"
    abaixo = mensagem(base | {"kind": "below"})[1]
    assert abaixo.startswith("Pikachu 025/165 · 151 · Holo\n") and "R$ 1.234,50" in abaixo and "Selo da carta: Atenção." in abaixo
    assert "caiu 12,3% em 7 dias" in mensagem(base | {"kind": "drop_pct"})[1]
    verde = mensagem(base | {"kind": "seal_green", "level": "Confiável"})[1]
    assert "Confiável (80/100)" in verde and "Selo da carta" not in verde


def test_canais_sem_credencial_ficam_desligados(monkeypatch):
    for nome in ("SMTP_HOST", "TELEGRAM_BOT_TOKEN", "LLM_PROVIDER", "ANTHROPIC_API_KEY"):
        monkeypatch.delenv(nome, raising=False)
    with pytest.raises(CanalDesligado):
        enviar_email("a@b.c", "x", "y")
    with pytest.raises(CanalDesligado):
        enviar_telegram("1", "y")
    with pytest.raises(LLMIndisponivel):
        provedor()
    monkeypatch.setenv("LLM_PROVIDER", "anthropic")
    with pytest.raises(LLMIndisponivel, match="ANTHROPIC_API_KEY"):
        provedor()


def test_variavel_vazia_vale_o_padrao(monkeypatch):
    from workers.rede import Cliente
    monkeypatch.setenv("TCGDEX_INTERVALO", "")
    assert Cliente("tcgdex", arquivar=False).intervalo == 0.12


class FalsoLLM:
    def __init__(self, resposta):
        self.resposta = resposta

    def responder(self, instrucoes, dados, esquema):
        assert "Nunca estime preço" in instrucoes and dados["candidatos"]
        return self.resposta


@pytest.mark.parametrize(("indice", "esperado"), [(1, "b"), (-1, None), (9, None), ("1", None)])
def test_llm_so_escolhe_entre_os_candidatos(indice, esperado):
    escolhido, motivo = sugerir(FalsoLLM({"indice": indice, "justificativa": "Mesmo número."}), {"name": "x"}, [{"url": "a"}, {"url": "b"}])
    assert (escolhido and escolhido["url"]) == esperado and motivo == "Mesmo número."
