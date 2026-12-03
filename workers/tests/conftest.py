from datetime import datetime, timezone
from pathlib import Path

import httpx
import psycopg
import pytest
from psycopg.rows import dict_row

from workers.config import carregar_env
from workers.rede import Arquivo, Cliente

FIXTURES = Path(__file__).parent / "fixtures"
AGORA = datetime(2026, 12, 3, 18, tzinfo=timezone.utc)


@pytest.fixture
def cliente_falso(tmp_path):
    """Cliente sem rede: recebe uma função que responde a cada URL e um relógio parado."""
    def montar(fonte, responder):
        pedidos, pausas = [], []

        def tratar(pedido: httpx.Request) -> httpx.Response:
            pedidos.append(str(pedido.url))
            return responder(pedido)

        cliente = Cliente(fonte, arquivo=Arquivo(tmp_path), transporte=httpx.MockTransport(tratar), dormir=pausas.append,
                          relogio=lambda: 0.0)
        return cliente, pedidos, pausas
    return montar


@pytest.fixture
def banco():
    """Banco local real, dentro de uma transação desfeita no fim: nenhum dado de teste permanece."""
    import os
    carregar_env()
    endereco = os.getenv("DATABASE_URL")
    if not endereco:
        pytest.skip("DATABASE_URL não definida")
    try:
        conexao = psycopg.connect(endereco, row_factory=dict_row, connect_timeout=5)
    except psycopg.OperationalError:
        pytest.skip("Supabase local desligado")
    try:
        yield conexao
    finally:
        conexao.rollback()
        conexao.close()
