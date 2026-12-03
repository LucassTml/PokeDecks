"""Conexão, registro de execuções e gravação de preços."""
from __future__ import annotations

import os
from contextlib import contextmanager
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from typing import Iterable, Iterator

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Json

from .modelos import LeituraPreco
from .rede import FonteBloqueada


def conectar() -> psycopg.Connection:
    endereco = os.getenv("DATABASE_URL")
    if not endereco:
        raise SystemExit("Defina DATABASE_URL (veja .env.example).")
    return psycopg.connect(endereco, row_factory=dict_row, autocommit=True)


@dataclass
class Execucao:
    contagens: dict = field(default_factory=dict)
    status: str = "ok"
    erro: str | None = None

    def somar(self, chave: str, valor: int = 1) -> None:
        self.contagens[chave] = self.contagens.get(chave, 0) + valor

    def parcial(self, erro: str) -> None:
        self.status, self.erro = "partial", erro


@contextmanager
def execucao(conexao, job: str) -> Iterator[Execucao]:
    """Registra início, fim, contagens e erro em job_runs, inclusive quando o job quebra."""
    conexao.execute("""update job_runs set status = 'failed', ended_at = now(), error = 'Interrompida: o processo foi encerrado.'
                       where job = %s and status = 'running' and started_at < now() - interval '1 day'""", (job,))
    numero = conexao.execute("insert into job_runs (job) values (%s) returning id", (job,)).fetchone()["id"]
    item = Execucao()
    try:
        yield item
    except FonteBloqueada as erro:
        item.status, item.erro = "blocked", str(erro)
        raise
    except BaseException as erro:
        item.status, item.erro = "failed", f"{type(erro).__name__}: {erro}"[:1000]
        raise
    finally:
        conexao.execute("update job_runs set ended_at = now(), status = %s, counts = %s, error = %s where id = %s",
                        (item.status, Json(item.contagens), item.erro, numero))


class RitmoBanco:
    """Guarda no banco a próxima consulta permitida e o robots.txt lido de cada fonte."""

    def __init__(self, conexao, fonte: str):
        self.conexao, self.fonte = conexao, fonte

    def ler(self) -> dict | None:
        return self.conexao.execute("select * from source_state where source = %s", (self.fonte,)).fetchone()

    def gravar(self, proxima, intervalo: float, robots: str | None) -> None:
        self.conexao.execute("""
            insert into source_state (source, next_at, interval_seconds, robots, robots_at)
            values (%(f)s, %(p)s, %(i)s, %(r)s, case when %(r)s::text is not null then now() end)
            on conflict (source) do update set next_at = excluded.next_at, interval_seconds = excluded.interval_seconds,
              robots = coalesce(excluded.robots, source_state.robots), robots_at = coalesce(excluded.robots_at, source_state.robots_at),
              updated_at = now()""", {"f": self.fonte, "p": proxima, "i": intervalo, "r": robots})


class Cambio:
    """PTAX válida na data pedida: a última igual ou anterior, nunca uma futura."""

    def __init__(self, conexao=None, taxas: Iterable[tuple] = ()):
        linhas = list(taxas)
        if conexao is not None:
            linhas = [(r["currency"], r["day"], r["rate"]) for r in
                      conexao.execute("select currency, day, rate from fx_rates").fetchall()]
        self.series: dict[str, list[tuple]] = {}
        for moeda, dia, valor in sorted(linhas):
            self.series.setdefault(moeda, []).append((dia, Decimal(str(valor))))

    def em(self, moeda: str, dia) -> tuple | None:
        if moeda == "BRL":
            return dia, Decimal(1)
        serie = self.series.get(moeda, [])
        inicio, fim = 0, len(serie)
        while inicio < fim:
            meio = (inicio + fim) // 2
            if serie[meio][0] <= dia:
                inicio = meio + 1
            else:
                fim = meio
        return serie[inicio - 1] if inicio else None


def reais(valor: Decimal | None, taxa: Decimal) -> Decimal | None:
    return None if valor is None else (valor * taxa).quantize(Decimal(".01"), ROUND_HALF_UP)


def linhas_de_preco(leituras: Iterable[LeituraPreco], cambio: Cambio) -> Iterator[tuple]:
    for item in leituras:
        taxa = cambio.em(item.moeda, item.quando.date())
        if item.principal is None or item.principal <= 0 or not taxa:
            continue
        yield (item.variante, item.fonte, item.condicao, item.tipo, item.origem, item.quando, item.moeda, item.minimo,
               item.medio, item.maximo, item.ofertas, item.vendedores, item.maior_vendedor,
               reais(item.principal, taxa[1]), reais(item.minimo, taxa[1]), reais(item.maximo, taxa[1]), taxa[1], taxa[0])


COLUNAS_PRECO = ("variant_id, source, condition, kind, origin, captured_at, currency, minimum, average, maximum, offers, "
                 "sellers, top_seller_share, brl, min_brl, max_brl, rate, rate_day")


def gravar_precos(conexao, leituras: Iterable[LeituraPreco], cambio: Cambio) -> int:
    """Insere em lote por uma tabela temporária; a mesma leitura reenviada é ignorada."""
    linhas = list(linhas_de_preco(leituras, cambio))
    if not linhas:
        return 0
    with conexao.transaction(), conexao.cursor() as cur:
        cur.execute("create temp table lote (like price_snapshots) on commit drop")
        with cur.copy(f"copy lote ({COLUNAS_PRECO}) from stdin") as copia:
            for linha in linhas:
                copia.write_row(linha)
        cur.execute(f"""insert into price_snapshots ({COLUNAS_PRECO})
                        select {COLUNAS_PRECO} from lote on conflict do nothing""")
        return cur.rowcount
