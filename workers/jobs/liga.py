"""Coleta da Liga: rodízio agendado e fila sob demanda (clique na carta)."""
from __future__ import annotations

import hashlib
import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit

from psycopg.types.json import Json

from ..adapters.liga import (BASE, URL_EDICOES, Candidato, Edicao, Identidade, LayoutDesconhecido, Liga, PaginaLiga, ProdutoLiga, _numero, confere,
                             corresponder, ler_produtos, normalizar,
                             ler_colecao, ler_pagina, ligar_colecao, ligar_edicoes, url_carta, url_colecao, url_item, url_segura)
from ..banco import Cambio, Execucao, RitmoBanco, execucao, gravar_precos, reais
from ..config import carregar
from ..modelos import Venda
from ..rede import Arquivo, Cliente, FonteBloqueada, FonteIndisponivel, NaoEncontrado

CARTA = """
    select v.id as variant_id, v.finish, c.id as card_id, c.name, c.name_en, c.number, c.language, s.tcg_id as set_code, s.official,
           s.liga_code, s.id as set_id, s.liga_checked, v.is_primary, m.status, m.url
    from card_variants alvo join card_variants v on v.card_id = alvo.card_id
    join cards c on c.id = v.card_id join sets s on s.id = c.set_id
    left join source_mappings m on m.variant_id = v.id and m.source = 'liga'
    where alvo.id = %s order by (v.id = alvo.id) desc, v.id"""


def gravar_vendas(conexao, variante: str, vendas: list[Venda]) -> int:
    """O hash da venda impede contar a mesma venda duas vezes."""
    cambio, linhas, repetidas = Cambio(conexao), [], {}
    for v in vendas:
        taxa = cambio.em(v.moeda, v.quando.date())
        if not taxa:
            continue
        base = v.id_externo or f"{v.quando.isoformat()}|{v.preco}|{v.quantidade}|{v.condicao}"
        # Vendas idênticas no mesmo dia são legítimas: a ordem dentro da página as diferencia.
        repetidas[base] = repetidas.get(base, 0) + 1
        chave = hashlib.sha256(f"liga|{variante}|{base}|{repetidas[base]}".encode()).hexdigest()[:40]
        linhas.append((chave, variante, "liga", v.quando, v.moeda, v.preco, reais(v.preco, taxa[1]), v.quantidade, v.condicao))
    with conexao.transaction(), conexao.cursor() as cur:
        cur.executemany("""insert into sales (id, variant_id, source, sold_at, currency, price, brl, quantity, condition)
                           values (%s, %s, %s, %s, %s, %s, %s, %s, %s) on conflict do nothing""", linhas)
    return len(linhas)


def ler_variantes(html: bytes, quando, linhas: list[dict]) -> dict[str, PaginaLiga]:
    """Uma página traz todos os acabamentos da carta: cada variante recebe só os anúncios dela."""
    return {r["variant_id"]: ler_pagina(html, quando, idioma=r["language"], acabamento=r["finish"], unica=len(linhas) == 1) for r in linhas}


def gravar_paginas(conexao, run: Execucao, paginas: dict[str, PaginaLiga], linhas: list[dict]) -> None:
    principais = {r["variant_id"] for r in linhas if r["is_primary"]}
    for v, pagina in paginas.items():
        run.somar("precos", gravar_precos(conexao, pagina.leituras(v, principal=v in principais), Cambio(conexao)))


def vincular(conexao, variante: str, status: str, confianca: float, url: str | None, motivo: str, candidatos: list[Candidato] = ()) -> None:
    conexao.execute("""
        insert into source_mappings (variant_id, source, status, confidence, url, reason, candidates, checked_at)
        values (%s, 'liga', %s, %s, %s, %s, %s, now())
        on conflict (variant_id, source) do update set status = excluded.status, confidence = excluded.confidence,
          url = coalesce(excluded.url, source_mappings.url), reason = excluded.reason, candidates = excluded.candidates, checked_at = now()
        where source_mappings.status = 'pending'""",
        (variante, status, confianca, url, motivo, Json([
            {"url": c.url, "nome": c.identidade.nome, "numero": c.identidade.numero, "colecao": c.identidade.colecao}
            for c in list(candidatos)[:20] if url_segura(c.url)])))


