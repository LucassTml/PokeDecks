"""Regras do banco testadas no Supabase local de verdade. Tudo roda numa transação desfeita no fim."""
import json
from uuid import uuid4

import psycopg
import pytest

from workers.banco import Execucao
from workers.jobs.alertas import alertas

def criar_usuario(conexao) -> str:
    numero = str(uuid4())
    conexao.execute("insert into auth.users (id, email, aud, role) values (%s, %s, 'authenticated', 'authenticated')",
                    (numero, f"teste-{numero[:8]}@exemplo.test"))
    return numero


class Como:
    """Executa o bloco com o papel e a identidade que a API do Supabase usaria."""

    def __init__(self, conexao, usuario: str | None):
        self.conexao, self.usuario = conexao, usuario

    def __enter__(self):
        papel = "authenticated" if self.usuario else "anon"
        claims = json.dumps({"sub": self.usuario, "role": papel} if self.usuario else {"role": papel})
        self.conexao.execute("select set_config('request.jwt.claims', %s, true)", (claims,))
        self.conexao.execute("select set_config('request.headers', %s, true)", (json.dumps({"x-forwarded-for": "203.0.113.9"}),))
        self.conexao.execute(f"set local role {papel}")
        return self.conexao

    def __exit__(self, *_):
        if self.conexao.info.transaction_status != psycopg.pq.TransactionStatus.INERROR:
            self.conexao.execute("reset role")
            self.conexao.execute("select set_config('request.jwt.claims', '', true)")


@pytest.fixture
def cena(banco):
    """Dois usuários e uma carta que só existem durante o teste."""
    banco.execute("insert into sets (id, tcg_id, language, name, origin) values ('pt:teste', 'teste', 'pt', 'Coleção de teste', 'manual')")
    banco.execute("""insert into cards (id, tcg_id, set_id, language, name, number, origin)
                     values ('pt:teste-1', 'teste-1', 'pt:teste', 'pt', 'Carta de teste', '1', 'manual')""")
    banco.execute("""insert into card_variants (id, card_id, finish, is_primary) values
                     ('pt:teste-1:normal', 'pt:teste-1', 'normal', true), ('pt:teste-1:holo', 'pt:teste-1', 'holo', false)""")
    return banco, criar_usuario(banco), criar_usuario(banco)


def lancar(conexao, *itens):
    base = {"variant_id": "pt:teste-1:normal", "quantity": 1, "unit_brl": 10, "condition": "NM"}
    lote = [{"id": str(uuid4()), **base, **i} for i in itens]
    return conexao.execute("select record_transactions(%s) as novos", (json.dumps(lote),)).fetchone()["novos"]


def falha(conexao, erro, sql, parametros=()):
    """O comando precisa ser recusado; o savepoint mantém a transação do teste utilizável."""
    with pytest.raises(erro):
        with conexao.transaction():
            conexao.execute(sql, parametros)


def test_um_usuario_nao_le_nem_altera_o_outro(cena):
    banco, ana, beto = cena
    with Como(banco, ana) as c:
        lancar(c, {"kind": "buy", "day": "2026-01-10"})
        c.execute("insert into watchlist (user_id, variant_id, target_brl) values (%s, 'pt:teste-1:normal', 5)", (ana,))
        c.execute("insert into alerts (user_id, variant_id, kind, threshold) values (%s, 'pt:teste-1:normal', 'below', 5)", (ana,))
        assert c.execute("select count(*) as n from transactions").fetchone()["n"] == 1
    with Como(banco, beto) as c:
        for tabela in ("transactions", "holdings", "watchlist", "alerts", "alert_events", "portfolio_value_daily", "notification_outbox"):
            assert c.execute(f"select count(*) as n from {tabela}").fetchone()["n"] == 0, tabela
        assert c.execute("select count(*) as n from profiles").fetchone()["n"] == 1
        assert c.execute("update watchlist set target_brl = 1").rowcount == 0
        assert c.execute("delete from alerts").rowcount == 0
        falha(c, psycopg.errors.InsufficientPrivilege,
              "insert into watchlist (user_id, variant_id) values (%s, 'pt:teste-1:holo')", (ana,))


