"""Coleta da Liga: rodízio agendado e fila sob demanda (clique na carta)."""
from __future__ import annotations

import hashlib
import time
from pathlib import Path
from urllib.parse import urlsplit

from psycopg.types.json import Json

from ..adapters.liga import BASE, Identidade, LayoutDesconhecido, Liga, PaginaLiga, corresponder, ler_pagina, url_segura
from ..banco import Cambio, Execucao, RitmoBanco, execucao, gravar_precos, reais
from ..config import carregar
from ..rede import Arquivo, Cliente, FonteBloqueada, FonteIndisponivel

CARTA = """
    select v.id as variant_id, v.finish, c.name, c.number, c.language, s.tcg_id as set_code, s.liga_code,
           m.status, m.url
    from card_variants v join cards c on c.id = v.card_id join sets s on s.id = c.set_id
    left join source_mappings m on m.variant_id = v.id and m.source = 'liga'
    where v.id = %s"""


def gravar_pagina(conexao, variante: str, pagina: PaginaLiga) -> dict:
    """Grava preços, histórico e vendas. O hash da venda impede contar a mesma venda duas vezes."""
    cambio = Cambio(conexao)
    novos = gravar_precos(conexao, pagina.leituras(variante), cambio)
    vendas, repetidas = [], {}
    for v in pagina.vendas:
        taxa = cambio.em(v.moeda, v.quando.date())
        if not taxa:
            continue
        base = v.id_externo or f"{v.quando.isoformat()}|{v.preco}|{v.quantidade}|{v.condicao}"
        # Vendas idênticas no mesmo dia são legítimas: a ordem dentro da página as diferencia.
        repetidas[base] = repetidas.get(base, 0) + 1
        chave = hashlib.sha256(f"liga|{variante}|{base}|{repetidas[base]}".encode()).hexdigest()[:40]
        vendas.append((chave, variante, "liga", v.quando, v.moeda, v.preco, reais(v.preco, taxa[1]), v.quantidade, v.condicao))
    with conexao.transaction(), conexao.cursor() as cur:
        cur.executemany("""insert into sales (id, variant_id, source, sold_at, currency, price, brl, quantity, condition)
                           values (%s, %s, %s, %s, %s, %s, %s, %s, %s) on conflict do nothing""", vendas)
    return {"precos": novos, "vendas": len(vendas)}


def processar(conexao, fonte: Liga, variante: str) -> tuple[str, dict]:
    """Mapeia (se preciso) e coleta uma variante. Devolve a situação e as contagens."""
    linha = conexao.execute(CARTA, (variante,)).fetchone()
    url = linha["url"]
    if linha["status"] not in ("approved", "automatic"):
        identidade = Identidade(linha["name"], linha["liga_code"] or linha["set_code"], linha["number"], linha["language"], linha["finish"])
        candidatos = fonte.buscar_candidatos(linha["name"])
        achado = corresponder(identidade, candidatos)
        url = achado.candidato.url if achado.candidato else url
        conexao.execute("""
            insert into source_mappings (variant_id, source, status, confidence, url, reason, candidates, checked_at)
            values (%s, 'liga', %s, %s, %s, %s, %s, now())
            on conflict (variant_id, source) do update set status = excluded.status, confidence = excluded.confidence,
              url = coalesce(excluded.url, source_mappings.url), reason = excluded.reason, candidates = excluded.candidates, checked_at = now()
            where source_mappings.status = 'pending'""",
            (variante, achado.status, achado.confianca, url, achado.motivo, Json([
                {"url": c.url, "nome": c.identidade.nome, "numero": c.identidade.numero, "colecao": c.identidade.colecao}
                for c in candidatos[:20] if url_segura(c.url)])))
        if achado.status == "pending":
            return "pending_match", {}
    try:
        pagina = fonte.buscar_pagina(url)
    except LayoutDesconhecido:
        conexao.execute("update source_mappings set checked_at = now() where variant_id = %s and source = 'liga'", (variante,))
        return "no_price", {}
    contagens = gravar_pagina(conexao, variante, pagina)
    conexao.execute("update source_mappings set checked_at = now() where variant_id = %s and source = 'liga'", (variante,))
    return "done", contagens