def buscar_na_colecao(fonte: Liga, nome: str, numero: str, codigo: str) -> str | None:
    """A busca "nome ed=CÓDIGO" da Liga traz só as impressões daquela coleção: vale a de mesmo número.
    Mais seguro que montar o link, porque a numeração da Liga varia (94/101 nas antigas, 094/101 nas novas)."""
    achados = {c.url for c in fonte.buscar_candidatos(f"{nome} ed={codigo}")
               if dict(parse_qsl(urlsplit(c.url).query)).get("ed", "").casefold() == codigo.casefold()
               and _numero(c.identidade.numero) == _numero(numero)}
    return achados.pop() if len(achados) == 1 else None


def processar(conexao, fonte: Liga, variante: str) -> tuple[str, dict]:
    """Mapeia (se preciso) e coleta a carta da variante. Devolve a situação e as contagens."""
    linhas = conexao.execute(CARTA, (variante,)).fetchall()
    carta = linhas[0]
    nomes = [carta["name_en"], carta["name"]]
    confirmado = next((r["url"] for r in linhas if r["status"] in ("approved", "automatic") and r["url"]), None)
    # Cada página da Liga custa 6 minutos de espera (robots.txt): quem abriu a carta espera por uma só sempre que der.
    # Sem vínculo, o link é montado pelo código da coleção e o número e conferido na leitura; a busca na coleção
    # (uma página a mais) só entra se o link montado não for desta carta.
    if confirmado:
        url = confirmado
        if not url_segura(url):
            raise ValueError("O link aprovado não é da Liga Pokémon.")
    elif carta["liga_code"]:
        url = url_carta(nomes[0] or nomes[1], carta["number"], carta["official"], carta["liga_code"])
        paginas = _ler_carta(fonte, url, linhas)
        if paginas and confere(paginas[carta["variant_id"]], nomes, carta["liga_code"], carta["number"]):
            return gravar_carta(conexao, linhas, url, paginas)
        url = buscar_na_colecao(fonte, nomes[0] or nomes[1], carta["number"], carta["liga_code"])
        if not url:
            for r in linhas:
                vincular(conexao, r["variant_id"], "pending", 0, None, "A busca da Liga na coleção não trouxe esta carta pelo número.")
            return "pending_match", {}
    else:
        candidatos = fonte.buscar_candidatos(nomes[0] or nomes[1])
        achado = corresponder(Identidade(nomes[0] or nomes[1], "", carta["number"]), candidatos)
        for r in linhas:
            vincular(conexao, r["variant_id"], "pending", achado.confianca, achado.candidato and achado.candidato.url, achado.motivo, candidatos)
        return "pending_match", {}
    resposta = fonte.cliente.get(url)
    try:
        paginas = ler_variantes(resposta.corpo, resposta.quando, linhas)
    except LayoutDesconhecido as erro:
        if not confirmado:
            vincular(conexao, variante, "pending", 0, url, f"A página não pôde ser lida: {erro}")
            return "pending_match", {}
        conexao.execute("update source_mappings set checked_at = now() where variant_id = %s and source = 'liga'", (variante,))
        return "no_price", {}
    aprovado_no_admin = any(r["status"] == "approved" for r in linhas)
    if not aprovado_no_admin and not confere(paginas[carta["variant_id"]], nomes, carta["liga_code"], carta["number"]):
        for r in linhas:
            conexao.execute("update source_mappings set status = 'pending' where variant_id = %s and source = 'liga' and status = 'automatic'",
                            (r["variant_id"],))
            vincular(conexao, r["variant_id"], "pending", 0.3, url, "A página aberta não tem o mesmo nome, coleção e número.")
        return "pending_match", {}
    return gravar_carta(conexao, linhas, url, paginas)


def _ler_carta(fonte: Liga, url: str, linhas: list[dict]) -> dict[str, PaginaLiga] | None:
    """Página montada pelo código e número: se não existir ou não for uma página de carta, devolve None."""
    try:
        resposta = fonte.cliente.get(url)
        return ler_variantes(resposta.corpo, resposta.quando, linhas)
    except (NaoEncontrado, LayoutDesconhecido):
        return None


def gravar_carta(conexao, linhas: list[dict], url: str, paginas: dict[str, PaginaLiga], origem: str = "fila") -> tuple[str, dict]:
    precos = []
    principal = next((r["variant_id"] for r in linhas if r["is_primary"]), linhas[0]["variant_id"])
    anuncios = gravar_anuncios(conexao, principal, paginas[principal], origem)
    for r in linhas:
        vincular(conexao, r["variant_id"], "automatic", 1, url, "Página conferida: nome, coleção e número iguais.")
        conexao.execute("update source_mappings set checked_at = now(), url = coalesce(url, %s) where variant_id = %s and source = 'liga'",
                        (url, r["variant_id"]))
        precos += paginas[r["variant_id"]].leituras(r["variant_id"], principal=r["is_primary"])
    gravados = gravar_precos(conexao, precos, Cambio(conexao))
    return ("done" if precos else "no_price"), {"precos": gravados, "anuncios": anuncios, "ocultos": paginas[principal].ocultos}