def test_lancamento_so_pela_funcao_e_so_do_dono(cena):
    banco, ana, beto = cena
    with Como(banco, ana) as c:
        lancar(c, {"kind": "buy", "day": "2026-01-10"})
        numero = c.execute("select id from transactions").fetchone()["id"]
        falha(c, psycopg.errors.InsufficientPrivilege, "update transactions set unit_brl = 1")
        falha(c, psycopg.errors.InsufficientPrivilege, "delete from transactions")
    with Como(banco, beto) as c:
        falha(c, psycopg.errors.NoDataFound, "select delete_transaction(%s)", (numero,))
        falha(c, psycopg.errors.UniqueViolation, "select record_transactions(%s)", (json.dumps([
            {"id": str(numero), "variant_id": "pt:teste-1:normal", "kind": "buy", "quantity": 1, "unit_brl": 1, "day": "2026-01-01", "condition": "NM"}]),))


@pytest.mark.parametrize("tabela", ["transactions", "holdings", "profiles", "watchlist", "alerts", "notification_outbox", "job_runs", "admin_users",
                                    "collection_requests", "push_subscriptions", "collection_goals", "source_state", "card_views"])
def test_visitante_nao_le_dados_privados(cena, tabela):
    banco, _, _ = cena
    with Como(banco, None) as c:
        falha(c, psycopg.errors.InsufficientPrivilege, f"select * from {tabela} limit 1")


def test_visitante_le_o_catalogo_mas_nao_escreve(cena):
    banco, _, _ = cena
    with Como(banco, None) as c:
        assert c.execute("select name from cards where id = 'pt:teste-1'").fetchone()["name"] == "Carta de teste"
        falha(c, psycopg.errors.InsufficientPrivilege, "update cards set name = 'x'")
        falha(c, psycopg.errors.InsufficientPrivilege, "select record_transactions('[]')")
        falha(c, psycopg.errors.InsufficientPrivilege, "select conferir_saldo(gen_random_uuid())")


def test_vinculo_pendente_so_aparece_para_o_admin(cena):
    banco, ana, beto = cena
    banco.execute("""insert into source_mappings (variant_id, source, external_id, status) values
                     ('pt:teste-1:normal', 'liga', 'teste-a', 'pending'), ('pt:teste-1:holo', 'liga', 'teste-b', 'approved')""")
    banco.execute("insert into admin_users (user_id) values (%s)", (beto,))
    sql = "select variant_id from source_mappings where external_id like 'teste-%%' order by 1"
    with Como(banco, None) as c:
        assert [r["variant_id"] for r in c.execute(sql)] == ["pt:teste-1:holo"]
    with Como(banco, ana) as c:
        assert len(c.execute(sql).fetchall()) == 1
        assert c.execute("update source_mappings set status = 'approved' where external_id = 'teste-a'").rowcount == 0
        falha(c, psycopg.errors.InsufficientPrivilege, "insert into admin_users (user_id) values (%s)", (ana,))
    with Como(banco, beto) as c:
        assert len(c.execute(sql).fetchall()) == 2
        assert c.execute("update source_mappings set status = 'approved' where external_id = 'teste-a'").rowcount == 1


def test_venda_sem_saldo_e_recusada_mesmo_retroativa(cena):
    banco, ana, _ = cena
    with Como(banco, ana) as c:
        assert lancar(c, {"kind": "buy", "day": "2026-02-01", "quantity": 2}, {"kind": "sell", "day": "2026-03-01", "quantity": 1}) == 2
        for item in ({"kind": "sell", "day": "2026-03-02", "quantity": 2},           # vende mais do que tem
                     {"kind": "sell", "day": "2026-01-15", "quantity": 1},           # antes da compra
                     {"kind": "trade", "day": "2026-01-15", "quantity": 1},
                     {"kind": "sell", "day": "2026-03-02", "quantity": 1, "condition": "SP"},
                     {"kind": "buy", "day": "2999-01-01", "quantity": 1}):
            with pytest.raises(psycopg.errors.CheckViolation):
                with c.transaction():
                    lancar(c, item)
        compra = c.execute("select id from transactions where kind = 'buy'").fetchone()["id"]
        falha(c, psycopg.errors.CheckViolation, "select delete_transaction(%s)", (compra,))
        assert c.execute("select sum(quantity) as n from holdings").fetchone()["n"] == 1


