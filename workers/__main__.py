"""python -m workers <job> [opções]: executa um coletor ou cálculo e registra em job_runs."""
from __future__ import annotations

import argparse
import sys

from .banco import conectar, execucao
from .config import carregar_env
from .jobs import catalogo
from .rede import FonteBloqueada


def main(argumentos: list[str] | None = None) -> int:
    carregar_env()
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="python -m workers", description=__doc__)
    sub = parser.add_subparsers(dest="job", required=True)
    sub.add_parser("cambio", help="PTAX do Banco Central")
    p = sub.add_parser("catalogo", help="Coleções e cartas do TCGdex")
    p.add_argument("--colecoes", nargs="*", help="Ex.: pt:me06 ja:S12a. Sem isso, importa tudo.")
    p = sub.add_parser("fichas", help="Fichas completas e preços TCGplayer/Cardmarket")
    p.add_argument("--limite", type=int)
    p.add_argument("--colecoes", nargs="*")
    p.add_argument("--horas", type=int)
    opcoes = vars(parser.parse_args(argumentos))
    nome = opcoes.pop("job")
    jobs = {"cambio": catalogo.cambio, "catalogo": catalogo.catalogo, "fichas": catalogo.fichas}
    with conectar() as conexao:
        try:
            with execucao(conexao, nome) as run:
                jobs[nome](conexao, run, **opcoes)
        except FonteBloqueada as erro:
            print(f"{nome}: bloqueado. {erro}")
            return 2
    print(f"{nome}: {run.status} {run.contagens}" + (f" ({run.erro})" if run.erro else ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