def abrir_fonte(conexao) -> Liga:
    return Liga(Cliente("liga", ritmo=RitmoBanco(conexao, "liga")))


def reservar_fila(conexao) -> bool:
    """Um único processo consulta a Liga por vez: o ritmo é global."""
    return conexao.execute("select pg_try_advisory_lock(hashtext('fila_liga')) as ok").fetchone()["ok"]


def liga(conexao, run: Execucao, *, prioritarias: bool = False, limite: int | None = None, minutos: float | None = None) -> None:
    """Rodízio: põe cartas na fila e, se nenhum worker dedicado estiver rodando, atende a fila por alguns minutos."""
    cfg = carregar("coleta")
    horas = cfg["rodizio"]["liga_prioritarias_horas" if prioritarias else "liga_horas"]
    recorte = [f"{idioma}:{codigo}" for idioma, codigos in cfg["recorte"].items() for codigo in codigos]
    conexao.execute("""insert into source_mappings (variant_id, source) select v.id, 'liga' from card_variants v
                       join cards c on c.id = v.card_id where c.set_id = any (%s) on conflict do nothing""", (recorte,))
    run.contagens["na_fila"] = conexao.execute("""
        insert into collection_requests (variant_id, requester, priority)
        select m.variant_id, 'rodizio', 1 from source_mappings m join card_variants v on v.id = m.variant_id
        where m.source = 'liga' and m.status <> 'rejected'
          and (m.checked_at is null or m.checked_at < now() - make_interval(hours => %(horas)s))
          and (not %(prio)s or exists (select 1 from holdings h where h.variant_id = v.id)
               or exists (select 1 from watchlist w where w.variant_id = v.id)
               or exists (select 1 from card_views x where x.card_id = v.card_id and x.day > current_date - 7 and x.views >= 5))
        order by m.checked_at nulls first, m.variant_id limit %(limite)s on conflict do nothing""",
        {"horas": horas, "prio": prioritarias, "limite": limite or cfg["rodizio"]["liga_por_execucao"]}).rowcount
    if not reservar_fila(conexao):
        run.contagens["worker_dedicado"] = 1
        return
    try:
        fim = time.monotonic() + 60 * (minutos if minutos is not None else cfg["rodizio"]["liga_minutos"])
        fonte = abrir_fonte(conexao)
        fonte.cliente.verificar_acesso(BASE)
        while time.monotonic() < fim:
            situacao = atender_pedido(conexao, fonte)
            if situacao is None:
                break
            run.somar(situacao)
            if situacao == "blocked":
                raise FonteBloqueada(fonte.cliente.bloqueio or "A Liga bloqueou a coleta.")
    finally:
        conexao.execute("select pg_advisory_unlock(hashtext('fila_liga'))")


def atender_pedido(conexao, fonte: Liga) -> str | None:
    """Pega um pedido da fila e o executa. Devolve a situação final, ou None se a fila está vazia."""
    pedido = conexao.execute("""
        update collection_requests set status = 'running', started_at = now() where id = (
          select id from collection_requests where status = 'queued' and source = 'liga'
          order by priority, id limit 1 for update skip locked)
        returning id, variant_id""").fetchone()
    if not pedido:
        return None
    situacao, erro = "failed", None
    try:
        with execucao(conexao, "liga_sob_demanda") as run:
            situacao, run.contagens = processar(conexao, fonte, pedido["variant_id"])
    except FonteBloqueada as falha:
        situacao, erro = "blocked", str(falha)
    except (FonteIndisponivel, ValueError) as falha:
        erro = str(falha)
    finally:
        conexao.execute("update collection_requests set status = %s, error = %s, finished_at = now() where id = %s",
                        (situacao, erro, pedido["id"]))
    if situacao == "blocked":
        # A fonte recusou: os demais pedidos abertos recebem a mesma resposta, sem novas tentativas.
        conexao.execute("""update collection_requests set status = 'blocked', error = %s, finished_at = now()
                           where status = 'queued' and source = 'liga'""", (erro,))
    return situacao