def test_lote_invalido_nao_grava_nada_e_reenvio_nao_duplica(cena):
    banco, ana, _ = cena
    with Como(banco, ana) as c:
        with pytest.raises(psycopg.errors.CheckViolation):
            with c.transaction():
                lancar(c, {"kind": "buy", "day": "2026-02-01"}, {"kind": "sell", "day": "2026-02-02", "quantity": 5})
        assert c.execute("select count(*) as n from transactions").fetchone()["n"] == 0
        numero = str(uuid4())
        assert lancar(c, {"id": numero, "kind": "buy", "day": "2026-02-01"}) == 1
        assert lancar(c, {"id": numero, "kind": "buy", "day": "2026-02-01"}) == 0
        assert c.execute("select count(*) as n from transactions").fetchone()["n"] == 1


def test_posicao_soma_compras_e_desconta_saidas_por_condicao(cena):
    banco, ana, _ = cena
    with Como(banco, ana) as c:
        lancar(c, {"kind": "buy", "day": "2026-01-01", "quantity": 3}, {"kind": "sell", "day": "2026-01-03"}, {"kind": "trade", "day": "2026-01-04"},
               {"kind": "buy", "day": "2026-01-05", "condition": "SP"}, {"kind": "buy", "day": "2026-01-05", "grader": "PSA", "grade": "10"})
        posicoes = {(r["condition"], r["grader"]): r["quantity"] for r in c.execute("select * from holdings")}
    assert posicoes == {("NM", ""): 1, ("SP", ""): 1, ("NM", "PSA"): 1}


def test_perfil_publico_respeita_a_escolha_do_dono(cena):
    banco, ana, _ = cena
    ler = "select public_profile('perfil-de-teste') as p"
    with Como(banco, ana) as c:
        lancar(c, {"kind": "buy", "day": "2026-01-10", "unit_brl": 777, "notes": "segredo", "store": "Loja X"})
        c.execute("update profiles set slug = 'perfil-de-teste', display_name = 'Ana'")
    with Como(banco, None) as c:
        assert c.execute(ler).fetchone()["p"] is None
    with Como(banco, ana) as c:
        c.execute("update profiles set is_public = true")
    with Como(banco, None) as c:
        publico = c.execute(ler).fetchone()["p"]
    assert publico["cards"][0]["name"] == "Carta de teste" and publico["cards"][0]["value_brl"] is None
    assert not any(x in json.dumps(publico) for x in ("777", "segredo", "Loja X", "@", ana))


def test_fila_da_liga_nao_duplica_pedido_e_limita_visitante(cena):
    banco, _, _ = cena
    banco.execute("update collection_requests set finished_at = now() - interval '2 hours' where status = 'blocked'")
    banco.execute("update collection_requests set status = 'done', finished_at = now() where status = 'queued'")
    pedir = "select request_collection(%s) as r"
    with Como(banco, None) as c:
        primeiro = c.execute(pedir, ("pt:teste-1:normal",)).fetchone()["r"]
        segundo = c.execute(pedir, ("pt:teste-1:normal",)).fetchone()["r"]
        assert primeiro["status"] == segundo["status"] == "queued"
        falha(c, psycopg.errors.NoDataFound, pedir, ("nao-existe",))
    assert banco.execute("select count(*) as n from collection_requests where variant_id = 'pt:teste-1:normal'").fetchone()["n"] == 1
    banco.execute("""insert into collection_requests (variant_id, requester, status, finished_at)
                     select 'pt:teste-1:normal', md5('203.0.113.9'), 'done', now() from generate_series(1, 30)""")
    with Como(banco, None) as c:
        assert c.execute(pedir, ("pt:teste-1:holo",)).fetchone()["r"]["status"] == "limited"


def test_leitura_recente_dispensa_nova_coleta_e_bloqueio_vale_para_todas(cena):
    banco, _, _ = cena
    banco.execute("""insert into price_snapshots (variant_id, source, kind, origin, condition, currency, average, brl, rate, rate_day, captured_at)
                     values ('pt:teste-1:normal', 'liga', 'pedido', 'leitura', 'NM', 'BRL', 10, 10, 1, current_date, now())""")
    with Como(banco, None) as c:
        assert c.execute("select request_collection('pt:teste-1:normal') as r").fetchone()["r"]["status"] == "cached"
    banco.execute("""insert into collection_requests (variant_id, status, finished_at, error)
                     values ('pt:teste-1:normal', 'blocked', now(), 'recusado')""")
    with Como(banco, None) as c:
        assert c.execute("select request_collection('pt:teste-1:holo') as r").fetchone()["r"]["status"] == "blocked"


