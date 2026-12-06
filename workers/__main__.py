"""python -m workers <job> [opções]: executa um coletor ou cálculo e registra em job_runs."""
from __future__ import annotations

import argparse
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from .banco import conectar, execucao
from .config import carregar, carregar_env
from .jobs import alertas, catalogo, liga, metricas, precos, vinculos
from .rede import FonteBloqueada, FonteIndisponivel

# nome: (função, ajuda, opções do argparse)
JOBS = {
    "cambio": (catalogo.cambio, "PTAX do Banco Central", {}),
    "catalogo": (catalogo.catalogo, "Coleções e cartas do TCGdex", {"--colecoes": {"nargs": "*"}}),
    "fichas": (catalogo.fichas, "Fichas completas e preços TCGplayer/Cardmarket",
               {"--limite": {"type": int}, "--colecoes": {"nargs": "*"}, "--horas": {"type": int}}),
    "especies": (catalogo.especies, "Nomes das espécies, a partir do catálogo", {}),
    "imagens": (catalogo.imagens, "Imagem de reserva para cartas sem foto no TCGdex", {}),
    "liga": (liga.liga, "Rodízio da Liga", {"--prioritarias": {"action": "store_true"}, "--limite": {"type": int}, "--minutos": {"type": float}}),
    "liga-prioritarias": (lambda conexao, run: liga.liga(conexao, run, prioritarias=True),
                          "Põe na fila da Liga as cartas em carteiras, desejos e mais vistas", {}),
    "liga-importar": (liga.liga_importar, "Lê uma página da Liga salva por você",
                      {"--variante": {"required": True}, "--arquivo": {"required": True, "type": Path}}),
    "liga-capturar": (liga.liga_capturar, "Grava uma página da Liga mandada pelo botão de captura do site",
                      {"--arquivo": {"required": True, "type": Path}, "--url": {"required": True}}),
    "liga-reprocessar": (liga.liga_reprocessar, "Reprocessa as respostas brutas de um dia", {"--dia": {"required": True}}),
    "liga-colecoes": (liga.liga_colecoes, "Códigos das coleções e lançamentos na Liga", {}),
    "liga-links": (liga.liga_links, "Sugere links pelo código da coleção", {"--colecao": {"required": True}}),
    "internacional": (precos.internacional, "Preços do TCGplayer via tcgcsv", {"--forcar": {"action": "store_true"}}),
    "historico": (precos.historico, "Arquivos diários do tcgcsv", {"--limite": {"type": int}}),
    "lacrados": (precos.lacrados, "Boosters, caixas e ETBs", {}),
    "japao": (precos.japao, "Preços do Yuyu-tei", {"--colecoes": {"nargs": "*"}, "--limite": {"type": int}}),
    "myp": (vinculos.myp, "IDs do MYP conferidos à mão", {}),
    "equivalentes": (vinculos.equivalentes, "Sugere cartas internacionais das japonesas", {}),
    "mapear-llm": (vinculos.mapear_llm, "Sugestões da IA para vínculos ambíguos", {"--limite": {"type": int, "default": 50}}),
    "metricas": (metricas.metricas, "Retrato, selo, preço justo e oportunidades", {"--variantes": {"nargs": "*"}}),
    "indices": (metricas.indices, "Índices de mercado", {}),
    "curva": (metricas.curva, "Curva depois do lançamento", {}),
    "carteiras": (metricas.carteiras, "Patrimônio diário das carteiras", {}),
    "alertas": (alertas.alertas, "Avalia os alertas", {}),
    "notificar": (alertas.notificar, "Envia as notificações", {}),
}


def executar(conexao, nome: str, opcoes: dict) -> int:
    try:
        with execucao(conexao, nome.replace("-", "_")) as run:
            JOBS[nome][0](conexao, run, **opcoes)
    except FonteBloqueada as erro:
        print(f"{nome}: bloqueado. {erro}")
        return 2
    except (FonteIndisponivel, ValueError) as erro:
        print(f"{nome}: falhou. {erro}")
        return 1
    print(f"{nome}: {run.status} {run.contagens}" + (f" ({run.erro})" if run.erro else ""))
    return 0


CALCULOS = ("metricas", "indices", "curva", "carteiras", "alertas", "notificar")


def calculos(conexao) -> int:
    return max(executar(conexao, n, {}) for n in CALCULOS)


def diario(conexao) -> int:
    """Para quem roda no próprio computador: executa, na ordem da agenda, o que está vencido."""
    resultado, rodou = 0, False
    for nome, horas in carregar("coleta")["agenda"].items():
        # "calculos" é um grupo; "indices" só roda nele, então marca a última vez.
        fim = conexao.execute("select max(ended_at) as fim from job_runs where job = %s and status in ('ok', 'partial')",
                              ("indices" if nome == "calculos" else nome.replace("-", "_"),)).fetchone()["fim"]
        vencido = not fim or fim < datetime.now(timezone.utc) - timedelta(hours=horas)
        if nome == "calculos" and (vencido or rodou):
            resultado = max(resultado, calculos(conexao))
        elif vencido:
            # Computador novo: as fichas saem todas de uma vez, não 1.500 por dia.
            opcoes = {"limite": 100_000} if nome == "fichas" and not fim else {}
            resultado, rodou = max(resultado, executar(conexao, nome, opcoes)), True
        else:
            print(f"{nome}: em dia, última vez em {fim.astimezone():%d/%m/%Y %H:%M}")
    return resultado


def manter_acordado() -> None:
    """Windows: pede que o computador não durma enquanto este processo roda. A tela ainda pode apagar."""
    if sys.platform == "win32":
        import ctypes
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001)   # ES_CONTINUOUS | ES_SYSTEM_REQUIRED


def main(argumentos: list[str] | None = None) -> int:
    carregar_env()
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="python -m workers", description=__doc__)
    sub = parser.add_subparsers(dest="job", required=True)
    for nome, (_, ajuda, opcoes) in JOBS.items():
        p = sub.add_parser(nome, help=ajuda)
        for opcao, detalhes in opcoes.items():
            p.add_argument(opcao, **detalhes)
    p = sub.add_parser("fila", help="Worker dedicado: atende os pedidos feitos ao abrir uma carta")
    p.add_argument("--uma-vez", action="store_true")
    p.add_argument("--acordado", action="store_true", help="No Windows, o computador não dorme enquanto a fila roda")
    sub.add_parser("calculos", help="Métricas, índices, curva, carteiras, alertas e notificações")
    sub.add_parser("diario", help="Roda o que está vencido na agenda de workers/config/coleta.toml")
    opcoes = vars(parser.parse_args(argumentos))
    nome = opcoes.pop("job")
    with conectar() as conexao:
        if nome == "fila":
            if opcoes["acordado"]:
                manter_acordado()
            liga.fila(conexao, uma_vez=opcoes["uma_vez"])
            return 0
        if nome == "calculos":
            return calculos(conexao)
        if nome == "diario":
            return diario(conexao)
        return executar(conexao, nome, opcoes)


if __name__ == "__main__":
    raise SystemExit(main())