def fila(conexao, *, uma_vez: bool = False, pausa: float = 2.0) -> None:
    """Worker dedicado: um único processo atende a fila e mantém o ritmo global com a fonte."""
    if not reservar_fila(conexao):
        raise SystemExit("Já existe um processo atendendo a fila da Liga.")
    # Pedidos interrompidos por um worker que caiu voltam para a fila.
    conexao.execute("update collection_requests set status = 'queued' where status = 'running'")
    fonte = abrir_fonte(conexao)
    while True:
        situacao = atender_pedido(conexao, fonte)
        if situacao == "blocked":
            fonte = abrir_fonte(conexao)   # nova verificação só no próximo pedido, limitado pelo banco a 1 por hora
        if situacao == "done":
            metricas_da_variante(conexao)
        if situacao is None:
            if uma_vez:
                return
            time.sleep(pausa)


def metricas_da_variante(conexao) -> None:
    """Recalcula selo e preço justo da carta recém-coletada, para a página já mostrar o novo valor."""
    from .metricas import metricas
    ultimo = conexao.execute("""select variant_id from collection_requests where status = 'done' and source = 'liga'
                                order by finished_at desc limit 1""").fetchone()
    if ultimo:
        with execucao(conexao, "metricas_carta") as run:
            metricas(conexao, run, variantes=[ultimo["variant_id"]])


def liga_importar(conexao, run: Execucao, *, variante: str, arquivo: Path) -> None:
    """Processa uma página salva por você no navegador (Ctrl+S) com o mesmo parser do coletor."""
    from datetime import datetime, timezone
    quando = datetime.fromtimestamp(arquivo.stat().st_mtime, timezone.utc)
    run.contagens = gravar_pagina(conexao, variante, ler_pagina(arquivo.read_bytes(), quando))


def liga_reprocessar(conexao, run: Execucao, *, dia: str) -> None:
    """Reprocessa as respostas brutas de um dia, útil depois de ajustar config/liga.toml."""
    vinculos = {r["url"]: r["variant_id"] for r in conexao.execute(
        "select url, variant_id from source_mappings where source = 'liga' and status in ('approved', 'automatic') and url is not null")}
    for url, resposta in Arquivo().ler("liga", dia):
        if resposta.status != 200 or url not in vinculos or not urlsplit(url).query:
            continue
        try:
            for chave, valor in gravar_pagina(conexao, vinculos[url], ler_pagina(resposta.corpo, resposta.quando)).items():
                run.somar(chave, valor)
        except LayoutDesconhecido:
            run.somar("sem_preco")


def liga_links(conexao, run: Execucao, *, colecao: str) -> None:
    """Gera links sugeridos da coleção a partir de sets.liga_code. Ficam pendentes até a revisão no admin."""
    from ..adapters.liga import url_carta
    dados = conexao.execute("""select v.id, c.name, c.number, s.official, s.liga_code from card_variants v join cards c on c.id = v.card_id
                               join sets s on s.id = c.set_id where s.id = %s and s.liga_code is not null""", (colecao,)).fetchall()
    if not dados:
        raise ValueError("Informe antes o código da coleção na Liga (sets.liga_code) pelo admin.")
    for d in dados:
        conexao.execute("""
            insert into source_mappings (variant_id, source, url, confidence, reason, candidates) values (%s, 'liga', %s, 0.5, %s, %s)
            on conflict (variant_id, source) do update set url = excluded.url, confidence = 0.5, reason = excluded.reason
            where source_mappings.status = 'pending'""",
            (d["id"], url_carta(d["name"], d["number"], d["official"], d["liga_code"]),
             "Link montado pelo código da coleção. Abra uma amostra antes de aprovar.", Json([])))
    run.contagens["sugeridos"] = len(dados)