def test_alerta_dispara_uma_vez_e_rearma(cena):
    banco, ana, _ = cena
    banco.execute("update alerts set active = false")
    banco.execute("insert into variant_market (variant_id, source, kind, price_brl, level, score, captured_at) values ('pt:teste-1:normal', 'liga', 'pedido', 8, 'Atenção', 60, now())")
    banco.execute("insert into alerts (user_id, variant_id, kind, threshold) values (%s, 'pt:teste-1:normal', 'below', 10)", (ana,))
    eventos = lambda: banco.execute("select count(*) as n from alert_events where user_id = %s", (ana,)).fetchone()["n"]
    alertas(banco, Execucao())
    alertas(banco, Execucao())
    assert eventos() == 1
    texto = banco.execute("select body from notification_outbox where user_id = %s", (ana,)).fetchone()["body"]
    assert "R$ 8,00" in texto and "Atenção" in texto
    banco.execute("update variant_market set price_brl = 12 where variant_id = 'pt:teste-1:normal'")
    alertas(banco, Execucao())
    banco.execute("update variant_market set price_brl = 9 where variant_id = 'pt:teste-1:normal'")
    alertas(banco, Execucao())
    assert eventos() == 2


def test_conta_apagada_leva_os_dados_junto(cena):
    banco, ana, _ = cena
    with Como(banco, ana) as c:
        lancar(c, {"kind": "buy", "day": "2026-01-10"})
    banco.execute("delete from auth.users where id = %s", (ana,))
    assert banco.execute("select count(*) as n from transactions where user_id = %s", (ana,)).fetchone()["n"] == 0


def test_rodizio_da_liga_comeca_pelo_que_interessa(cena):
    """Carta na lista de desejos passa na frente de coleção nunca lida; visita passa na frente de leitura antiga."""
    from workers.jobs.liga import proxima_colecao
    banco, a, _ = cena
    banco.execute("update sets set liga_checked = now() where liga_code is not null")
    banco.execute("""insert into sets (id, tcg_id, language, name, origin, liga_code, liga_checked) values
                     ('pt:teste-nunca', 'teste-nunca', 'pt', 'Nunca lida', 'manual', 'TNL', null),
                     ('pt:teste-vista', 'teste-vista', 'pt', 'Vista', 'manual', 'TVI', now() - interval '3 days')""")
    banco.execute("""insert into cards (id, tcg_id, set_id, language, name, number, origin)
                     values ('pt:teste-vista-1', 'teste-vista-1', 'pt:teste-vista', 'pt', 'Carta vista', '1', 'manual')""")
    banco.execute("update sets set liga_code = 'TST', liga_checked = now() - interval '2 days' where id = 'pt:teste'")
    assert proxima_colecao(banco)["id"] == "pt:teste-nunca"
    banco.execute("insert into card_views (card_id, views) values ('pt:teste-vista-1', 3)")
    assert proxima_colecao(banco)["id"] == "pt:teste-vista"
    banco.execute("insert into watchlist (user_id, variant_id) values (%s, 'pt:teste-1:normal')", (a,))
    assert proxima_colecao(banco)["id"] == "pt:teste"


def test_diario_roda_so_o_que_venceu(banco, monkeypatch):
    import workers.__main__ as cli
    rodados = []
    monkeypatch.setattr(cli, "executar", lambda conexao, nome, opcoes: rodados.append((nome, opcoes)) or 0)
    monkeypatch.setattr(cli, "calculos", lambda conexao: rodados.append(("calculos", {})) or 0)
    monkeypatch.setattr(cli, "carregar", lambda nome: {"agenda": {"cambio": 20, "fichas": 20, "japao": 20, "calculos": 20, "historico": 20}})
    banco.execute("delete from job_runs where job in ('cambio', 'fichas', 'japao', 'indices', 'historico')")
    banco.execute("""insert into job_runs (job, status, started_at, ended_at) values
                     ('cambio', 'ok', now() - interval '1 hour', now() - interval '1 hour'),
                     ('indices', 'ok', now(), now()), ('historico', 'partial', now(), now()),
                     ('japao', 'failed', now(), now())""")
    assert cli.diario(banco) == 0
    # Fichas nunca rodou: lê tudo. Japão falhou da última vez, então venceu. Com eles, os cálculos rodam também.
    assert rodados == [("fichas", {"limite": 100_000}), ("japao", {}), ("calculos", {})]