def gravar_anuncios(conexao, variante: str, pagina: PaginaLiga, origem: str) -> int:
    """Troca os anúncios guardados da carta pelos desta leitura (a página traz todos os acabamentos da impressão)."""
    with conexao.transaction(), conexao.cursor() as cur:
        cur.execute("delete from liga_listings where variant_id = %s", (variante,))
        cur.executemany("""
            insert into liga_listings (variant_id, captured_at, store_id, store, city, uf, rating, physical, condition, language,
                                       finish, graded, price, photo) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            [(variante, pagina.quando, a.loja_id, a.loja, a.cidade, a.uf, a.avaliacao, a.fisica, a.condicao, a.idioma, a.acabamento,
              a.graduada, a.preco, a.foto) for a in pagina.anuncios])
        cur.execute("""insert into liga_listing_reads (variant_id, captured_at, listings, hidden, origin) values (%s, %s, %s, %s, %s)
                       on conflict (variant_id) do update set captured_at = excluded.captured_at, listings = excluded.listings,
                         hidden = excluded.hidden, origin = excluded.origin""",
                    (variante, pagina.quando, len(pagina.anuncios), pagina.ocultos, origem))
    return len(pagina.anuncios)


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
    if prioritarias:
        run.contagens["colecoes_novas"] = enfileirar_novas(conexao, cfg["rodizio"])
    if not reservar_fila(conexao):
        run.contagens["worker_dedicado"] = 1
        return
    try:
        fim = time.monotonic() + 60 * (minutos if minutos is not None else cfg["rodizio"]["liga_minutos"])
        fonte = abrir_fonte(conexao)
        fonte.cliente.verificar_acesso(BASE)
        while time.monotonic() < fim:
            situacao = rodizio(conexao, fonte)
            if situacao is None:
                break
            run.somar(situacao)
            if situacao == "blocked":
                raise FonteBloqueada(fonte.cliente.bloqueio or "A Liga bloqueou a coleta.")
    finally:
        conexao.execute("select pg_advisory_unlock(hashtext('fila_liga'))")


def enfileirar_novas(conexao, cfg: dict) -> int:
    """Base das coleções novas em português: a página de cada carta (preço por estado e vendas), das mais valiosas
    para as mais baratas, relida a cada `liga_novas_dias`. Quem abre a carta já encontra tudo, sem esperar a fila."""
    return conexao.execute("""
        insert into collection_requests (variant_id, requester, priority)
        select m.variant_id, 'colecoes_novas', 1 from card_variants v
        left join variant_market vm on vm.variant_id = v.id join cards c on c.id = v.card_id
        join sets s on s.id = c.set_id
        join source_mappings m on m.variant_id = v.id and m.source = 'liga' and m.status in ('approved', 'automatic')
        where v.is_primary and s.language = 'pt' and s.release_date > current_date - make_interval(months => %(meses)s)
          and coalesce(vm.price_brl, 0) >= %(minimo)s and (m.checked_at is null or m.checked_at < now() - make_interval(days => %(dias)s))
        order by vm.price_brl desc nulls last limit %(limite)s on conflict do nothing""",
        {"meses": cfg["liga_novas_meses"], "minimo": cfg["liga_novas_preco_minimo"], "limite": cfg["liga_novas_por_dia"],
         "dias": cfg["liga_novas_dias"]}).rowcount


def proxima_colecao(conexao) -> dict | None:
    """Próxima coleção vencida. Com 6 minutos por página, a ordem importa: primeiro as que têm cartas em carteiras
    ou desejos, depois as mais visitadas na semana, depois as nunca lidas, o recorte e as mais novas."""
    cfg = carregar("coleta")
    recorte = [f"{idioma}:{codigo}" for idioma, codigos in cfg["recorte"].items() for codigo in codigos]
    return conexao.execute("""
        with guardadas as (
          select v.card_id from public.holdings h join card_variants v on v.id = h.variant_id
          union select v.card_id from watchlist w join card_variants v on v.id = w.variant_id),
        visitas as (select card_id, sum(views) as n from card_views where day > current_date - 7 group by 1),
        interesse as (
          select c.set_id, bool_or(g.card_id is not null) as guardada, coalesce(sum(x.n), 0) as visitas
          from cards c left join guardadas g on g.card_id = c.id left join visitas x on x.card_id = c.id
          where g.card_id is not null or x.card_id is not null group by 1)
        select s.id, s.liga_code from sets s left join interesse i on i.set_id = s.id
        where s.liga_code is not null and (s.liga_checked is null or s.liga_checked < now() - make_interval(hours => %s))
        order by (s.language = 'pt' and s.release_date > current_date - make_interval(months => %s)) desc,
                 coalesce(i.guardada, false) desc, coalesce(i.visitas, 0) desc, s.liga_checked nulls first,
                 (s.id = any (%s)) desc, s.release_date desc nulls last limit 1""",
        (cfg["rodizio"]["liga_colecao_horas"], cfg["rodizio"]["liga_novas_meses"], recorte)).fetchone()


def coletar_colecao(conexao, fonte: Liga, colecao: dict, run: Execucao) -> None:
    """Uma página por coleção: confirma os vínculos e grava menor, médio e maior preço de todas as cartas."""
    conexao.execute("update sets set liga_checked = now() where id = %s", (colecao["id"],))
    itens, quando = fonte.buscar_colecao(colecao["liga_code"])
    gravar_colecao(conexao, colecao["id"], colecao["liga_code"], itens, quando, run)


def gravar_colecao(conexao, colecao: str, codigo: str, itens: list, quando, run: Execucao) -> None:
    itens = [i for i in itens if i.codigo.casefold() == codigo.casefold()]
    cartas = conexao.execute("""select c.id, c.name, c.name_en, c.number, c.language, array_agg(v.id) as variantes,
                                max(v.id) filter (where v.is_primary) as principal
                                from cards c join card_variants v on v.card_id = c.id where c.set_id = %s group by c.id""", (colecao,)).fetchall()
    ligadas = ligar_colecao(itens, cartas, carregar("liga")["conferencia"])
    vinculos, precos = [], []
    for c in cartas:
        item, confianca, motivo = ligadas.get(c["id"], (None, 0, "A carta não aparece na lista da coleção na Liga."))
        certo = confianca == 1
        for v in c["variantes"]:
            vinculos.append((v, "automatic" if certo else "pending", confianca, item and url_item(item), motivo))
        if certo and item.geral and c["principal"]:
            precos.append(PaginaLiga(quando=quando, nome=item.nome, codigo=codigo, numero=item.numero, ofertas=[], geral=item.geral)
                          .leituras(c["principal"])[0])
    with conexao.transaction(), conexao.cursor() as cur:
        cur.executemany("""
            insert into source_mappings (variant_id, source, status, confidence, url, reason) values (%s, 'liga', %s, %s, %s, %s)
            on conflict (variant_id, source) do update set status = excluded.status, confidence = excluded.confidence,
              url = coalesce(excluded.url, source_mappings.url), reason = excluded.reason
            where source_mappings.status = 'pending'""", vinculos)
    run.somar("precos", gravar_precos(conexao, precos, Cambio(conexao)))
    run.somar("colecoes")
    run.somar("cartas", len(cartas))
    run.somar("conferidas", sum(1 for _, confianca, _ in ligadas.values() if confianca == 1))
    run.somar("pendentes", sum(1 for c in cartas if ligadas.get(c["id"], (None, 0))[1] != 1))


CATEGORIAS_LACRADOS = ("10", "27", "25", "21", "28", "24", "38", "57")   # caixa, ETB, blister, booster, box, lata, kit, pré-lançamento
CATEGORIAS_SEM_COLECAO = ("28", "24", "38", "27", "10")                   # boxes com promo, latas e kits nem sempre trazem a coleção


def planejar_lacrados(conexao) -> None:
    """Mantém a lista de buscas: o nome de cada coleção em português dos últimos `liga_lacrados_anos` anos e as
    categorias inteiras. Coleções novas são buscadas a cada `liga_lacrados_horas`; as antigas, a cada 14 dias."""
    cfg = carregar("coleta")["rodizio"]
    conexao.execute("""
        insert into sealed_searches (term, set_id, every_hours)
        select name, id, case when release_date > current_date - make_interval(months => %(meses)s) then %(novas)s else 336 end
        from sets where language = 'pt' and release_date <= current_date
          and release_date > current_date - make_interval(years => %(anos)s) and name !~* 'promo|energia|energy'
        on conflict (term) do update set every_hours = excluded.every_hours""",
        {"meses": cfg["liga_novas_meses"], "novas": cfg["liga_lacrados_horas"], "anos": cfg["liga_lacrados_anos"]})
    conexao.execute("insert into sealed_searches (term, every_hours) select unnest(%s::text[]), 168 on conflict do nothing",
                    ([f"categ={c} searchprod=1" for c in CATEGORIAS_SEM_COLECAO],))


def proxima_busca_lacrados(conexao) -> dict | None:
    """Busca de lacrados vencida: as das coleções mais novas primeiro."""
    return conexao.execute("""
        select b.term, b.set_id from sealed_searches b left join sets s on s.id = b.set_id
        where b.checked_at is null or b.checked_at < now() - make_interval(hours => b.every_hours)
        order by b.checked_at is not null, s.release_date desc nulls last, b.checked_at nulls first limit 1""").fetchone()


def coletar_lacrados(conexao, fonte: Liga, busca: dict, run: Execucao) -> None:
    conexao.execute("update sealed_searches set checked_at = now() where term = %s", (busca["term"],))
    produtos, total, quando = fonte.buscar_produtos(busca["term"])
    gravados = gravar_lacrados(conexao, produtos, quando, run)
    conexao.execute("update sealed_searches set found = %s, total = %s where term = %s", (gravados, total, busca["term"]))
    # A página mostra 40 itens: coleção com mais produtos que isso é buscada de novo, categoria por categoria.
    if busca["set_id"] and "categ=" not in busca["term"] and total and total > 40:
        conexao.execute("""insert into sealed_searches (term, set_id, every_hours)
                           select %s || ' categ=' || c || ' searchprod=1', %s, b.every_hours
                           from sealed_searches b, unnest(%s::text[]) c where b.term = %s on conflict do nothing""",
                        (busca["term"], busca["set_id"], list(CATEGORIAS_LACRADOS), busca["term"]))
        run.somar("divididas")


def colecoes_por_nome(conexao):
    """Coleção cujo nome o produto traz, a de nome mais longo ("Megaevolução 2 - Fogo Fantasmagórico" vai para Fogo
    Fantasmagórico, não para Megaevolução). A coleção que leva o nome da era inteira ("Escarlate e Violeta") só vale
    para caixa, ETB, blister e booster: um box "Escarlate e Violeta - Garchomp" é da era, não da coleção básica."""
    colecoes = conexao.execute("""select id, name, name = series as da_era from sets where language = 'pt'
                                  and release_date > current_date - interval '6 years'""").fetchall()
    nomes = sorted(((normalizar(c["name"]), c["id"], c["da_era"]) for c in colecoes), key=lambda x: -len(x[0]))

    def dono(produto: ProdutoLiga) -> str | None:
        alvo = normalizar(produto.nome)
        return next((id_ for nome, id_, era in nomes if len(nome) >= 3 and nome in alvo
                     and (not era or produto.tipo in ("caixa", "etb", "blister", "booster"))), None)
    return dono


def gravar_lacrados(conexao, produtos: list[ProdutoLiga], quando, run: Execucao) -> int:
    """Grava cada produto na coleção cujo nome ele traz (veja colecoes_por_nome). Sem coleção no nome, fica sem coleção."""
    linhas, precos = [], []
    donos = colecoes_por_nome(conexao)
    for p in produtos:
        preco = p.medio or p.menor
        if preco is None:
            continue
        dono = donos(p)
        linhas.append((f"liga:{p.codigo}", dono, p.nome, p.tipo, p.url, p.imagem, p.regiao))
        precos.append((f"liga:{p.codigo}", quando, preco, p.menor, p.maior))
    with conexao.transaction(), conexao.cursor() as cur:
        cur.executemany("""
            insert into sealed_products (id, set_id, name, kind, url, image, region) values (%s, %s, %s, %s, %s, %s, %s)
            on conflict (id) do update set set_id = excluded.set_id, name = excluded.name,
              kind = excluded.kind, url = excluded.url, image = coalesce(excluded.image, sealed_products.image), region = excluded.region""", linhas)
        cur.executemany("""
            insert into sealed_prices (product_id, source, captured_at, currency, price, brl, min_brl, max_brl)
            values (%s, 'liga', %s, 'BRL', %s, %s, %s, %s) on conflict do nothing""",
            [(id_, q, preco, preco, menor, maior) for id_, q, preco, menor, maior in precos])
    run.somar("lacrados", len(linhas))
    run.somar("ignorados", len(produtos) - len(linhas))
    return len(linhas)


def rodizio(conexao, fonte: Liga, *, carta_antes: bool = False) -> str | None:
    """Próximo trabalho da Liga: pedido de quem abriu a carta, depois as buscas de lacrados vencidas (coleções dos
    últimos 5 anos e categorias inteiras), depois uma coleção, depois o rodízio por carta.
    Com `carta_antes`, a carta prioritária da fila (carteira, desejos, mais vistas) passa na frente da coleção: as
    240 páginas por dia que o robots.txt permite não podem ir todas para coleções."""
    if conexao.execute("select 1 from collection_requests where status = 'queued' and source = 'liga' and priority = 0 limit 1").fetchone():
        return atender_pedido(conexao, fonte)
    if carta_antes and conexao.execute("select 1 from collection_requests where status = 'queued' and source = 'liga' limit 1").fetchone():
        return atender_pedido(conexao, fonte)
    planejar_lacrados(conexao)
    lacrados = proxima_busca_lacrados(conexao)
    if lacrados:
        try:
            with execucao(conexao, "liga_lacrados") as run:
                coletar_lacrados(conexao, fonte, lacrados, run)
        except FonteBloqueada:
            return "blocked"
        except (FonteIndisponivel, ValueError):
            return "failed"
        return "sealed"
    colecao = proxima_colecao(conexao)
    if not colecao:
        return atender_pedido(conexao, fonte)
    try:
        with execucao(conexao, "liga_colecao") as run:
            coletar_colecao(conexao, fonte, colecao, run)
    except FonteBloqueada:
        return "blocked"
    except (FonteIndisponivel, ValueError):
        return "failed"
    metricas_da_colecao(conexao, colecao["id"])
    return "collection"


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
        if uma_vez:                 # agendamento: o worker dedicado já está cuidando da fila
            print("fila: outro processo já atende a fila da Liga.")
            return
        raise SystemExit("Já existe um processo atendendo a fila da Liga.")
    # Pedidos interrompidos por um worker que caiu voltam para a fila.
    conexao.execute("update collection_requests set status = 'queued' where status = 'running'")
    conexao.execute("""update job_runs set status = 'failed', ended_at = now(), error = 'Interrompida: o processo foi encerrado.'
                       where status = 'running' and job in ('liga_sob_demanda', 'liga_colecao')""")
    fonte, vez = abrir_fonte(conexao), 0
    while True:
        vez += 1
        situacao = rodizio(conexao, fonte, carta_antes=vez % 2 == 0)
        if situacao == "blocked":
            # Parou: só volta a tentar depois da pausa pedida na configuração.
            time.sleep(0 if uma_vez else 60 * carregar("coleta")["rodizio"]["liga_pausa_bloqueio_minutos"])
            fonte = abrir_fonte(conexao)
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


def metricas_da_colecao(conexao, colecao: str) -> None:
    from .metricas import metricas
    variantes = [r["id"] for r in conexao.execute("""select v.id from card_variants v join cards c on c.id = v.card_id
                                                     where c.set_id = %s and v.is_primary""", (colecao,)).fetchall()]
    with execucao(conexao, "metricas_colecao") as run:
        metricas(conexao, run, variantes=variantes)


def liga_importar(conexao, run: Execucao, *, variante: str, arquivo: Path) -> None:
    """Processa uma página salva por você no navegador (Ctrl+S) com o mesmo parser do coletor."""
    quando = datetime.fromtimestamp(arquivo.stat().st_mtime, timezone.utc)
    linhas = conexao.execute(CARTA, (variante,)).fetchall()
    gravar_paginas(conexao, run, ler_variantes(arquivo.read_bytes(), quando, linhas), linhas)


def liga_capturar(conexao, run: Execucao, *, arquivo: Path, url: str) -> None:
    """Página da Liga que você abriu no navegador e mandou pelo botão "Capturar para o PokeDecks". Nenhuma consulta à
    Liga: a página já veio do seu navegador. Carta grava os anúncios por estado e as vendas; coleção, o preço de todas
    as cartas; busca, os lacrados. O resultado sai em JSON na última linha, para o site mostrar."""
    if not url_segura(url):
        raise ValueError("A página não é da Liga Pokémon.")
    html, quando = arquivo.read_bytes(), datetime.now(timezone.utc)
    # Cópia local da página (só neste computador), para reprocessar quando o leitor aprender a ler mais campos.
    Arquivo().guardar("liga_captura", url, 200, html, quando)
    consulta = {k: v for k, v in parse_qsl(urlsplit(url).query)}
    vista, termo = consulta.get("view", ""), consulta.get("card", "")
    resultado: dict = {"tipo": "desconhecida"}
    if vista == "cards/card":
        resultado = capturar_carta(conexao, run, html, quando, consulta)
    elif vista == "cards/search" and re.fullmatch(r"\s*ed=\S+\s*", termo):
        codigo = termo.strip()[3:]
        colecao = conexao.execute("select id from sets where lower(liga_code) = lower(%s) order by language limit 1", (codigo,)).fetchone()
        if not colecao:
            raise ValueError(f"Nenhuma coleção do catálogo tem o código {codigo} da Liga.")
        gravar_colecao(conexao, colecao["id"], codigo, ler_colecao(html), quando, run)
        conexao.execute("update sets set liga_checked = now() where id = %s", (colecao["id"],))
        metricas_da_colecao(conexao, colecao["id"])
        resultado = {"tipo": "colecao", "colecao": colecao["id"]}
    elif vista == "cards/search":
        resultado = {"tipo": "busca", "lacrados": gravar_lacrados(conexao, ler_produtos(html), quando, run)}
    elif vista == "prod/view":
        produto = ler_produtos_da_pagina(html, url)
        resultado = {"tipo": "produto", "lacrados": gravar_lacrados(conexao, produto, quando, run) if produto else 0}
    print("RESULTADO " + json.dumps({**resultado, "contagens": run.contagens}, default=str))


def capturar_carta(conexao, run: Execucao, html: bytes, quando, consulta: dict) -> dict:
    codigo, numero = consulta.get("ed", ""), consulta.get("num", "")
    if not codigo or not numero:
        raise ValueError("O endereço da carta não traz a coleção e o número.")
    achadas = [r for r in conexao.execute("""
        select c.id, c.number, v.id as variante from cards c join sets s on s.id = c.set_id
        join card_variants v on v.card_id = c.id and v.is_primary where lower(s.liga_code) = lower(%s)""", (codigo,)).fetchall()
        if _numero(r["number"]) == _numero(numero)]
    if len(achadas) != 1:
        raise ValueError(f"Não achei no catálogo a carta {numero} da coleção {codigo} da Liga.")
    linhas = conexao.execute(CARTA, (achadas[0]["variante"],)).fetchall()
    carta = linhas[0]
    paginas = ler_variantes(html, quando, linhas)
    if not confere(paginas[carta["variant_id"]], [carta["name_en"], carta["name"]], carta["liga_code"], carta["number"]):
        raise ValueError("A página aberta não tem o mesmo nome, coleção e número da carta do catálogo.")
    # O link guardado é o já conhecido; sem vínculo, o montado pelo código e número (a página acabou de conferir).
    url = next((r["url"] for r in linhas if r["status"] in ("approved", "automatic") and r["url"]), None) \
        or url_carta(carta["name_en"] or carta["name"], carta["number"], carta["official"], carta["liga_code"])
    situacao, contagens = gravar_carta(conexao, linhas, url, paginas, origem="captura")
    run.contagens.update(contagens)
    from .metricas import metricas
    metricas(conexao, run, variantes=[r["variant_id"] for r in linhas])
    return {"tipo": "carta", "carta": carta["card_id"], "situacao": situacao}


def ler_produtos_da_pagina(html: bytes, url: str) -> list[ProdutoLiga]:
    """Página de um produto: o nome vem do endereço e o preço do resumo publicado (JSON-LD), quando houver."""
    from ..adapters.liga import _json_ld, tipo_do_produto, REGIOES
    from bs4 import BeautifulSoup
    consulta = dict(parse_qsl(urlsplit(url).query))
    codigo, rotulo = consulta.get("pcode", ""), consulta.get("prod", "")
    menor, maior, _ = _json_ld(BeautifulSoup(html, "html.parser"))
    prefixo = re.match(r"\(([A-Z-]+)\)\s*", rotulo)
    nome = rotulo[prefixo.end():] if prefixo else rotulo
    tipo = tipo_do_produto(nome)
    if not codigo.isdigit() or not tipo or menor is None:
        return []
    return [ProdutoLiga(codigo=codigo, nome=nome, regiao=REGIOES.get(prefixo[1], prefixo[1].lower()) if prefixo else "br",
                        tipo=tipo, url=url, imagem=None, menor=menor, medio=None, maior=maior)]


def liga_reprocessar(conexao, run: Execucao, *, dia: str) -> None:
    """Reprocessa as respostas brutas de um dia, útil depois de ajustar config/liga.toml."""
    consulta = lambda url: tuple(sorted(parse_qsl(urlsplit(url).query)))
    vinculos = {consulta(r["url"]): r["variant_id"] for r in conexao.execute(
        "select url, variant_id from source_mappings where source = 'liga' and status in ('approved', 'automatic') and url is not null")}
    colecoes = {consulta(url_colecao(r["liga_code"])): r for r in conexao.execute("select id, liga_code from sets where liga_code is not null")}
    for url, resposta in Arquivo().ler("liga", dia):
        if resposta.status != 200:
            continue
        if consulta(url) in colecoes:
            colecao = colecoes[consulta(url)]
            gravar_colecao(conexao, colecao["id"], colecao["liga_code"], ler_colecao(resposta.corpo), resposta.quando, run)
        if consulta(url) not in vinculos:
            continue
        linhas = conexao.execute(CARTA, (vinculos[consulta(url)],)).fetchall()
        try:
            gravar_paginas(conexao, run, ler_variantes(resposta.corpo, resposta.quando, linhas), linhas)
        except LayoutDesconhecido:
            run.somar("sem_preco")


def liga_links(conexao, run: Execucao, *, colecao: str) -> None:
    """Gera os links da coleção a partir de sets.liga_code. Ficam pendentes até a página ser conferida ou aprovada."""
    dados = conexao.execute("""select v.id, c.name, c.name_en, c.number, s.official, s.liga_code from card_variants v
                               join cards c on c.id = v.card_id join sets s on s.id = c.set_id
                               where s.id = %s and s.liga_code is not null""", (colecao,)).fetchall()
    if not dados:
        raise ValueError("Informe antes o código da coleção na Liga (sets.liga_code) pelo admin.")
    with conexao.transaction(), conexao.cursor() as cur:
        cur.executemany("""
            insert into source_mappings (variant_id, source, url, confidence, reason) values (%s, 'liga', %s, 0.5, %s)
            on conflict (variant_id, source) do update set url = excluded.url, confidence = 0.5, reason = excluded.reason
            where source_mappings.status = 'pending'""",
            [(d["id"], url_carta(d["name_en"] or d["name"], d["number"], d["official"], d["liga_code"]),
              "Link montado pelo código da coleção; falta conferir a página.") for d in dados])
    run.contagens["sugeridos"] = len(dados)


def gravar_edicoes(conexao, run: Execucao, edicoes: list[Edicao]) -> None:
    """Preenche o código das coleções (sem trocar o que o admin definiu) e os lançamentos futuros anunciados."""
    colecoes = conexao.execute("select id, tcg_id, language, name, name_en, release_date from sets where liga_code is null").fetchall()
    ligadas = ligar_edicoes(edicoes, colecoes, carregar("liga")["lista_edicoes"]["dias"])
    with conexao.transaction(), conexao.cursor() as cur:
        cur.executemany("update sets set liga_code = %s where id = %s and liga_code is null", [(c, i) for i, c in ligadas.items()])
        futuras = [e for e in edicoes if e.nome_pt and e.lancamento and e.lancamento > datetime.now(timezone.utc).date()]
        cur.execute("delete from releases where source_url = %s", (URL_EDICOES,))
        cur.executemany("""insert into releases (language, name, release_date, source_url, notes)
            select 'pt', %(n)s, %(d)s, %(u)s, %(o)s where not exists (
              select 1 from sets where language = 'pt' and (sem_acento(name) = sem_acento(%(n)s) or sem_acento(name_en) = sem_acento(%(e)s)))""",
            [{"n": e.nome_pt, "e": e.nome_en, "d": e.lancamento, "u": URL_EDICOES, "o": f"Data anunciada na Liga ({e.codigo})"} for e in futuras])
    run.contagens.update(edicoes=len(edicoes), colecoes_ligadas=len(ligadas), sem_codigo=len(colecoes) - len(ligadas), futuras=len(futuras))


def liga_colecoes(conexao, run: Execucao) -> None:
    """Uma consulta à lista de edições da Liga. Rode depois do catálogo."""
    if not reservar_fila(conexao):
        run.parcial("A fila da Liga está em uso; a lista de edições fica para a próxima execução.")
        return
    try:
        gravar_edicoes(conexao, run, abrir_fonte(conexao).buscar_edicoes())
    finally:
        conexao.execute("select pg_advisory_unlock(hashtext('fila_liga'))")
